const assert = require('node:assert/strict');
const { test } = require('node:test');
const { randomBytes, randomUUID } = require('node:crypto');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { PrismaClient } = require('@prisma/client');
const { backup, restore, maintenance, pgTool } = require('../../../scripts/database-ops.cjs');
const { hashPassword, encryptSecret, decryptSecret, newTotpSecret } = require('../dist/crypto');
const { Database } = require('../dist/database');
const { createApp } = require('../dist/app');

function migrate(url) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.resolve(__dirname, '../node_modules/prisma/build/index.js'), 'migrate', 'deploy'], {
      cwd: path.resolve(__dirname, '..'), env: { ...process.env, DATABASE_URL: url }, windowsHide: true, stdio: 'ignore',
    });
    child.on('error', reject);
    child.on('close', code => code === 0 ? resolve() : reject(new Error('Fixture migration failed')));
  });
}
const percentile = (values, fraction) => [...values].sort((a, b) => a - b)[Math.max(0, Math.ceil(values.length * fraction) - 1)];

test('Phase 7 real concurrent ledger, backup snapshot, restored API and deletion reconciliation', { timeout: 240000 }, async () => {
  assert.ok(process.env.TICHSAN_OPS_ADMIN_URL, 'Set TICHSAN_OPS_ADMIN_URL to a test PostgreSQL role with CREATEDB');
  const prefix = 'tichsan_ops_' + randomBytes(6).toString('hex');
  const names = [prefix + '_source', prefix + '_restore', prefix + '_deleted'];
  const admin = new PrismaClient({ datasources: { db: { url: process.env.TICHSAN_OPS_ADMIN_URL } } });
  const urls = names.map(name => { const value = new URL(process.env.TICHSAN_OPS_ADMIN_URL); value.pathname = '/' + name; return value.href; });
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'tichsan-ops-'));
  const file = path.join(temporary, 'verified.dump');
  const deletionFile = path.join(temporary, 'deletions.json');
  let app;
  let appDb;
  let report;
  const runtimeRole = prefix + '_runtime';
  let roleCreated = false;
  async function start(url) {
    process.env.DATABASE_URL = url;
    process.env.NODE_ENV = 'test';
    process.env.APP_ORIGIN = 'http://localhost:3000';
    process.env.EXPO_PUSH_ENABLED = 'false';
    process.env.HTTP_LOG_ENABLED = 'false';
    app = await createApp();
    await app.listen(0, '127.0.0.1');
    appDb = app.get(Database);
    return await app.getUrl() + '/api/v1';
  }
  async function stop() {
    if (!app) return;
    app.getHttpServer().closeAllConnections();
    await app.close();
    app = undefined;
  }
  try {
    for (const name of names) {
      assert.match(name, /^tichsan_ops_[a-f0-9]{12}_(source|restore|deleted)$/);
      await admin.$executeRawUnsafe('CREATE DATABASE "' + name + '"');
    }
    await migrate(urls[0]);
    process.env.AUTH_ENCRYPTION_KEY = randomBytes(32).toString('hex');
    process.env.OPS_METRICS_TOKEN = randomBytes(32).toString('hex');
    const base = await start(urls[0]);
    const password = randomBytes(18).toString('hex');
    const passwordHash = await hashPassword(password);
    async function account() {
      const user = await appDb.user.create({ data: {
        email: randomUUID() + '@example.test', passwordHash, verifiedAt: new Date(),
        profile: { create: { name: 'Operations fixture' } }, settings: { create: {} },
        personalWorkspace: { create: { kind: 'PERSONAL', name: 'Cá nhân' } },
      }, include: { personalWorkspace: true } });
      await appDb.workspaceMember.create({ data: { workspaceId: user.personalWorkspace.id, userId: user.id, role: 'OWNER' } });
      return user;
    }
    const owner = await account(), other = await account();
    await admin.$executeRawUnsafe('CREATE ROLE "' + runtimeRole + '" NOLOGIN');
    roleCreated = true;
    await pgTool('psql', ['-X', '--set=ON_ERROR_STOP=1',
      '--set=migration_role=' + decodeURIComponent(new URL(urls[0]).username), '--set=runtime_role=' + runtimeRole,
      '--file=' + path.resolve(__dirname, '../../../infra/runtime-role.sql')], urls[0]);
    await appDb.$transaction(async tx => {
      await tx.$executeRawUnsafe('SET LOCAL ROLE "' + runtimeRole + '"');
      await tx.auditLog.create({ data: { actorId: owner.id, action: 'operations.runtime-role' } });
    });
    await assert.rejects(appDb.$transaction(async tx => {
      await tx.$executeRawUnsafe('SET LOCAL ROLE "' + runtimeRole + '"');
      await tx.$executeRawUnsafe('CREATE TABLE should_be_denied (id int)');
    }));
    await assert.rejects(appDb.$transaction(async tx => {
      await tx.$executeRawUnsafe('SET LOCAL ROLE "' + runtimeRole + '"');
      await tx.auditLog.deleteMany();
    }));
    async function request(url, { method = 'GET', body, token, cookie, expected = 200 } = {}) {
      const response = await fetch(url, {
        method, signal: AbortSignal.timeout(15000), headers: {
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
          ...(cookie ? { Cookie: cookie, Origin: process.env.APP_ORIGIN } : {}),
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        }, body: body && JSON.stringify(body),
      });
      assert.equal(response.status, expected, 'Unexpected response status on ' + new URL(url).pathname);
      assert.match(response.headers.get('x-request-id'), /^[a-f0-9-]{36}$/);
      return response;
    }
    const nativeLogin = user => request(base + '/auth/mobile/login', {
      method: 'POST', body: { email: user.email, password },
    }).then(response => response.json());
    const ownerTokens = await nativeLogin(owner), otherTokens = await nativeLogin(other);
    // Finance writes via web cookies keep the same normal entry point used by browser callers.
    const login = await fetch(base + '/auth/login', {
      method: 'POST', headers: { Origin: process.env.APP_ORIGIN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: owner.email, password }),
    });
    assert.equal(login.status, 204);
    const cookie = login.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
    const root = base + '/workspaces/' + owner.personalWorkspace.id;
    async function wallet(name, openingMinor) {
      return (await request(root + '/wallets', { method: 'POST', cookie, expected: 201,
        body: { name, kind: 'CASH', currency: 'VND', openingMinor } })).json();
    }
    const source = await wallet('Nguồn', '100000'), target = await wallet('Đích', '0');
    const today = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
    const drafts = Array.from({ length: 20 }, () => {
      const requestId = randomUUID();
      return { action: 'CREATE', requestId, movement: { requestId, kind: 'TRANSFER', walletId: source.id,
        destinationWalletId: target.id, amountMinor: '100', occurredOn: today } };
    });
    const work = [
      ...drafts.flatMap(draft => [draft, draft]).map(body => () => request(root + '/sync/transactions', {
        method: 'POST', token: ownerTokens.access, body,
      })),
      ...Array.from({ length: 100 }, (_, index) => () => request(root + (index % 3 ? '/wallets' : '/dashboard'), { token: ownerTokens.access })),
      ...Array.from({ length: 10 }, () => () => request(root + '/wallets', { token: otherTokens.access, expected: 404 })),
    ];
    const times = [], failures = [];
    let cursor = 0;
    const started = performance.now();
    await Promise.all(Array.from({ length: 8 }, async () => {
      for (;;) {
        const index = cursor++;
        if (index >= work.length) return;
        const begin = performance.now();
        try { await work[index](); } catch (error) { failures.push(error.message); }
        times.push(performance.now() - begin);
      }
    }));
    const elapsed = performance.now() - started;
    assert.deepEqual(failures, []);
    const balances = await (await request(root + '/wallets', { token: ownerTokens.access })).json();
    assert.equal(balances.find(row => row.id === source.id).balanceMinor, '98000');
    assert.equal(balances.find(row => row.id === target.id).balanceMinor, '2000');
    assert.equal(await appDb.mobileMutation.count(), 20);
    const unbalanced = await appDb.$queryRawUnsafe("SELECT transaction_id FROM transaction_entries GROUP BY transaction_id HAVING sum(amount_minor) <> 0");
    assert.deepEqual(unbalanced, []);
    const p95 = percentile(times, 0.95);
    assert.ok(p95 < Number(process.env.OPS_LOAD_P95_MS ?? 5000), 'Local p95 exceeded the configured budget');
    await appDb.$executeRawUnsafe('ALTER TABLE wallets RENAME TO wallets_temporarily_unavailable');
    try {
      const failure = await request(root + '/wallets', { token: ownerTokens.access, expected: 500 });
      const body = await failure.json();
      assert.equal(body.code, 'INTERNAL_ERROR');
      assert.equal(body.requestId, failure.headers.get('x-request-id'));
      assert.doesNotMatch(JSON.stringify(body), /Prisma|SELECT|password|datasource|wallets/);
    } finally {
      await appDb.$executeRawUnsafe('ALTER TABLE wallets_temporarily_unavailable RENAME TO wallets');
    }
    // Expired housekeeping records are removed in batches, active records stay usable.
    await appDb.rateLimit.create({ data: { key: randomBytes(32).toString('hex'), count: 1, expiresAt: new Date(0) } });
    const housekeeping = await maintenance(urls[0], 10);
    assert.ok(housekeeping.rateLimits >= 1);
    await request(base + '/health/metrics', { expected: 403 });
    const metrics = await (await request(base + '/health/metrics', { token: process.env.OPS_METRICS_TOKEN })).json();
    assert.ok(metrics.requests >= 150);
    assert.equal(metrics.serverErrors, 1);
    const seed = newTotpSecret();
    await appDb.user.update({ where: { id: owner.id }, data: {
      totpSecret: encryptSecret(seed, Buffer.from(process.env.AUTH_ENCRYPTION_KEY, 'hex'), owner.id),
    } });
    const beforeBackup = await backup(urls[0], file);
    await assert.rejects(backup(urls[0], file), /already exists/);
    await fs.writeFile(deletionFile, '[]');
    const restored = await restore(urls[1], file, deletionFile);
    await assert.rejects(restore(urls[1], file, deletionFile), /empty target/);
    await stop();
    const restoredBase = await start(urls[1]);
    assert.equal(await appDb.session.count(), 0);
    const restoredOwner = await appDb.user.findUniqueOrThrow({ where: { id: owner.id } });
    assert.equal(decryptSecret(restoredOwner.totpSecret, Buffer.from(process.env.AUTH_ENCRYPTION_KEY, 'hex'), owner.id), seed);
    const { TOTP } = require('otpauth');
    const code = new TOTP({ secret: seed, algorithm: 'SHA1', digits: 6, period: 30 }).generate();
    const renewed = await (await request(restoredBase + '/auth/mobile/login', {
      method: 'POST', body: { email: owner.email, password, code },
    })).json();
    const restoredRoot = restoredBase + '/workspaces/' + owner.personalWorkspace.id;
    const restoredWallets = await (await request(restoredRoot + '/wallets', { token: renewed.access })).json();
    assert.equal(restoredWallets.find(row => row.id === source.id).balanceMinor, '98000');
    const otherAfter = await (await request(restoredBase + '/auth/mobile/login', {
      method: 'POST', body: { email: other.email, password },
    })).json();
    await request(restoredRoot + '/wallets', { token: otherAfter.access, expected: 404 });
    await request(restoredBase + '/account', { token: ownerTokens.access, expected: 401 });
    await fs.writeFile(deletionFile, JSON.stringify([other.id]));
    const deletionRestore = await restore(urls[2], file, deletionFile);
    assert.equal(deletionRestore.deletedUsers, 1);
    const deletedDb = new PrismaClient({ datasources: { db: { url: urls[2] } } });
    try {
      assert.equal(await deletedDb.user.count({ where: { id: other.id } }), 0);
      assert.equal(await deletedDb.workspace.count({ where: { personalOwnerId: other.id } }), 0);
    } finally { await deletedDb.$disconnect(); }
    const corrupt = path.join(temporary, 'corrupt.dump');
    await fs.copyFile(file, corrupt); await fs.copyFile(file + '.json', corrupt + '.json');
    await fs.appendFile(corrupt, 'tampered');
    await assert.rejects(restore(urls[2], corrupt, deletionFile), /integrity/);
    report = {
      scope: 'Local PostgreSQL and loopback NestJS API', concurrency: 8, requests: times.length,
      expectedIsolationDenials: 10, unexpectedFailures: failures.length, durationMs: Math.round(elapsed),
      requestsPerSecond: Math.round(times.length * 1000 / elapsed), p50Ms: Math.round(percentile(times, 0.5)), p95Ms: Math.round(p95),
      committedTransfers: 20, duplicateSubmissions: 20, ledgerBalanced: true,
      backup: beforeBackup, restore: restored, deletionRestore,
    };
    if (process.env.OPS_REPORT_FILE) await fs.writeFile(process.env.OPS_REPORT_FILE, JSON.stringify(report, null, 2), { mode: 0o600 });
    console.log(JSON.stringify(report));
  } finally {
    await stop();
    for (const name of [...names].reverse()) {
      assert.match(name, /^tichsan_ops_[a-f0-9]{12}_(source|restore|deleted)$/);
      await admin.$executeRawUnsafe('DROP DATABASE IF EXISTS "' + name + '" WITH (FORCE)');
    }
    if (roleCreated) await admin.$executeRawUnsafe('DROP ROLE "' + runtimeRole + '"');
    await admin.$disconnect();
    const resolved = path.resolve(temporary);
    assert.ok(path.basename(resolved).startsWith('tichsan-ops-'));
    assert.equal(path.dirname(resolved), path.resolve(os.tmpdir()));
    await fs.rm(resolved, { recursive: true, force: true });
  }
});
