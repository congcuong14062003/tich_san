const fs = require('node:fs/promises');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const local = path.join(root, '.local/staging');
const envFile = path.join(local, 'secrets.env');
const origin = 'https://localhost:8443';
const docker = process.env.DOCKER_PATH || (process.platform === 'win32'
  ? path.join(process.env.LOCALAPPDATA || '', 'Programs/DockerDesktop/resources/bin/docker.exe') : 'docker');

function run(program, args, options = {}) {
  return new Promise((resolve, reject) => {
    let stdout = '', stderr = '';
    const env = { ...process.env, ...options.env };
    const pathKey = Object.keys(env).find(key => key.toUpperCase() === 'PATH') || 'PATH';
    if (path.isAbsolute(docker)) env[pathKey] = path.dirname(docker) + path.delimiter + (env[pathKey] || '');
    const child = spawn(program, args, {
      cwd: root, windowsHide: true, shell: false, stdio: options.capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
      ...options, env,
    });
    child.stdout?.on('data', chunk => { stdout += chunk; });
    child.stderr?.on('data', chunk => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', code => code === 0 ? resolve(stdout) : reject(new Error(options.capture ? 'Command failed with exit code ' + code : path.basename(program) + ' failed with exit code ' + code)));
  });
}
async function compose(args, options = {}) {
  const settings = await config();
  const localEnv = path.join(root, '.env');
  const auth = require('node:fs').existsSync(localEnv)
    ? require('node:util').parseEnv(await fs.readFile(localEnv, 'utf8')) : {};
  return run(docker, ['compose', '--project-name', 'tichsan_staging', '--env-file', envFile,
    '-f', 'compose.production.yaml', '-f', 'compose.staging.yaml', ...args], {
      ...options, env: { ...settings, GOOGLE_CLIENT_ID: auth.GOOGLE_CLIENT_ID || '', GOOGLE_CLIENT_SECRET: auth.GOOGLE_CLIENT_SECRET || '',
        PAYOS_CLIENT_ID: '', PAYOS_API_KEY: '', PAYOS_CHECKSUM_KEY: '',
        AI_API_KEY: '', AI_MODEL: '', EXPO_PUSH_ENABLED: 'false', EXPO_PUSH_ACCESS_TOKEN: '', ...options.env },
    });
}
async function config() {
  const text = await fs.readFile(envFile, 'utf8');
  const values = Object.fromEntries(text.split(/\r?\n/).filter(line => line && !line.startsWith('#')).map(line => {
    const at = line.indexOf('=');
    return [line.slice(0, at), line.slice(at + 1).replace(/^"|"$/g, '')];
  }));
  if (values.APP_ORIGIN !== origin || values.HTTPS_BIND !== '127.0.0.1' ||
    values.HTTPS_PORT !== '8443' || values.HTTP_PORT !== '8080' ||
    values.TLS_DIR !== path.join(local, 'tls').replaceAll('\\', '/')) throw new Error('This runner only targets the isolated local staging configuration');
  for (const [key, role] of [['DATABASE_URL', 'tichsan_runtime'], ['MIGRATION_DATABASE_URL', 'tichsan_migrator']]) {
    const url = new URL(values[key]);
    if (url.protocol !== 'postgresql:' || url.hostname !== 'postgres' || url.port !== '5432' ||
      url.pathname !== '/tichsan_staging' || url.username !== role) throw new Error('Staging must use its own container database and roles');
  }
  return values;
}
async function init() {
  await fs.mkdir(path.join(local, 'tls'), { recursive: true });
  await fs.mkdir(path.join(local, 'ca'), { recursive: true });
  const secret = () => randomBytes(32).toString('hex');
  try {
    const admin = secret(), migration = secret(), runtime = secret();
    await fs.writeFile(envFile, [
      'TICHSAN_IMAGE=tichsan:staging-local', 'APP_ORIGIN=' + origin,
      'HTTPS_BIND=127.0.0.1', 'HTTPS_PORT=8443', 'HTTP_PORT=8080',
      'TLS_DIR=' + path.join(local, 'tls').replaceAll('\\', '/'),
      'STAGING_POSTGRES_PASSWORD=' + admin, 'STAGING_MIGRATOR_PASSWORD=' + migration, 'STAGING_RUNTIME_PASSWORD=' + runtime,
      'MIGRATION_DATABASE_URL=postgresql://tichsan_migrator:' + migration + '@postgres:5432/tichsan_staging',
      'DATABASE_URL=postgresql://tichsan_runtime:' + runtime + '@postgres:5432/tichsan_staging?connection_limit=20&pool_timeout=20',
      'AUTH_ENCRYPTION_KEY=' + secret(), 'OPS_METRICS_TOKEN=' + secret(),
      'SMTP_URL=smtp://mailpit:1025', 'MAIL_FROM="TichSan Staging <account@staging.tichsan.test>"',
      'EXPO_PUSH_ENABLED=false', '',
    ].join('\n'), { flag: 'wx', mode: 0o600 });
  } catch (error) { if (error.code !== 'EEXIST') throw error; }
  await config();
  try { await fs.access(path.join(local, 'tls/fullchain.pem')); }
  catch {
    await run(docker, ['run', '--rm', '--user', '0',
      '--mount', 'type=bind,source=' + path.join(local, 'tls') + ',target=/certs',
      '--mount', 'type=bind,source=' + path.join(local, 'ca') + ',target=/ca',
      '--mount', 'type=bind,source=' + path.join(root, 'infra/staging-tls.cnf') + ',target=/server.cnf,readonly',
      'tichsan:staging-local', 'sh', '-ec',
      'umask 077; openssl req -x509 -newkey rsa:3072 -sha256 -nodes -keyout /ca/ca-key.pem -out /certs/ca.pem -days 30 -subj /CN=TichSan-Local-Staging-CA -addext basicConstraints=critical,CA:TRUE -addext keyUsage=critical,keyCertSign,cRLSign; openssl req -new -newkey rsa:2048 -nodes -keyout /certs/privkey.pem -out /certs/server.csr -config /server.cnf; openssl x509 -req -in /certs/server.csr -CA /certs/ca.pem -CAkey /ca/ca-key.pem -CAserial /ca/serial -CAcreateserial -out /certs/fullchain.pem -days 14 -sha256 -extfile /server.cnf -extensions server; chmod 644 /certs/fullchain.pem /certs/ca.pem; rm /certs/server.csr']);
  }
  console.log('Local staging secrets and CA ready. No system trust store was changed.');
}
module.exports = { root, local, envFile, origin, docker, run, compose, config, init };
if (require.main === module) {
  (async () => {
    const command = process.argv[2];
    if (command === 'init') return init();
    if (command === 'build') return run(docker, ['build', '--tag', 'tichsan:staging-local', '.']);
    await config();
    if (command === 'up') {
      await compose(['up', '-d', '--wait', '--wait-timeout', '240']);
      await compose(['restart', 'nginx']);
      await compose(['exec', '-T', 'nginx', 'nginx', '-t']);
    }
    else if (command === 'status') await compose(['ps', '--all']);
    else if (command === 'stop') await compose(['stop']);
    else throw new Error('Use init, build, up, status or stop');
  })().catch(error => { console.error(error.message); process.exitCode = 1; });
}
