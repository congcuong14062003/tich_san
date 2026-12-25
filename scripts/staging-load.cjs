const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { client } = require('./staging-client.cjs');
const { root, local, config, docker, run, compose } = require('./staging.cjs');
const k6Image = 'grafana/k6@sha256:3d8e5c7f1d53ec59408c2ffbd9943602a0985ffcbd4a2430ec00f3ffca89796e';
async function main() {
  await config();
  const fixturePath = path.join(local, 'fixtures.json');
  const fixture = JSON.parse(await fs.readFile(fixturePath, 'utf8'));
  const transport = await client();
  const { request } = transport;
  let timer;
  const resources = [];
  let measuring = false;
  async function sample() {
    if (measuring) return;
    measuring = true;
    try {
      const ids = (await compose(['ps', '-q', 'api', 'web', 'postgres', 'nginx'], { capture: true })).trim().split(/\s+/);
      const output = await run(docker, ['stats', '--no-stream', '--format', '{{json .}}', ...ids], { capture: true });
      resources.push({ at: new Date().toISOString(), containers: output.trim().split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line)) });
    } catch { resources.push({ at: new Date().toISOString(), error: 'Resource sampling failed' }); }
    finally { measuring = false; }
  }
  try {
    for (const actor of [fixture.owner, fixture.other]) {
      const login = await request('/auth/mobile/login', { method: 'POST', body: { email: actor.email, password: actor.password } });
      assert.equal(login.status, 200, 'Refresh the staging fixture before load');
      actor.token = login.json.access;
    }
    const base = '/workspaces/' + fixture.owner.workspaceId;
    const before = await request(base + '/wallets', { token: fixture.owner.token });
    assert.equal(before.status, 200);
    const historyBefore = await request(base + '/transactions?kind=TRANSFER&limit=100', { token: fixture.owner.token });
    assert.equal(historyBefore.status, 200);
    assert.equal(historyBefore.json.nextCursor, null, 'Use a fresh staging fixture for a bounded reconciliation');
    await fs.writeFile(fixturePath, JSON.stringify(fixture, null, 2), { mode: 0o600 });
    const results = path.join(local, 'results');
    await fs.mkdir(results, { recursive: true });
    for (const name of ['load-summary.json', 'verification.json', 'rate-limit.json', 'resources.json']) {
      await fs.rm(path.join(results, name), { force: true });
    }
    await sample();
    timer = setInterval(() => { void sample(); }, 15000);
    let workloadError;
    try {
      await run(docker, ['run', '--rm', '--user', String(process.getuid?.() ?? 1000),
        '--network', process.platform === 'linux' ? 'host' : 'tichsan_staging_default',
        '--env', 'K6_NO_USAGE_REPORT=true', '--env', 'SSL_CERT_FILE=/certs/ca.pem', '--env', 'BASE_URL=' + (process.platform === 'linux' ? 'https://localhost:8443' : 'https://host.docker.internal:8443'),
        '--mount', 'type=bind,source=' + path.join(local, 'tls/ca.pem') + ',target=/certs/ca.pem,readonly',
        '--mount', 'type=bind,source=' + fixturePath + ',target=/fixtures/fixtures.json,readonly',
        '--mount', 'type=bind,source=' + path.join(root, 'scripts/staging-load.js') + ',target=/load.js,readonly',
        '--mount', 'type=bind,source=' + results + ',target=/results',
        k6Image, 'run', '--quiet', '/load.js']);
    } catch (error) { workloadError = error; }
    clearInterval(timer);
    await sample();
    let summary;
    try { summary = JSON.parse(await fs.readFile(path.join(results, 'load-summary.json'), 'utf8')); }
    catch (error) { throw workloadError || error; }
    const after = await request(base + '/wallets', { token: fixture.owner.token });
    assert.equal(after.status, 200);
    const count = summary.metrics.committed_transfers?.values.count ?? 0;
    for (const wallet of before.json) {
      const delta = wallet.id === fixture.owner.source.id ? -1000n * BigInt(count)
        : wallet.id === fixture.owner.target.id ? 1000n * BigInt(count) : 0n;
      assert.equal(BigInt(after.json.find(item => item.id === wallet.id).balanceMinor), BigInt(wallet.balanceMinor) + delta);
    }
    const afterHistory = await request(base + '/transactions?kind=TRANSFER&limit=100', { token: fixture.owner.token });
    assert.equal(afterHistory.status, 200);
    assert.equal(afterHistory.json.items.length - historyBefore.json.items.length, count);
    const id = fixture.owner.workspaceId;
    assert.match(id, /^[a-f0-9-]{36}$/);
    const ledger = JSON.parse((await compose(['exec', '-T', 'postgres', 'psql', '-X', '-A', '-t', '-v', 'ON_ERROR_STOP=1',
      '-U', 'tichsan_bootstrap', '-d', 'tichsan_staging', '-c',
      "SELECT json_build_object('unbalanced', (SELECT count(*) FROM (SELECT transaction_id FROM transaction_entries WHERE workspace_id='" + id + "' GROUP BY transaction_id HAVING sum(amount_minor) <> 0) x), 'mutations', (SELECT count(*) FROM mobile_mutations WHERE workspace_id='" + id + "'))"], { capture: true })).trim());
    assert.equal(ledger.unbalanced, 0);
    assert.equal(ledger.mutations, afterHistory.json.items.length);
    const report = {
      at: new Date().toISOString(), origin: fixture.origin, path: 'Docker k6 -> published HTTPS port 8443 -> Nginx TLS -> runtime API -> PostgreSQL',
      k6Image, tlsVerificationEnabled: true, requests: summary.metrics.http_reqs.values.count,
      unexpectedFailureRate: summary.metrics.http_req_failed.values.rate,
      readP95Ms: summary.metrics['http_req_duration{operation:read}'].values['p(95)'],
      readP99Ms: summary.metrics['http_req_duration{operation:read}'].values['p(99)'],
      webP95Ms: summary.metrics['http_req_duration{operation:web}'].values['p(95)'],
      webRequests: summary.metrics.web_page_requests?.values.count ?? 0,
      writeP95Ms: summary.metrics['http_req_duration{operation:write}'].values['p(95)'],
      droppedIterations: summary.metrics.dropped_iterations?.values.count ?? 0,
      transfersCommitted: count, retries: summary.metrics.duplicate_submissions?.values.count ?? 0,
      tenantDenials: summary.metrics.isolation_denials?.values.count ?? 0, ledgerBalanced: true, balancesReconciled: true,
      thresholdsPassed: Object.values(summary.metrics).every(metric => Object.values(metric.thresholds || {}).every(rule => rule.ok)),
    };
    await fs.writeFile(path.join(results, 'resources.json'), JSON.stringify(resources, null, 2));
    await fs.writeFile(path.join(results, 'verification.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
    if (workloadError) throw workloadError;
    await require('./staging-rate-check.cjs').check(request);
  } finally { clearInterval(timer); transport.close(); }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
