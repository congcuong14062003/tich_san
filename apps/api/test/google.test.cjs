const assert = require('node:assert/strict');
const { test, before, after } = require('node:test');
const { randomBytes, randomUUID, generateKeyPairSync, sign } = require('node:crypto');
const { TOTP } = require('otpauth');

assert.ok(process.env.TICHSAN_TEST_DATABASE_URL, 'An isolated test database is required');
process.env.DATABASE_URL = process.env.TICHSAN_TEST_DATABASE_URL;
process.env.NODE_ENV = 'test';
process.env.APP_ORIGIN = 'http://localhost:3000';
process.env.AUTH_ENCRYPTION_KEY = randomBytes(32).toString('hex');
process.env.GOOGLE_CLIENT_ID = 'test-client';
process.env.GOOGLE_CLIENT_SECRET = 'test-secret';
const { createApp } = require('../dist/app');
const { Database } = require('../dist/database');
const { GoogleProvider, googleClaims } = require('../dist/google-provider');
const { hashPassword, encryptSecret, newTotpSecret } = require('../dist/crypto');
let app, db, base, provider, profile;
const password = 'a long test password';
const users = [];

before(async () => {
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  db = app.get(Database);
  provider = app.get(GoogleProvider);
  provider.exchange = async () => profile;
  base = (await app.getUrl()) + '/api/v1';
});
after(async () => {
  if (!app) return;
  await db.user.deleteMany({ where: { id: { in: users } } });
  app.getHttpServer().closeAllConnections();
  await app.close();
});

function google(email, authoritative = true) {
  return { issuer: 'https://accounts.google.com', subject: randomUUID(), email, emailVerified: true,
    emailAuthoritative: authoritative, name: 'Google test' };
}
async function seed(email, mfa = false) {
  const secret = newTotpSecret();
  const user = await db.user.create({ data: { email, passwordHash: await hashPassword(password), verifiedAt: new Date(),
    profile: { create: { name: 'Existing' } }, settings: { create: {} },
    personalWorkspace: { create: { name: 'Personal', kind: 'PERSONAL' } } } });
  users.push(user.id);
  if (mfa) await db.user.update({ where: { id: user.id }, data: { totpSecret: encryptSecret(secret, Buffer.from(process.env.AUTH_ENCRYPTION_KEY, 'hex'), user.id) } });
  return { user, secret };
}
function browser() {
  const cookies = new Map();
  return async (path, method = 'GET', body) => {
    const response = await fetch(base + path, { method, redirect: 'manual', headers: {
      cookie: [...cookies].map(([k, v]) => k + '=' + v).join('; '),
      ...(method === 'POST' ? { origin: process.env.APP_ORIGIN, 'content-type': 'application/json' } : {}),
    }, body: body ? JSON.stringify(body) : undefined });
    for (const value of response.headers.getSetCookie()) {
      const [key, val] = value.split(';')[0].split('=');
      if (val) cookies.set(key, val); else cookies.delete(key);
    }
    return response;
  };
}
async function callback(call) {
  const start = await call('/auth/google');
  assert.equal(start.status, 303);
  const state = new URL(start.headers.get('location')).searchParams.get('state');
  return call('/auth/google/callback?code=test&state=' + state);
}

test('Google claims reject wrong audience, nonce, issuer and unverified email', () => {
  const claims = { iss: 'https://accounts.google.com', aud: 'client', exp: 200, iat: 90, nonce: 'nonce',
    sub: '123', email: 'Example@gmail.com', email_verified: true };
  assert.equal(googleClaims(claims, 'client', 'nonce', 100).emailAuthoritative, true);
  assert.equal(googleClaims({ ...claims, email: 'x@example.com' }, 'client', 'nonce', 100).emailAuthoritative, false);
  for (const change of [{ aud: 'other' }, { nonce: 'other' }, { iss: 'evil' }, { exp: 99 }, { email_verified: false }]) {
    assert.throws(() => googleClaims({ ...claims, ...change }, 'client', 'nonce', 100));
  }
});

test('Google token exchange verifies RSA signature and PKCE', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'key-1', alg: 'RS256', use: 'sig' };
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const head = encode({ alg: 'RS256', kid: 'key-1' });
  const payload = encode({ iss: 'https://accounts.google.com', aud: 'test-client', iat: now, exp: now + 300,
    nonce: 'nonce', sub: 'subject', email: 'test@gmail.com', email_verified: true });
  const token = head + '.' + payload + '.' + sign('RSA-SHA256', Buffer.from(head + '.' + payload), privateKey).toString('base64url');
  const original = global.fetch;
  let tampered = false;
  global.fetch = async (url, options) => {
    if (String(url).includes('oauth2.googleapis.com/token')) {
      assert.equal(options.body.get('code_verifier'), 'verifier');
      return Response.json({ id_token: tampered ? head + '.' + payload + '.AAAA' : token });
    }
    if (String(url).includes('www.googleapis.com/oauth2/v3/certs')) return Response.json({ keys: [jwk] });
    throw new Error('Unexpected URL');
  };
  try {
    const localProvider = new GoogleProvider({ googleClientId: 'test-client', googleClientSecret: 'secret', googleRedirectUri: 'http://localhost/callback' });
    assert.equal((await localProvider.exchange({ code: 'code', nonce: 'nonce', pkceVerifier: 'verifier' })).subject, 'subject');
    tampered = true;
    await assert.rejects(localProvider.exchange({ code: 'code', nonce: 'nonce', pkceVerifier: 'verifier' }));
  } finally { global.fetch = original; }
});

test('existing password account and Google share the same user and workspace', async () => {
  const email = randomUUID() + '@gmail.com';
  const { user } = await seed(email);
  profile = google(email);
  const call = browser();
  assert.match((await callback(call)).headers.get('location'), /\/workspace$/);
  assert.equal((await (await call('/account')).json()).id, user.id);
  const passwordCall = browser();
  assert.equal((await passwordCall('/auth/login', 'POST', { email, password })).status, 204);
  assert.equal((await (await passwordCall('/account')).json()).id, user.id);
  assert.equal(await db.user.count({ where: { email } }), 1);
  assert.equal(await db.workspace.count({ where: { personalOwnerId: user.id } }), 1);
});

test('Google sign-in respects existing MFA and one-time challenge', async () => {
  const email = randomUUID() + '@gmail.com';
  const { user, secret } = await seed(email, true);
  profile = google(email);
  const call = browser();
  assert.match((await callback(call)).headers.get('location'), /google=confirm/);
  assert.equal((await call('/account')).status, 401);
  assert.deepEqual(await (await call('/auth/google/challenge')).json(), { needsPassword: false, needsMfa: true });
  assert.equal((await call('/auth/google/complete', 'POST', { code: '000000' })).status, 401);
  assert.equal((await call('/auth/google/complete', 'POST', { code: new TOTP({ secret }).generate() })).status, 204);
  assert.equal((await (await call('/account')).json()).id, user.id);
  assert.equal((await call('/auth/google/complete', 'POST', { code: '000000' })).status, 401);
});

test('third-party email requires password proof before linking', async () => {
  const email = randomUUID() + '@example.test';
  const { user } = await seed(email);
  profile = google(email, false);
  const call = browser();
  assert.match((await callback(call)).headers.get('location'), /google=confirm/);
  assert.deepEqual(await (await call('/auth/google/challenge')).json(), { needsPassword: true, needsMfa: false });
  assert.equal((await call('/auth/google/complete', 'POST', { password: 'incorrect password' })).status, 401);
  assert.equal((await call('/auth/google/complete', 'POST', { password })).status, 204);
  assert.equal((await (await call('/account')).json()).id, user.id);
});

test('new Google account is reused and state is required', async () => {
  const email = randomUUID() + '@gmail.com';
  profile = google(email);
  const call = browser();
  assert.match((await call('/auth/google/callback?code=x&state=wrong')).headers.get('location'), /google=failed/);
  assert.match((await callback(call)).headers.get('location'), /\/workspace$/);
  const account = await (await call('/account')).json();
  users.push(account.id);
  assert.equal(account.hasPassword, false);
  assert.equal('passwordHash' in account, false);
  const second = browser();
  await callback(second);
  assert.equal((await (await second('/account')).json()).id, account.id);
});
