const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { client } = require('./staging-client.cjs');
const { local, config, compose } = require('./staging.cjs');
async function main() {
  await config();
  const fixture = JSON.parse(await fs.readFile(path.join(local, 'fixtures.json'), 'utf8'));
  const transport = await client();
  try {
    const route = '/workspaces/' + fixture.owner.workspaceId + '/wallets';
    const before = await transport.request(route, { token: fixture.owner.token });
    assert.equal(before.status, 200);
    const started = performance.now();
    await compose(['restart', 'api']);
    let ready = false;
    for (let attempt = 0; attempt < 60 && !ready; attempt++) {
      try { ready = (await transport.request('/health/ready')).status === 200; } catch { /* Wait for the new process. */ }
      if (!ready) await new Promise(resolve => setTimeout(resolve, 500));
    }
    assert.ok(ready, 'API must recover after a container restart');
    const after = await transport.request(route, { token: fixture.owner.token });
    assert.equal(after.status, 200);
    const values = rows => rows.map(row => ({ id: row.id, balanceMinor: row.balanceMinor })).sort((a, b) => a.id.localeCompare(b.id));
    assert.deepEqual(values(after.json), values(before.json));
    const report = { at: new Date().toISOString(), readyAfterMs: Math.round(performance.now() - started),
      sessionRetained: true, walletBalancesRetained: true };
    await fs.mkdir(path.join(local, 'results'), { recursive: true });
    await fs.writeFile(path.join(local, 'results/restart.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
  } finally { transport.close(); }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
