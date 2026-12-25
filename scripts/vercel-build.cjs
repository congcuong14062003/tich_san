const { spawnSync } = require('node:child_process');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
function run(cli, args, cwd = root, env = process.env) {
  const result = spawnSync(process.execPath, [cli, ...args], { cwd, env, stdio: 'inherit', windowsHide: true });
  if (result.error || result.status !== 0) throw new Error('Vercel build step failed');
}
function build(target) {
  if (target === 'web') {
    const cwd = path.join(root, 'apps/web');
    run(require.resolve('next/dist/bin/next', { paths: [cwd] }), ['build', '--webpack'], cwd);
    return;
  }
  if (target !== 'api') throw new Error('Use api or web as the build target');
  const cwd = path.join(root, 'apps/api');
  const prisma = require.resolve('prisma/build/index.js', { paths: [cwd] });
  run(prisma, ['generate'], cwd);
  if (process.env.VERCEL_ENV === 'production') {
    if (!process.env.MIGRATION_DATABASE_URL) throw new Error('Set MIGRATION_DATABASE_URL for production migrations');
    run(prisma, ['migrate', 'deploy'], cwd, { ...process.env, DATABASE_URL: process.env.MIGRATION_DATABASE_URL });
  }
  run(require.resolve('typescript/bin/tsc'), ['-p', path.join(cwd, 'tsconfig.build.json')]);
}
if (require.main === module) {
  try { build(process.argv[2]); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { build };
