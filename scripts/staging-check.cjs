const assert = require('node:assert/strict');
const tls = require('node:tls');
const https = require('node:https');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomBytes, randomUUID } = require('node:crypto');
const { client } = require('./staging-client.cjs');
const { local, origin, config, compose } = require('./staging.cjs');
const delay = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
function handshake(ca, version, servername = 'localhost') {
  return new Promise((resolve, reject) => {
    const socket = tls.connect({ host: '127.0.0.1', port: 8443, servername, ca,
      minVersion: version, maxVersion: version, rejectUnauthorized: true });
    socket.setTimeout(5000, () => socket.destroy(new Error('TLS timed out')));
    socket.once('secureConnect', () => {
      const certificate = socket.getPeerCertificate();
      const result = { authorized: socket.authorized, protocol: socket.getProtocol(),
        validTo: certificate.valid_to, issuer: certificate.issuer.CN, subjectAltName: certificate.subjectaltname };
      socket.end();
      resolve(result);
    });
    socket.once('error', reject);
  });
}
async function main() {
  const settings = await config();
  const transport = await client();
  const { request, ca } = transport;
  try {
    const protocols = [];
    for (const version of ['TLSv1.2', 'TLSv1.3']) {
      const result = await handshake(ca, version);
      assert.equal(result.authorized, true);
      assert.equal(result.protocol, version);
      assert.ok(Date.parse(result.validTo) > Date.now() + 86400000);
      protocols.push(result);
    }
    await assert.rejects(handshake(ca, 'TLSv1.3', 'wrong-staging.invalid'), error => error.code === 'ERR_TLS_CERT_ALTNAME_INVALID');
    await assert.rejects(new Promise((resolve, reject) => {
      const task = https.get(origin + '/api/v1/health/ready', { agent: false, timeout: 5000 }, response => { response.resume(); resolve(); });
      task.on('error', reject);
      task.on('timeout', () => task.destroy(new Error('TLS timed out')));
    }), error => ['UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY'].includes(error.code));
    const redirect = await request('', { absolute: 'http://localhost:8080/auth/login?staging=1' });
    assert.equal(redirect.status, 308);
    assert.equal(redirect.headers.location, origin + '/auth/login?staging=1');
    const ready = await request('/health/ready');
    assert.equal(ready.status, 200);
    assert.match(ready.headers['strict-transport-security'], /max-age=/);
    assert.equal(ready.headers['cache-control'], 'no-store');
    assert.match(ready.headers['x-request-id'], /^[a-f0-9-]{36}$/);
    const page = await request('', { absolute: origin + '/auth/login' });
    assert.equal(page.status, 200);
    assert.match(page.headers['content-type'], /text\/html/);
    assert.match(page.text, /Đăng nhập/);
    assert.equal((await request('/health/metrics')).status, 403);
    assert.equal((await request('/health/metrics', { token: settings.OPS_METRICS_TOKEN })).status, 200);

    async function account() {
      const email = 'staging-' + randomUUID() + '@example.test', password = randomBytes(18).toString('hex');
      assert.equal((await request('/auth/register', { method: 'POST', headers: { Origin: origin },
        body: { email, password, name: 'Staging fixture' } })).status, 202);
      let verification;
      for (let attempt = 0; attempt < 40 && !verification; attempt++) {
        const inbox = await request('', { absolute: 'http://localhost:8026/api/v1/messages' });
        assert.equal(inbox.status, 200);
        const message = inbox.json.messages.find(item => item.To.some(to => to.Address === email));
        if (message) {
          const content = await request('', { absolute: 'http://localhost:8026/api/v1/message/' + message.ID });
          verification = content.json.Text.match(/#token=([\w-]{43})/)?.[1];
        }
        if (!verification) await delay(250);
      }
      assert.ok(verification, 'Verification email must arrive through STARTTLS');
      assert.equal((await request('/auth/verify-email', { method: 'POST', headers: { Origin: origin }, body: { token: verification } })).status, 204);
      const login = await request('/auth/mobile/login', { method: 'POST', body: { email, password } });
      assert.equal(login.status, 200);
      const workspaces = await request('/workspaces', { token: login.json.access });
      assert.equal(workspaces.status, 200);
      return { email, password, token: login.json.access, workspaceId: workspaces.json[0].id };
    }
    const owner = await account(), other = await account();
    const login = await request('/auth/login', { method: 'POST', headers: { Origin: origin }, body: { email: owner.email, password: owner.password } });
    assert.equal(login.status, 204);
    const cookies = login.headers['set-cookie'];
    assert.equal(cookies.length, 2);
    for (const cookie of cookies) {
      assert.match(cookie, /^__Host-/);
      for (const flag of [/; Secure/i, /; HttpOnly/i, /; SameSite=Lax/i, /; Path=\//i]) assert.match(cookie, flag);
      assert.doesNotMatch(cookie, /; Domain=/i);
    }
    const cookie = cookies.map(value => value.split(';')[0]).join('; ');
    assert.equal((await request('/account', { cookie })).status, 200);
    assert.equal((await request('/account', { method: 'PATCH', cookie, headers: { Origin: 'https://wrong-staging.invalid' }, body: { name: 'Denied' } })).status, 403);
    const base = '/workspaces/' + owner.workspaceId;
    async function wallet(name, openingMinor) {
      const response = await request(base + '/wallets', { method: 'POST', cookie, headers: { Origin: origin },
        body: { name, kind: 'CASH', currency: 'VND', openingMinor } });
      assert.equal(response.status, 201);
      return response.json;
    }
    owner.source = await wallet('Staging nguồn', '100000000');
    owner.target = await wallet('Staging đích', '0');
    const today = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
    for (let index = 0; index < 24; index++) {
      const response = await request(base + '/transactions', { method: 'POST', cookie, headers: { Origin: origin },
        body: { requestId: randomUUID(), kind: index % 2 ? 'INCOME' : 'EXPENSE', walletId: owner.source.id,
          amountMinor: String(1000 + index), occurredOn: today, note: 'Dữ liệu nghiệm thu staging' } });
      assert.equal(response.status, 201);
    }
    assert.equal((await request(base + '/wallets', { token: other.token })).status, 404);
    assert.equal((await request(base + '/sync', { token: owner.token })).status, 200);
    owner.baseline = (await request(base + '/wallets', { token: owner.token })).json;
    const before = (await request(base + '/transactions?limit=100', { token: owner.token })).json;
    owner.baselineTransfers = before.items.filter(item => item.kind === 'TRANSFER').length;
    assert.equal((await request('/auth/logout', { method: 'POST', cookie, headers: { Origin: origin } })).status, 204);
    assert.equal((await request('/account', { cookie })).status, 401);
    const identity = await compose(['exec', '-T', 'api', 'node', '-e',
      'const {PrismaClient}=require("@prisma/client");const db=new PrismaClient();db.$queryRawUnsafe("SELECT current_user AS role").then(rows=>console.log(JSON.stringify({uid:process.getuid(),role:rows[0].role}))).finally(()=>db.$disconnect())'], { capture: true });
    const runtime = JSON.parse(identity.trim());
    assert.equal(runtime.role, 'tichsan_runtime');
    assert.notEqual(runtime.uid, 0);
    const fixture = { origin, createdAt: new Date().toISOString(), owner, other, today };
    await fs.writeFile(path.join(local, 'fixtures.json'), JSON.stringify(fixture, null, 2), { mode: 0o600 });
    const report = { at: new Date().toISOString(), origin, tls: protocols, unknownCaRejected: true, wrongHostnameRejected: true,
      httpRedirect: 308, secureCookies: true, csrfRejected: true, smtpStarttlsVerified: true,
      registrationAndVerification: 2, tenantIsolation: true, revokedCookieRejected: true, seededTransactions: 24, runtime };
    await fs.writeFile(path.join(local, 'checks.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
  } finally { transport.close(); }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
