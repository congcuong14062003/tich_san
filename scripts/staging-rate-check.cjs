const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { local, config } = require('./staging.cjs');
const { client } = require('./staging-client.cjs');
async function check(request) {
  const statuses = [], started = performance.now();
  // A short burst may straddle two fixed windows. At most 120 writes may
  // pass across two 60-write windows, regardless of their alignment.
  for (let attempt = 0; attempt < 125; attempt++) {
    const response = await request('/auth/mobile/login', { method: 'POST',
      headers: { 'X-Forwarded-For': '198.51.100.' + (attempt + 1) },
      body: { email: 'rate-' + randomUUID() + '@example.test', password: 'staging-invalid-credentials' } });
    assert.ok([401, 429].includes(response.status));
    statuses.push(response.status);
  }
  const elapsed = Math.round(performance.now() - started);
  const denied = statuses.filter(status => status === 429).length;
  assert.ok(elapsed < 60000, 'Rate probe must fit within at most two fixed windows');
  assert.ok(denied >= 5, 'Forwarded headers must not bypass the two-window IP limit');
  const report = { at: new Date().toISOString(), requests: statuses.length, durationMs: elapsed, denied,
    forwardedSpoofingDidNotBypassLimit: true, maximumWindowsCrossed: 2 };
  await fs.mkdir(path.join(local, 'results'), { recursive: true });
  await fs.writeFile(path.join(local, 'results/rate-limit.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  return report;
}
module.exports = { check };
if (require.main === module) {
  (async () => {
    await config();
    const transport = await client();
    try { await check(transport.request); } finally { transport.close(); }
  })().catch(error => { console.error(error.message); process.exitCode = 1; });
}
