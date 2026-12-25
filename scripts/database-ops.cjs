const { spawn } = require('node:child_process');
const { createReadStream } = require('node:fs');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { PrismaClient } = require('../apps/api/node_modules/@prisma/client');

const client = url => new PrismaClient({ datasources: { db: { url } } });
const quote = value => '"' + value.replaceAll('"', '""') + '"';
const sha = value => createHash('sha256').update(value).digest('hex');

async function fileHash(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

function pgTool(name, args, databaseUrl) {
  const url = new URL(databaseUrl);
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw new Error('A PostgreSQL URL is required');
  const executable = process.env.PG_BIN ? path.join(process.env.PG_BIN, name + (process.platform === 'win32' ? '.exe' : '')) : name;
  const env = {
    ...process.env, PGHOST: url.hostname, PGPORT: url.port || '5432',
    PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: decodeURIComponent(url.pathname.slice(1)), PGCONNECT_TIMEOUT: '10',
    ...(url.searchParams.has('sslrootcert') ? { PGSSLROOTCERT: url.searchParams.get('sslrootcert') } : {}),
    ...(url.searchParams.has('sslcert') ? { PGSSLCERT: url.searchParams.get('sslcert') } : {}),
    ...(url.searchParams.has('sslkey') ? { PGSSLKEY: url.searchParams.get('sslkey') } : {}),
    ...(url.searchParams.has('sslmode') ? { PGSSLMODE: url.searchParams.get('sslmode') } : {}),
  };
  return new Promise((resolve, reject) => {
    const task = spawn(executable, args, { env, shell: false, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    task.stderr.resume();
    task.on('error', () => reject(new Error(name + ' could not start. Check PG_BIN.')));
    task.on('close', code => code === 0 ? resolve() : reject(new Error(name + ' failed with exit code ' + code)));
  });
}

async function fingerprints(tx) {
  await tx.$executeRawUnsafe("SET LOCAL TIME ZONE 'UTC'");
  const names = await tx.$queryRawUnsafe("SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename COLLATE \"C\"");
  const tables = {};
  for (const { tablename } of names) {
    const rows = await tx.$queryRawUnsafe('SELECT row_to_json(t)::text AS value FROM public.' + quote(tablename) + ' t ORDER BY row_to_json(t)::text COLLATE "C"');
    const hash = createHash('sha256');
    for (const row of rows) hash.update(Buffer.byteLength(row.value) + ':' + row.value + '\n');
    tables[tablename] = { count: rows.length, sha256: hash.digest('hex') };
  }
  const columns = await tx.$queryRawUnsafe("SELECT table_name, column_name, ordinal_position, data_type, udt_name, is_nullable, column_default FROM information_schema.columns WHERE table_schema='public' ORDER BY table_name COLLATE \"C\", ordinal_position");
  const constraints = await tx.$queryRawUnsafe("SELECT c.relname AS table_name, k.conname, k.contype::text AS kind, k.convalidated AS validated, pg_get_constraintdef(k.oid) AS definition FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' ORDER BY c.relname COLLATE \"C\",k.conname COLLATE \"C\"");
  // pg_dump reparses CHECK expressions. PostgreSQL can rewrite equivalent casts
  // between an array and its elements during that round trip.
  const signatures = constraints.map(constraint => constraint.kind === 'c'
    ? { ...constraint, definition: undefined } : constraint);
  return { tables, schemaDefinition: { columns, constraints }, schemaSha256: sha(JSON.stringify({ columns, constraints: signatures })) };
}

async function backup(databaseUrl, destination) {
  if (!databaseUrl || !destination) throw new Error('DATABASE_URL and backup file are required');
  const output = path.resolve(destination);
  await fs.mkdir(path.dirname(output), { recursive: true });
  const lock = output + '.lock';
  const handle = await fs.open(lock, 'wx', 0o600);
  const temporary = output + '.' + randomUUID() + '.partial';
  const db = client(databaseUrl);
  const started = performance.now();
  try {
    for (const file of [output, output + '.json']) {
      try { await fs.access(file); throw new Error('Backup output already exists'); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    const snapshot = await db.$transaction(async tx => {
      const [snapshot] = await tx.$queryRawUnsafe('SELECT pg_export_snapshot() AS id');
      await pgTool('pg_dump', ['--format=custom', '--no-owner', '--no-acl', '--snapshot=' + snapshot.id, '--file=' + temporary], databaseUrl);
      return fingerprints(tx);
    }, { isolationLevel: 'RepeatableRead', timeout: 900000 });
    await fs.chmod(temporary, 0o600);
    const manifest = {
      version: 1, createdAt: new Date().toISOString(), bytes: (await fs.stat(temporary)).size,
      sha256: await fileHash(temporary), ...snapshot,
    };
    await fs.rename(temporary, output);
    await fs.writeFile(output + '.json', JSON.stringify(manifest, null, 2), { flag: 'wx', mode: 0o600 });
    return { tables: Object.keys(snapshot.tables).length, durationMs: Math.round(performance.now() - started), bytes: manifest.bytes };
  } finally {
    await db.$disconnect();
    await fs.rm(temporary, { force: true });
    await handle.close();
    await fs.rm(lock, { force: true });
  }
}

async function restore(databaseUrl, archive, deletionFile) {
  if (!databaseUrl || !archive || !deletionFile) throw new Error('RESTORE_DATABASE_URL, archive and deletion reconciliation file are required');
  const source = path.resolve(archive);
  const manifest = JSON.parse(await fs.readFile(source + '.json', 'utf8'));
  if (manifest.version !== 1 || await fileHash(source) !== manifest.sha256 ||
    (await fs.stat(source)).size !== manifest.bytes) throw new Error('Backup integrity verification failed');
  const deletedUsers = JSON.parse(await fs.readFile(deletionFile, 'utf8'));
  if (!Array.isArray(deletedUsers) || deletedUsers.some(id => typeof id !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))) {
    throw new Error('Deletion file must contain an array of user UUIDs');
  }
  const db = client(databaseUrl);
  const started = performance.now();
  try {
    const [existing] = await db.$queryRawUnsafe("SELECT count(*)::int AS count FROM pg_tables WHERE schemaname='public'");
    if (existing.count !== 0) throw new Error('Restore requires an empty target database');
    await pgTool('pg_restore', ['--exit-on-error', '--single-transaction', '--no-owner', '--no-acl', '--dbname=' + decodeURIComponent(new URL(databaseUrl).pathname.slice(1)), source], databaseUrl);
    const actual = await db.$transaction(fingerprints, { isolationLevel: 'RepeatableRead', timeout: 900000 });
    if (JSON.stringify(actual.tables) !== JSON.stringify(manifest.tables) || actual.schemaSha256 !== manifest.schemaSha256) {
      const tables = Object.keys(manifest.tables).filter(name => JSON.stringify(manifest.tables[name]) !== JSON.stringify(actual.tables[name]));
      throw new Error('Restore verification failed for tables [' + tables.join(', ') + '] and schema match=' + (actual.schemaSha256 === manifest.schemaSha256));
    }
    const reconciled = await db.$transaction(async tx => {
      const deletions = await tx.user.deleteMany({ where: { id: { in: deletedUsers } } });
      const sessions = await tx.session.deleteMany();
      await tx.emailToken.deleteMany();
      await tx.aiRequest.updateMany({ where: { state: 'PENDING' }, data: { state: 'FAILED' } });
      return { deletedUsers: deletions.count, invalidatedSessions: sessions.count };
    });
    return { verifiedTables: Object.keys(actual.tables).length, durationMs: Math.round(performance.now() - started), ...reconciled };
  } finally { await db.$disconnect(); }
}

async function maintenance(databaseUrl, batch = 1000) {
  if (!databaseUrl || !Number.isInteger(batch) || batch < 1 || batch > 10000) throw new Error('Set DATABASE_URL and batch between 1 and 10000');
  const db = client(databaseUrl);
  try {
    return await db.$transaction(async tx => {
      const rateLimits = await tx.$executeRawUnsafe('DELETE FROM rate_limits WHERE key IN (SELECT key FROM rate_limits WHERE expires_at < NOW() LIMIT $1 FOR UPDATE SKIP LOCKED)', batch);
      const emailTokens = await tx.$executeRawUnsafe('DELETE FROM email_tokens WHERE digest IN (SELECT digest FROM email_tokens WHERE expires_at < NOW() LIMIT $1 FOR UPDATE SKIP LOCKED)', batch);
      const sessions = await tx.$executeRawUnsafe("DELETE FROM sessions WHERE id IN (SELECT id FROM sessions WHERE expires_at < NOW() - INTERVAL '30 days' OR revoked_at < NOW() - INTERVAL '30 days' LIMIT $1 FOR UPDATE SKIP LOCKED)", batch);
      return { rateLimits, emailTokens, sessions };
    });
  } finally { await db.$disconnect(); }
}

module.exports = { backup, restore, maintenance, fingerprints, pgTool };

if (require.main === module) {
  const [command, file, deletions] = process.argv.slice(2);
  const work = command === 'backup' ? backup(process.env.DATABASE_URL, file)
    : command === 'restore' ? restore(process.env.RESTORE_DATABASE_URL, file, deletions)
      : command === 'maintenance' ? maintenance(process.env.DATABASE_URL, Number(file ?? 1000)) : Promise.reject(new Error('Use backup, restore or maintenance'));
  work.then(result => console.log(JSON.stringify(result))).catch(error => { console.error(error.message); process.exitCode = 1; });
}
