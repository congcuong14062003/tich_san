const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { test, before, after } = require('node:test');
const { SMTPServer } = require('smtp-server');
const { TOTP } = require('otpauth');
const payos = require('./payos-fixture.cjs').fixture();

assert.ok(process.env.TICHSAN_TEST_DATABASE_URL, 'Set TICHSAN_TEST_DATABASE_URL to an isolated migrated PostgreSQL database');
process.env.DATABASE_URL = process.env.TICHSAN_TEST_DATABASE_URL;
process.env.NODE_ENV = 'test';
process.env.APP_ORIGIN = 'http://localhost:3000';
process.env.AUTH_ENCRYPTION_KEY = randomBytes(32).toString('hex');
process.env.ENABLE_API_DOCS = 'true';
process.env.EXPO_PUSH_ENABLED = 'true';

const { createApp } = require('../dist/app');
const { Database } = require('../dist/database');
const { MobilePush } = require('../dist/mobile/push');

const mail = new Map();
const emails = new Set();
const paymentIds = new Set();
const smtp = new SMTPServer({
  closeTimeout: 1000,
  disabledCommands: ['AUTH', 'STARTTLS'],
  onData(stream, session, callback) {
    let data = '';
    stream.on('data', chunk => { data += chunk.toString(); });
    stream.on('end', () => {
      for (const recipient of session.envelope.rcptTo) mail.set(recipient.address, data);
      callback();
    });
  },
});
const password = 'test account password 123';
let app;
let base;
let db;

before(async () => {
  await payos.start();
  await new Promise(resolve => smtp.listen(0, '127.0.0.1', resolve));
  process.env.SMTP_URL = 'smtp://127.0.0.1:' + smtp.server.address().port;
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  db = app.get(Database);
});

after(async () => {
  if (app) {
    await db.user.deleteMany({ where: { email: { in: [...emails] } } });
    await db.payment.deleteMany({ where: { id: { in: [...paymentIds] } } });
    await db.rateLimit.deleteMany({ where: { key: require('../dist/crypto').digest('ip:127.0.0.1') } });
    app.getHttpServer().closeAllConnections();
    await app.close();
  }
  await new Promise(resolve => smtp.close(resolve));
  await payos.stop();
});

function browser() {
  const cookies = new Map();
  return {
    set(name, value) { cookies.set(name, value); },
    get(name) { return cookies.get(name); },
    async call(path, { status = 200, method = 'GET', body, origin = process.env.APP_ORIGIN } = {}) {
      const headers = { Cookie: [...cookies].map(([key, value]) => key + '=' + value).join('; '), 'User-Agent': 'TichSan integration test' };
      if (origin) headers.Origin = origin;
      if (body) headers['Content-Type'] = 'application/json';
      const response = await fetch(base + '/api/v1' + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
      assert.equal(response.status, status, path + ' ' + await response.clone().text());
      for (const header of response.headers.getSetCookie()) {
        const [cookie] = header.split(';');
        const [name, value] = cookie.split('=');
        assert.match(header, /HttpOnly/i);
        assert.match(header, /SameSite=Lax/i);
        if (value) cookies.set(name, value);
        else cookies.delete(name);
      }
      return response;
    },
  };
}

async function getEmailToken(email, path) {
  for (let iteration = 0; iteration < 60; iteration++) {
    const raw = (mail.get(email) ?? '').replace(/=\r?\n/g, '').replace(/=3D/g, '=');
    const token = raw.match(new RegExp('/auth/' + path + '#token=([\\w-]{43})'))?.[1];
    if (token) { mail.delete(email); return token; }
    await delay(50);
  }
  throw new Error('Expected SMTP message was not delivered');
}

async function register(client, verify = true) {
  const email = randomUUID() + '@example.test';
  emails.add(email);
  await client.call('/auth/register', { method: 'POST', status: 202, body: { email, password, name: 'Người dùng thử' } });
  if (verify) {
    const token = await getEmailToken(email, 'verify');
    await client.call('/auth/verify-email', { method: 'POST', status: 204, body: { token } });
    await client.call('/auth/verify-email', { method: 'POST', status: 400, body: { token } });
  }
  return email;
}

async function login(client, email, extra = {}, status = 204) {
  return client.call('/auth/login', { method: 'POST', status, body: { email, password, ...extra } });
}

test('email verification, privacy isolation, settings, remote revocation, export and deletion', async () => {
  const a = browser();
  const b = browser();
  const remote = browser();
  const emailA = await register(a, false);
  await login(a, emailA, {}, 403);
  const token = await getEmailToken(emailA, 'verify');
  await a.call('/auth/verify-email', { method: 'POST', status: 204, body: { token } });
  await login(a, emailA);
  await login(remote, emailA);
  const emailB = await register(b);
  await login(b, emailB);

  const [workspace] = await (await a.call('/workspaces')).json();
  assert.equal(workspace.kind, 'PERSONAL');
  assert.equal(workspace.role, 'OWNER');
  await a.call('/workspaces/' + workspace.id);
  await b.call('/workspaces/' + workspace.id, { status: 404 });
  const [other] = await (await b.call('/workspaces')).json();
  assert.notEqual(workspace.id, other.id);

  const input = { name: 'Nguyễn An', locale: 'vi', currency: 'USD' };
  await a.call('/account', { method: 'PATCH', body: input, status: 403, origin: 'https://elsewhere.example' });
  await a.call('/account', { method: 'PATCH', body: { ...input, roleKey: 'ADMIN' }, status: 400 });
  const changed = await (await a.call('/account', { method: 'PATCH', body: input })).json();
  assert.equal(changed.profile.name, input.name);
  assert.equal(changed.settings.currency, 'USD');

  const sessions = await (await a.call('/account/sessions')).json();
  assert.equal(sessions.length, 2);
  const otherSession = sessions.find(session => !session.current).id;
  await b.call('/account/sessions/' + otherSession, { method: 'DELETE', status: 404 });
  await a.call('/account/sessions/' + otherSession, { method: 'DELETE', status: 204 });
  await remote.call('/account', { status: 401 });
  const response = await a.call('/account/export');
  assert.match(response.headers.get('content-disposition'), /attachment/);
  const exported = await response.text();
  assert.match(exported, /Nguyễn An/);
  assert.doesNotMatch(exported, /passwordHash|accessDigest|refreshDigest|totpSecret/);
  await a.call('/account/delete', { method: 'POST', body: { password }, status: 204 });
  assert.equal(await db.workspace.count({ where: { id: workspace.id } }), 0);
  assert.equal(await db.user.count({ where: { email: emailA } }), 0);
  await a.call('/account', { status: 401 });
  await b.call('/account');
});

test('access expiry, single-use refresh, reuse revocation and one-time password reset', async () => {
  const user = browser();
  const replay = browser();
  const email = await register(user);
  await login(user, email);
  replay.set('tichsan_refresh', user.get('tichsan_refresh'));
  const record = await db.user.findUnique({ where: { email } });
  await db.session.updateMany({ where: { userId: record.id }, data: { accessExpiresAt: new Date(0) } });
  await user.call('/account', { status: 401 });
  await user.call('/auth/refresh', { method: 'POST', status: 204 });
  await user.call('/account');
  await replay.call('/auth/refresh', { method: 'POST', status: 401 });
  await user.call('/account', { status: 401 });
  await login(user, email);
  await user.call('/auth/forgot-password', { method: 'POST', body: { email }, status: 202 });
  const token = await getEmailToken(email, 'reset');
  const newPassword = 'fresh test password string';
  await user.call('/auth/reset-password', { method: 'POST', body: { token, password: newPassword }, status: 204 });
  await user.call('/auth/reset-password', { method: 'POST', body: { token, password }, status: 400 });
  await user.call('/account', { status: 401 });
  await login(user, email, {}, 401);
  await login(user, email, { password: newPassword });
  await user.call('/account/password', { method: 'POST', body: { password: newPassword, newPassword: password }, status: 204 });
  await user.call('/account', { status: 401 });
  await login(user, email);
});

test('TOTP enrollment, recovery code consumption and 2FA removal', async () => {
  const owner = browser();
  const second = browser();
  const email = await register(owner);
  await login(owner, email);
  await login(second, email);
  const { secret } = await (await owner.call('/account/2fa/setup', { method: 'POST', body: { password } })).json();
  const code = new TOTP({ secret }).generate();
  const { recoveryCodes } = await (await owner.call('/account/2fa/enable', { method: 'POST', body: { code } })).json();
  assert.equal(recoveryCodes.length, 8);
  await second.call('/account', { status: 401 });
  const challenge = await login(second, email, {}, 401);
  assert.equal((await challenge.json()).code, 'MFA_REQUIRED');
  await login(second, email, { code }, 401);
  await login(second, email, { code: recoveryCodes[0] });
  await login(browser(), email, { code: recoveryCodes[0] }, 401);
  await second.call('/account/2fa/disable', { method: 'POST', body: { password, code: recoveryCodes[1] }, status: 204 });
  await login(browser(), email);
});

test('global request validation and generated OpenAPI routes', async () => {
  const client = browser();
  await client.call('/health/ready');
  await client.call('/auth/register', { method: 'POST', origin: false, body: { email: 'invalid' }, status: 403 });
  await client.call('/auth/register', { method: 'POST', body: { email: 'invalid' }, status: 400 });
  const response = await fetch(base + '/api/openapi.json');
  assert.equal(response.status, 200);
  const api = await response.json();
  assert.ok(api.paths['/api/v1/account/export'].get);
  assert.ok(api.paths['/api/v1/workspaces/{id}'].get);
});

test('account login throttling counts repeated failures', async () => {
  const client = browser();
  const missing = randomUUID() + '@example.test';
  for (let attempt = 0; attempt < 10; attempt++) await login(client, missing, {}, 401);
  await login(client, missing, {}, 429);
});

test('Phase 2 ledger, debt, asset valuation, cross-tenant isolation and deletion', async () => {
  await db.rateLimit.deleteMany({ where: { key: require('../dist/crypto').digest('ip:127.0.0.1') } });
  const a = browser();
  const b = browser();
  const emailA = await register(a);
  const emailB = await register(b);
  await login(a, emailA);
  await login(b, emailB);
  const [spaceA] = await (await a.call('/workspaces')).json();
  const [spaceB] = await (await b.call('/workspaces')).json();
  const rootA = '/workspaces/' + spaceA.id;
  const rootB = '/workspaces/' + spaceB.id;
  const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
  const older = new Date(Date.now() - 42 * 86_400_000).toISOString().slice(0, 10);

  async function create(client, root, path, body, status = 201) {
    return (await client.call(root + path, { method: 'POST', body, status })).json();
  }
  const wallet = (name, kind, openingMinor, currency = 'VND') => ({ name, kind, currency, openingMinor });
  const bank = await create(a, rootA, '/wallets', wallet('Ngân hàng A', 'BANK', '1000000'));
  const investment = await create(a, rootA, '/wallets', wallet('Đầu tư A', 'INVESTMENT', '2000000'));
  const usd = await create(a, rootA, '/wallets', wallet('USD', 'CASH', '1250', 'USD'));
  assert.equal((await create(a, rootA, '/wallets', wallet('Quá giới hạn', 'CASH', '0'), 409)).code, 'WALLET_LIMIT');
  const other = await create(b, rootB, '/wallets', wallet('Ngân hàng B', 'BANK', '900'));
  await b.call(rootA + '/wallets', { status: 404 });
  await b.call(rootA + '/dashboard', { status: 404 });
  await b.call(rootB + '/wallets/' + bank.id, { method: 'PATCH', body: { name: 'Không có quyền', archived: false }, status: 404 });
  await b.call(rootB + '/transactions?walletId=' + bank.id, { status: 404 });

  const movement = (kind, walletId, amountMinor, extra = {}) =>
    ({ kind, walletId, amountMinor, occurredOn: today, requestId: randomUUID(), ...extra });
  const income = await create(a, rootA, '/transactions', movement('INCOME', bank.id, '300000', { category: 'Lương' }));
  const expense = await create(a, rootA, '/transactions', movement('EXPENSE', bank.id, '50000', { category: 'Ăn uống' }));
  const transfer = movement('TRANSFER', bank.id, '300000', { destinationWalletId: investment.id, note: 'Tích sản' });
  const [first, replay] = await Promise.all([
    create(a, rootA, '/transactions', transfer), create(a, rootA, '/transactions', transfer),
  ]);
  assert.equal(first.id, replay.id);
  assert.equal((await create(a, rootA, '/transactions', { ...transfer, amountMinor: '1' }, 409)).code, 'REQUEST_ALREADY_USED');
  const foreignTransfer = movement('TRANSFER', other.id, '1', { destinationWalletId: investment.id });
  await create(b, rootB, '/transactions', foreignTransfer, 404);
  await create(a, rootA, '/transactions', movement('TRANSFER', bank.id, '1', { destinationWalletId: usd.id }), 400);
  await b.call(rootB + '/transactions/' + income.id, { method: 'DELETE', status: 404 });

  const correctionBody = movement('EXPENSE', bank.id, '80000', { category: 'Ăn uống' });
  const corrected = await (await a.call(rootA + '/transactions/' + expense.id, { method: 'PATCH', body: correctionBody })).json();
  assert.notEqual(corrected.id, expense.id);
  await a.call(rootA + '/transactions/' + corrected.id, { method: 'DELETE', status: 204 });
  await a.call(rootA + '/transactions/' + corrected.id, { method: 'DELETE', status: 204 });
  const rows = await (await a.call(rootA + '/transactions?limit=1')).json();
  const next = await (await a.call(rootA + '/transactions?limit=1&after=' + rows.nextCursor)).json();
  assert.notEqual(rows.items[0].id, next.items[0].id);
  assert.equal((await (await a.call(rootA + '/transactions?kind=TRANSFER&search=T%C3%ADch')).json()).items[0].id, first.id);

  const included = await create(a, rootA, '/assets', { name: 'Vị thế trong ví', kind: 'ETF', currency: 'VND', includedWalletId: investment.id });
  const independent = await create(a, rootA, '/assets', { name: 'Vàng', kind: 'GOLD', currency: 'VND', costMinor: '280000' });
  await create(a, rootA, '/assets', { name: 'Chưa định giá', kind: 'OTHER', currency: 'VND' });
  for (const [id, amount, day] of [[included.id, '350000', today], [independent.id, '380000', older], [independent.id, '400000', today]]) {
    await create(a, rootA, '/assets/' + id + '/valuations', { valueMinor: amount, valuedOn: day });
  }
  await b.call(rootB + '/assets/' + included.id + '/valuations', { status: 404 });
  await create(b, rootB, '/assets/' + included.id + '/valuations', { valueMinor: '123', valuedOn: today }, 404);
  const aAssets = await (await a.call(rootA + '/assets')).json();
  assert.equal(aAssets.find(asset => asset.id === independent.id).gainMinor, '120000');
  assert.equal((await (await a.call(rootA + '/assets/' + independent.id + '/valuations')).json()).length, 2);
  assert.deepEqual(await (await b.call(rootB + '/assets')).json(), []);
  const staleAsset = await create(a, rootA, '/assets', { name: 'Định giá cũ', kind: 'OTHER', currency: 'VND' });
  await create(a, rootA, '/assets/' + staleAsset.id + '/valuations', { valueMinor: '0', valuedOn: older });
  assert.equal((await (await a.call(rootA + '/dashboard?period=day')).json()).groups.find(row => row.currency === 'VND').staleValuations, 1);
  await a.call(rootA + '/assets/' + staleAsset.id, { method: 'PATCH', body: { name: staleAsset.name, kind: 'OTHER', archived: true } });

  const debt = await create(a, rootA, '/debts', { name: 'Vay mua xe', kind: 'AUTO', currency: 'VND', principalMinor: '500000', dueOn: today });
  const pay = { walletId: bank.id, principalMinor: '100000', interestMinor: '10000', occurredOn: today, requestId: randomUUID() };
  const payment = await create(a, rootA, '/debts/' + debt.id + '/payments', pay);
  assert.equal((await create(a, rootA, '/debts/' + debt.id + '/payments', pay)).id, payment.id);
  await create(b, rootB, '/debts/' + debt.id + '/payments', { ...pay, walletId: other.id }, 404);
  assert.equal((await create(a, rootA, '/debts/' + debt.id + '/payments', { ...pay, principalMinor: '500000', requestId: randomUUID() }, 409)).code, 'DEBT_OVERPAYMENT');
  assert.equal((await (await a.call(rootA + '/debts')).json())[0].remainingMinor, '400000');
  assert.equal((await (await a.call(rootA + '/transactions?debtId=' + debt.id)).json()).items[0].id, payment.id);

  const dashboard = await (await a.call(rootA + '/dashboard?period=day')).json();
  assert.deepEqual(dashboard.groups.find(row => row.currency === 'VND'), {
    currency: 'VND', walletAssetsMinor: '3190000', otherAssetsMinor: '400000', assetsMinor: '3590000',
    debtsMinor: '400000', netWorthMinor: '3190000', incomeMinor: '300000', expensesMinor: '10000',
    netCashFlowMinor: '290000', missingValuations: 1, staleValuations: 0,
  });
  assert.equal(dashboard.groups.find(row => row.currency === 'USD').assetsMinor, '1250');
  assert.equal(dashboard.cashFlow[0].income, '300000');
  assert.equal(dashboard.expenseCategories[0].category, 'Lãi vay');
  await a.call(rootA + '/transactions/' + payment.id, { method: 'DELETE', status: 204 });
  assert.equal((await (await a.call(rootA + '/debts')).json())[0].remainingMinor, '500000');
  await create(a, rootA, '/debts/' + debt.id + '/payments', { ...pay, requestId: randomUUID() });

  const credit = await create(b, rootB, '/wallets', wallet('Thẻ B', 'CREDIT', '-200'));
  await create(b, rootB, '/transactions', movement('TRANSFER', other.id, '150', { destinationWalletId: credit.id }));
  await create(b, rootB, '/transactions', movement('EXPENSE', credit.id, '50'));
  const bDash = (await (await b.call(rootB + '/dashboard?period=day')).json()).groups[0];
  assert.equal(bDash.debtsMinor, '100');
  assert.equal(bDash.expensesMinor, '50');
  assert.equal(bDash.assetsMinor, '750');
  await a.call(rootA + '/dashboard?period=custom&from=2026-02-30&to=' + today, { status: 400 });
  assert.equal((await a.call(rootA + '/dashboard?period=custom&from=' + today + '&to=' + today)).status, 200);

  const session = a.get('tichsan_access');
  async function spend() {
    return fetch(base + '/api/v1' + rootA + '/transactions', {
      method: 'POST', headers: { Origin: process.env.APP_ORIGIN, Cookie: 'tichsan_access=' + session, 'Content-Type': 'application/json' },
      body: JSON.stringify(movement('EXPENSE', bank.id, '600000')),
    });
  }
  const spends = await Promise.all([spend(), spend()]);
  assert.deepEqual(spends.map(response => response.status).sort(), [201, 409]);
  const posted = await spends.find(response => response.ok).json();
  await a.call(rootA + '/transactions/' + posted.id, { method: 'DELETE', status: 204 });
  const walletRows = await (await a.call(rootA + '/wallets')).json();
  for (const item of walletRows) {
    const total = await db.transactionEntry.aggregate({ where: { workspaceId: spaceA.id, walletId: item.id }, _sum: { amountMinor: true } });
    assert.equal(String(total._sum.amountMinor ?? 0n), item.balanceMinor);
  }
  const postings = await db.transactionEntry.groupBy({
    by: ['transactionId', 'reversing'], where: { workspaceId: spaceA.id }, _sum: { amountMinor: true },
  });
  assert.ok(postings.every(group => group._sum.amountMinor === 0n));
  const exported = await (await a.call('/account/export')).json();
  assert.equal(exported.finance.wallets.find(row => row.id === bank.id).balanceMinor, '890000');
  assert.equal(exported.finance.assets.length, 4);
  assert.ok(!JSON.stringify(exported).includes('Ngân hàng B'));
  await a.call('/account/delete', { method: 'POST', body: { password }, status: 204 });
  assert.equal(await db.ledgerTransaction.count({ where: { workspaceId: spaceA.id } }), 0);
  assert.equal(await db.assetValuation.count({ where: { workspaceId: spaceA.id } }), 0);
  assert.equal(await db.wallet.count({ where: { workspaceId: spaceB.id } }), 2);
});

test('Phase 3 cost methods, cash ledger, planning, calculators and tenant isolation', async () => {
  await db.rateLimit.deleteMany({ where: { key: require('../dist/crypto').digest('ip:127.0.0.1') } });
  const a = browser(), b = browser();
  const emailA = await register(a), emailB = await register(b);
  await login(a, emailA); await login(b, emailB);
  const [spaceA] = await (await a.call('/workspaces')).json();
  const [spaceB] = await (await b.call('/workspaces')).json();
  const rootA = '/workspaces/' + spaceA.id, rootB = '/workspaces/' + spaceB.id;
  const day = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
  const future = (Number(day.slice(0, 4)) + 2) + day.slice(4).replace('-02-29', '-02-28');

  async function create(client, path, body, status = 201) {
    return (await client.call(path, { method: 'POST', body, status })).json();
  }

  const walletInput = { name: 'Tiền đầu tư', kind: 'INVESTMENT', currency: 'VND', openingMinor: '10000' };
  const walletA = await create(a, rootA + '/wallets', walletInput);
  const walletB = await create(b, rootB + '/wallets', walletInput);
  await create(b, rootB + '/portfolios', { name: 'Không có quyền', walletId: walletA.id, costMethod: 'FIFO' }, 404);
  const portfolioA = await create(a, rootA + '/portfolios', { name: 'Bình quân', walletId: walletA.id, costMethod: 'AVERAGE' });
  const portfolioB = await create(b, rootB + '/portfolios', { name: 'FIFO', walletId: walletB.id, costMethod: 'FIFO' });
  const bookA = rootA + '/portfolios/' + portfolioA.id;
  const bookB = rootB + '/portfolios/' + portfolioB.id;
  await b.call(rootA + '/portfolios', { status: 404 });
  await b.call(rootB + '/portfolios/' + portfolioA.id, { status: 404 });
  await create(a, rootA + '/assets', { name: 'Trùng', kind: 'ETF', currency: 'VND', includedWalletId: walletA.id }, 409);

  const holdingInput = { name: 'Quỹ kiểm thử', ticker: 'INDEX', kind: 'ETF', targetBps: 5000 };
  const posA = await create(a, bookA + '/holdings', holdingInput);
  const posB = await create(b, bookB + '/holdings', holdingInput);
  const buy = (holdingId, grossMinor, feesMinor) =>
    ({ holdingId, kind: 'BUY', quantity: '10', grossMinor, feesMinor, taxMinor: '0', occurredOn: day, requestId: randomUUID() });
  await create(b, bookB + '/trades', buy(posA.id, '1000', '10'), 404);
  for (const [client, path, holding] of [[a, bookA, posA], [b, bookB, posB]]) {
    const first = buy(holding.id, '1000', '10');
    const trade = await create(client, path + '/trades', first);
    assert.equal((await create(client, path + '/trades', first)).id, trade.id);
    await create(client, path + '/trades', buy(holding.id, '2000', '0'));
    const pending = await (await client.call(path)).json();
    assert.equal(pending.unrealizedMinor, null);
    assert.equal(pending.missingValuations, 1);
  }
  const sell = (holdingId, grossMinor, taxMinor) => ({
    holdingId, kind: 'SELL', quantity: '12', grossMinor, feesMinor: '20', taxMinor, occurredOn: day, requestId: randomUUID(),
  });
  const averageSale = await create(a, bookA + '/trades', sell(posA.id, '2400', '0'));
  const fifoSale = await create(b, bookB + '/trades', sell(posB.id, '1200', '10'));
  assert.equal(averageSale.basisMinor, '1806'); assert.equal(averageSale.profitMinor, '574');
  assert.equal(fifoSale.basisMinor, '1410'); assert.equal(fifoSale.profitMinor, '-240');
  await create(a, bookA + '/trades', sell(posA.id, '2400', '0'), 409);
  await a.call(rootA + '/transactions/' + averageSale.ledgerId, { method: 'DELETE', status: 409 });
  await create(a, bookA + '/trades', { holdingId: posA.id, kind: 'DIVIDEND', quantity: '0', grossMinor: '12', feesMinor: '0', taxMinor: '2', occurredOn: day, requestId: randomUUID() });
  await create(a, bookA + '/holdings/' + posA.id + '/prices', { priceMinor: '250', valuedOn: day });
  await create(b, bookB + '/holdings/' + posB.id + '/prices', { priceMinor: '150', valuedOn: day });
  await create(b, bookB + '/holdings/' + posA.id + '/prices', { priceMinor: '150', valuedOn: day }, 404);
  await b.call(bookB + '/holdings/' + posA.id + '/prices', { status: 404 });
  const avg = await (await a.call(bookA)).json(), fifo = await (await b.call(bookB)).json();
  assert.equal(avg.wallet.balanceMinor, '9380'); assert.equal(avg.holdings[0].quantity, '8');
  assert.equal(avg.holdings[0].basisMinor, '1204'); assert.equal(avg.unrealizedMinor, '796');
  assert.equal(avg.distributionMinor, '10'); assert.equal(avg.totalMinor, '11380');
  assert.equal(fifo.wallet.balanceMinor, '8160'); assert.equal(fifo.holdings[0].basisMinor, '1600');
  assert.equal(fifo.unrealizedMinor, '-400');
  assert.equal((await (await a.call(bookA + '/trades')).json()).items.length, 4);
  await a.call(bookA + '/holdings/' + posA.id, { method: 'PATCH', body: { targetBps: 6000 } });
  assert.equal((await (await a.call(bookA)).json()).holdings[0].rebalanceMinor, '4828');

  const dash = (await (await a.call(rootA + '/dashboard?period=day')).json()).groups[0];
  assert.equal(dash.assetsMinor, '11380'); assert.equal(dash.expensesMinor, '0');
  assert.equal(dash.incomeMinor, '10');

  const plan = await create(a, rootA + '/savings-plans', {
    name: 'Hai năm', kind: 'ETF', currency: 'VND', initialMinor: '1000', periodicMinor: '100', targetMinor: '2000',
    frequency: 'YEARLY', startsOn: day, endsOn: future, annualBps: 1000, lowBps: 0, highBps: 2000, inflationBps: 0,
  });
  const planRoute = rootA + '/savings-plans/' + plan.id;
  const deposit = { amountMinor: '300', occurredOn: day, requestId: randomUUID() };
  const contribution = await create(a, planRoute + '/contributions', deposit);
  assert.equal((await create(a, planRoute + '/contributions', deposit)).id, contribution.id);
  await create(b, rootB + '/savings-plans/' + plan.id + '/contributions', deposit, 404);
  const saved = (await (await a.call(rootA + '/savings-plans')).json())[0];
  assert.equal(saved.currentMinor, '1300'); assert.equal(saved.progressBps, 6500);
  const projection = await (await a.call(planRoute + '/projection')).json();
  assert.equal(projection.lowMinor, '1200'); assert.equal(projection.baseMinor, '1420'); assert.equal(projection.highMinor, '1660');
  await b.call(rootB + '/savings-plans/' + plan.id + '/projection', { status: 404 });

  const goal = await create(a, rootA + '/goals', { name: 'Quỹ an toàn', currency: 'VND', kind: 'EMERGENCY', targetMinor: '1000', initialMinor: '100', monthlyMinor: '100', dueOn: future });
  const goalRoute = rootA + '/goals/' + goal.id + '/contributions';
  const goalInput = { amountMinor: '400', occurredOn: day, requestId: randomUUID() };
  await create(a, goalRoute, goalInput);
  await b.call(rootB + '/goals/' + goal.id + '/contributions', { status: 404 });
  await create(b, rootB + '/goals/' + goal.id + '/contributions', goalInput, 404);
  const result = (await (await a.call(rootA + '/goals')).json())[0];
  assert.equal(result.remainingMinor, '500');
  assert.deepEqual(result.milestones.filter(m => m.reached).map(m => m.percent), [25, 50]);
  const after = (await (await a.call(rootA + '/dashboard?period=day')).json()).groups[0];
  assert.equal(after.assetsMinor, dash.assetsMinor);
  const calc = await create(a, '/calculations', {
    kind: 'COMPOUND', currency: 'VND', amountMinor: '1000000', months: 24, annualBps: 1000,
  }, 200);
  assert.equal(calc.futureMinor, '1210000');
  assert.equal(calc.growthMinor, '210000');

  const unpriced = await create(a, bookA + '/holdings', { ...holdingInput, ticker: 'AAA', targetBps: null });
  await create(a, bookA + '/trades', buy(unpriced.id, '10', '0'));
  const partial = await (await a.call(bookA)).json();
  assert.equal(partial.holdings[0].ticker, 'AAA');
  assert.equal(partial.missingValuations, 1);
  assert.equal(partial.unrealizedMinor, null);
  assert.equal(partial.xirrBps, null);
  assert.equal(partial.marketMinor, '2000');

  const bundle = await (await a.call('/account/export')).json();
  assert.equal(bundle.finance.portfolios[0].holdings.find(holding => holding.ticker === 'INDEX').trades.length, 4);
  assert.equal(bundle.finance.savingsPlans[0].contributions.length, 1);
  assert.equal(bundle.finance.goals[0].contributions.length, 1);
  await a.call('/account/delete', { method: 'POST', body: { password }, status: 204 });
  assert.equal(await db.portfolioTrade.count({ where: { workspaceId: spaceA.id } }), 0);
  assert.equal(await db.portfolioTrade.count({ where: { workspaceId: spaceB.id } }), 3);
});

test('Phase 4 Free limits, verified PayOS settlement, webhook replay, expiry, restore and administration', async () => {
  const resetThrottle = () => db.rateLimit.deleteMany({ where: { key: require('../dist/crypto').digest('ip:127.0.0.1') } });
  await resetThrottle();
  const a = browser(), b = browser(), operator = browser();
  const emailA = await register(a), emailB = await register(b);
  await login(a, emailA); await login(b, emailB);
  const [spaceA] = await (await a.call('/workspaces')).json();
  const root = '/workspaces/' + spaceA.id;
  const day = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
  const tomorrow = new Date(Date.now() + (7 + 24) * 3_600_000).toISOString().slice(0, 10);

  async function post(client, path, body, status = 200, origin) {
    return (await client.call(path, { method: 'POST', status, body, origin })).json();
  }
  const order = async (planCode = 'PREMIUM_MONTHLY', requestKey = randomUUID()) => {
    const item = await post(a, '/billing/checkout', { planCode, requestKey });
    paymentIds.add(item.id);
    return item;
  };
  const callback = (payload, status = 200) => post(browser(), '/billing/webhooks/payos', payload, status, false);
  const myPlan = () => a.call('/billing/entitlements').then(res => res.json());
  const wallet = (name, kind = 'CASH') => ({ name, kind, currency: 'VND', openingMinor: '0' });
  const goal = { name: 'Mục tiêu thử giới hạn', kind: 'OTHER', currency: 'VND', initialMinor: '0', targetMinor: '10000', monthlyMinor: '100', dueOn: tomorrow };

  const catalog = await (await a.call('/billing/plans')).json();
  assert.equal(catalog.checkoutAvailable, true);
  assert.equal((await myPlan()).entitlement.planCode, 'FREE');
  const freeRights = (await myPlan()).entitlement.features;
  assert.equal(freeRights.find(row => row.feature === 'WALLETS').quota, 3);
  assert.equal(freeRights.find(row => row.feature === 'PORTFOLIOS').quota, 1);
  assert.equal(freeRights.find(row => row.feature === 'GOALS').quota, 2);
  const cash = await post(a, root + '/wallets', wallet('Tiền mặt'), 201);
  const investment1 = await post(a, root + '/wallets', wallet('Ví đầu tư 1', 'INVESTMENT'), 201);
  const investment2 = await post(a, root + '/wallets', wallet('Ví đầu tư 2', 'INVESTMENT'), 201);
  assert.equal((await post(a, root + '/wallets', wallet('Ví vượt hạn mức'), 409)).code, 'WALLET_LIMIT');
  await post(a, root + '/portfolios', { name: 'Đầu tư 1', walletId: investment1.id, costMethod: 'FIFO' }, 201);
  const secondPortfolio = { name: 'Đầu tư 2', walletId: investment2.id, costMethod: 'FIFO' };
  assert.equal((await post(a, root + '/portfolios', secondPortfolio, 409)).code, 'PORTFOLIO_LIMIT');
  await post(a, root + '/goals', goal, 201);
  await post(a, root + '/goals', goal, 201);
  assert.equal((await post(a, root + '/goals', goal, 409)).code, 'GOAL_LIMIT');
  await a.call(root + '/reports/transactions.csv', { status: 403 });
  await a.call('/admin/billing/stats', { status: 403 });

  const key = randomUUID();
  const first = await order('PREMIUM_MONTHLY', key);
  assert.equal((await order('PREMIUM_MONTHLY', key)).id, first.id);
  assert.equal((await post(a, '/billing/checkout', { planCode: 'PREMIUM_YEARLY', requestKey: key }, 409)).code, 'REQUEST_ALREADY_USED');
  assert.match(first.checkoutUrl, /^https:\/\/pay\.payos\.vn\/web\//);
  assert.equal(first.state, 'PENDING');
  await b.call('/billing/payments/' + first.id, { status: 404 });
  await b.call('/billing/payments/' + first.id + '/restore', { method: 'POST', status: 404 });
  const partial = payos.transfer(first.orderCode, 100, 'PENDING');
  await callback({ ...partial, data: { ...partial.data, amount: 200 } }, 401);
  await callback(partial);
  assert.equal((await myPlan()).entitlement.planCode, 'FREE');
  assert.equal((await (await a.call('/billing/payments/' + first.id)).json()).state, 'PENDING');
  payos.orders.get(first.orderCode).status = 'PAID';
  await callback(partial, 502);
  assert.equal((await myPlan()).entitlement.planCode, 'FREE');

  const settled = payos.transfer(first.orderCode, Number(first.amountMinor) - 100, 'PAID');
  await callback(payos.payload(first.orderCode, 'wrong-link', Number(first.amountMinor), 'cccccccccccccccccccccccccccccccc'), 502);
  assert.equal((await myPlan()).entitlement.planCode, 'FREE');
  await Promise.all([callback(settled), callback(settled), callback(settled)]);
  await callback(settled);
  assert.equal(await db.paymentEvent.count({ where: { paymentId: first.id } }), 2);
  assert.equal(await db.subscription.count({ where: { paymentId: first.id } }), 1);
  const active = (await myPlan()).entitlement;
  assert.equal(active.planCode, 'PREMIUM_MONTHLY');
  assert.equal(active.features.find(row => row.feature === 'WALLETS').quota, null);
  assert.equal((await myPlan()).terms[0].endsAt, active.validUntil);
  assert.equal((await (await b.call('/billing/entitlements')).json()).entitlement.planCode, 'FREE');
  await post(a, root + '/wallets', wallet('Ví Premium'), 201);
  await post(a, root + '/portfolios', secondPortfolio, 201);
  await post(a, root + '/goals', goal, 201);
  await post(a, root + '/transactions', {
    kind: 'INCOME', walletId: cash.id, amountMinor: '1000', note: '  =2,2', occurredOn: day, requestId: randomUUID(),
  }, 201);
  const csv = await a.call(root + '/reports/transactions.csv?from=' + day + '&to=' + day);
  assert.match(csv.headers.get('content-disposition'), /tichsan-transactions/);
  assert.match(await csv.text(), /'=2,2/);

  // Move a real confirmed order and term into the past without changing the current clock.
  const then = new Date(Date.now() - 75 * 86_400_000);
  await db.payment.update({ where: { id: first.id }, data: { createdAt: then, paidAt: then } });
  await db.subscription.update({ where: { paymentId: first.id }, data: { startsAt: then, endsAt: new Date(then.getTime() + 31 * 86_400_000) } });
  assert.equal((await myPlan()).entitlement.planCode, 'FREE');
  await a.call(root + '/reports/transactions.csv', { status: 403 });
  await post(a, '/billing/payments/' + first.id + '/restore');
  assert.equal((await myPlan()).entitlement.planCode, 'FREE');
  assert.equal((await (await a.call(root + '/wallets')).json()).length, 4);
  assert.equal((await (await a.call(root + '/portfolios')).json()).length, 2);
  assert.equal((await (await a.call(root + '/goals')).json()).length, 3);
  assert.equal((await (await a.call('/account/export')).json()).finance.wallets.length, 4);
  await post(a, root + '/wallets', wallet('Ví thứ năm'), 409);

  const abandoned = await order();
  assert.equal((await post(a, '/billing/payments/' + abandoned.id + '/cancel')).state, 'CANCELLED');
  const failed = await order();
  payos.orders.get(failed.orderCode).status = 'FAILED';
  assert.equal((await post(a, '/billing/payments/' + failed.id + '/restore')).state, 'FAILED');
  assert.equal((await myPlan()).entitlement.planCode, 'FREE');
  const restoreMe = await order('PREMIUM_YEARLY');
  payos.transfer(restoreMe.orderCode, Number(restoreMe.amountMinor), 'PAID');
  assert.equal((await myPlan()).entitlement.planCode, 'FREE');
  const restored = await post(a, '/billing/payments/' + restoreMe.id + '/restore');
  assert.equal(restored.state, 'PAID');
  const entitlement = (await myPlan()).entitlement;
  assert.equal(entitlement.planCode, 'PREMIUM_YEARLY');
  await post(a, '/billing/payments/' + restoreMe.id + '/restore');
  assert.equal((await myPlan()).entitlement.validUntil, entitlement.validUntil);
  assert.equal(await db.subscription.count({ where: { paymentId: restoreMe.id } }), 1);

  await resetThrottle();
  const opEmail = await register(operator);
  await db.user.update({ where: { email: opEmail }, data: { roleKey: 'SUPER_ADMIN' } });
  await login(operator, opEmail);
  await operator.call('/admin/billing/stats', { status: 403 });
  const { secret } = await post(operator, '/account/2fa/setup', { password });
  await post(operator, '/account/2fa/enable', { code: new TOTP({ secret }).generate() });
  const revenue = await (await operator.call('/admin/billing/stats')).json();
  assert.ok(BigInt(revenue.grossMinor) >= BigInt(restoreMe.amountMinor));
  assert.ok(revenue.premium >= 1);
  await operator.call(root + '/wallets', { status: 404 });
  const before = catalog.plans.find(plan => plan.code === 'PREMIUM_MONTHLY');
  const path = '/admin/billing/plans/PREMIUM_MONTHLY';
  const edited = await (await operator.call(path, { method: 'PATCH', body: { amountMinor: '51000', listed: true } })).json();
  assert.equal(edited.amountMinor, '51000');
  try {
    const fresh = await order();
    assert.equal(fresh.amountMinor, '51000');
    assert.equal((await (await a.call('/billing/payments/' + first.id)).json()).amountMinor, first.amountMinor);
  } finally {
    await operator.call(path, { method: 'PATCH', body: { amountMinor: before.amountMinor, listed: true } });
  }
  const refund = await post(operator, '/admin/billing/payments/' + restoreMe.id + '/record-refund', { reference: 'fixture-bank-refund-' + randomUUID() });
  assert.equal(refund.state, 'REFUNDED');
  assert.equal((await myPlan()).entitlement.planCode, 'FREE');
  const history = await (await operator.call('/admin/billing/activity')).json();
  assert.ok(history.some(item => item.action === 'billing.refund.recorded'));
  assert.equal((await (await a.call('/account/export')).json()).billing.payments.length, paymentIds.size);
  await a.call('/account/delete', { method: 'POST', body: { password }, status: 204 });
  assert.equal((await db.payment.findUnique({ where: { id: restoreMe.id } })).userId, null);
  assert.equal(await db.subscription.count({ where: { paymentId: restoreMe.id } }), 0);
});

test('Phase 5 real web and mobile ledger sync, lost response, conflicts and isolated sessions', async () => {
  const { mobileApi, mobileLogin } = require('../../../packages/api-client/src/mobile.ts');
  const { queued, rebase, synchronize } = require('../../mobile/src/sync.ts');
  await db.rateLimit.deleteMany({ where: { key: require('../dist/crypto').digest('ip:127.0.0.1') } });
  const webA = browser(), webB = browser();
  const emailA = await register(webA), emailB = await register(webB);
  await login(webA, emailA);
  await login(webB, emailB);

  function client(credentials) {
    let tokens = { credentials };
    return mobileApi(base, {
      read: () => tokens,
      prepareRotation: async rotationId => { tokens = { ...tokens, rotationId }; },
      replace: async next => { tokens = { credentials: next }; },
    }, randomUUID);
  }
  async function native(path, { method = 'GET', authorization, body, status = 200, headers = {} } = {}) {
    const response = await fetch(base + '/api/v1' + path, {
      method, headers: {
        ...(authorization ? { Authorization: 'Bearer ' + authorization } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers,
      }, body: body && JSON.stringify(body),
    });
    assert.equal(response.status, status, path + ' ' + await response.clone().text());
    assert.deepEqual(response.headers.getSetCookie(), []);
    return status === 204 ? undefined : response.json();
  }
  const credentialsA = await mobileLogin(base, { email: emailA, password });
  const credentialsB = await mobileLogin(base, { email: emailB, password });
  const mobileA = client(credentialsA), mobileB = client(credentialsB);
  const [spaceA] = await mobileA.workspaces(), [spaceB] = await mobileB.workspaces();
  assert.equal((await mobileA.account()).email, emailA);
  assert.equal((await (await webA.call('/workspaces')).json())[0].id, spaceA.id);
  const root = '/workspaces/' + spaceA.id;
  const syncPath = root + '/sync';
  const createWallet = async (name, openingMinor) => (await webA.call(root + '/wallets', {
    method: 'POST', status: 201, body: { name, kind: 'BANK', openingMinor, currency: 'VND' },
  })).json();
  const bank = await createWallet('Ví web', '1000');
  const savings = await createWallet('Tiết kiệm web', '100');
  let data = { queue: [] };
  const store = { offline: () => data, updateOffline: async change => { data = change(data); } };
  await synchronize(store, mobileA, spaceA.id);
  assert.equal(data.snapshot.wallets.find(row => row.id === bank.id).balanceMinor, '1000');

  const day = data.snapshot.day;
  function movement(amountMinor, extra = {}) {
    return { kind: 'EXPENSE', walletId: bank.id, amountMinor, occurredOn: day, requestId: randomUUID(), ...extra };
  }
  const webWrite = await (await webA.call(root + '/transactions', {
    method: 'POST', status: 201, body: movement('50', { kind: 'INCOME', note: 'Từ web' }),
  })).json();
  await synchronize(store, mobileA, spaceA.id);
  assert.equal(data.snapshot.history.items.find(row => row.id === webWrite.id).note, 'Từ web');

  const transfer = movement('200', { kind: 'TRANSFER', destinationWalletId: savings.id });
  const create = { action: 'CREATE', requestId: transfer.requestId, movement: transfer };
  data.queue.push(queued(create));
  let clock = Date.now();
  let first;
  await assert.rejects(synchronize(store, { ...mobileA, write: async (...arguments_) => {
    first = await mobileA.write(...arguments_);
    throw new Error('response lost after commit');
  } }, spaceA.id, () => clock), /response lost/);
  assert.equal(data.queue[0].attempts, 1);
  assert.equal(data.queue[0].operation.requestId, transfer.requestId);
  clock += 2001;
  data = JSON.parse(JSON.stringify(data));
  await synchronize(store, mobileA, spaceA.id, () => clock);
  assert.equal(data.queue.length, 0);
  assert.deepEqual(await mobileA.write(spaceA.id, create), first);
  let webRows = await (await webA.call(root + '/transactions?kind=TRANSFER')).json();
  assert.deepEqual(webRows.items.map(row => row.id), [first.transactionId]);
  let balances = await (await webA.call(root + '/wallets')).json();
  assert.equal(balances.find(row => row.id === bank.id).balanceMinor, '850');
  assert.equal(balances.find(row => row.id === savings.id).balanceMinor, '300');
  await assert.rejects(mobileA.write(spaceA.id, { ...create, movement: { ...transfer, amountMinor: '3' } }),
    { status: 409, code: 'REQUEST_ALREADY_USED' });

  const draft = movement('300', { kind: 'TRANSFER', destinationWalletId: savings.id, note: 'Bản mobile' });
  data.queue.push(queued({ action: 'UPDATE', requestId: draft.requestId, transactionId: first.transactionId, movement: draft }));
  const edited = await (await webA.call(root + '/transactions/' + first.transactionId, {
    method: 'PATCH', body: movement('250', { kind: 'TRANSFER', destinationWalletId: savings.id, note: 'Bản web' }),
  })).json();
  await synchronize(store, mobileA, spaceA.id);
  assert.equal(data.queue[0].issue.type, 'CONFLICT');
  assert.equal(data.queue[0].issue.current.id, edited.id);
  assert.equal(data.queue[0].issue.current.note, 'Bản web');
  assert.equal(data.snapshot.wallets.find(row => row.id === bank.id).balanceMinor, '800');
  data.queue = [rebase(data.queue[0], randomUUID())];
  await synchronize(store, mobileA, spaceA.id);
  assert.equal(data.queue.length, 0);
  webRows = await (await webA.call(root + '/transactions?kind=TRANSFER')).json();
  assert.equal(webRows.items.length, 1);
  assert.equal(webRows.items[0].note, 'Bản mobile');
  const final = webRows.items[0];
  assert.equal((await (await webA.call(root + '/wallets')).json()).find(row => row.id === bank.id).balanceMinor, '750');
  await webA.call(root + '/transactions/' + final.id, { method: 'DELETE', status: 204 });
  const deletion = { action: 'DELETE', requestId: randomUUID(), transactionId: final.id };
  assert.deepEqual(await mobileA.write(spaceA.id, deletion), { status: 'CONFLICT', current: null });
  await synchronize(store, mobileA, spaceA.id);
  assert.ok(!data.snapshot.history.items.some(row => row.id === final.id));
  assert.equal(data.snapshot.wallets.find(row => row.id === bank.id).balanceMinor, '1050');

  const deleteFromMobile = { action: 'DELETE', requestId: randomUUID(), transactionId: webWrite.id };
  const receipts = await Promise.all([mobileA.write(spaceA.id, deleteFromMobile), mobileA.write(spaceA.id, deleteFromMobile)]);
  assert.deepEqual(receipts, Array(2).fill({ status: 'APPLIED', transactionId: webWrite.id }));
  assert.equal((await (await webA.call(root + '/wallets')).json()).find(row => row.id === bank.id).balanceMinor, '1000');

  await assert.rejects(mobileB.pull(spaceA.id), { status: 404 });
  await assert.rejects(mobileB.write(spaceA.id, create), { status: 404 });
  const foreignWallet = movement('10');
  await assert.rejects(mobileB.write(spaceB.id, { action: 'CREATE', requestId: foreignWallet.requestId, movement: foreignWallet }), { status: 404 });
  assert.deepEqual((await mobileB.pull(spaceB.id)).wallets, []);
  await webA.call(syncPath, { status: 403 });
  await native('/account', { authorization: credentialsA.access, headers: { Origin: process.env.APP_ORIGIN }, status: 401 });
  await native('/account', { headers: { Cookie: 'tichsan_access=' + credentialsA.access }, status: 401 });
  await native('/account', { authorization: webA.get('tichsan_access'), status: 401 });
  await native('/auth/mobile/login', { method: 'POST', body: { email: emailA, password }, headers: { Origin: process.env.APP_ORIGIN }, status: 403 });

  const rotation = { token: credentialsA.refresh, requestId: randomUUID() };
  const rotate = (body, status = 200) => native('/auth/mobile/refresh', { method: 'POST', body, status });
  const [rotated, replay] = await Promise.all([rotate(rotation), rotate(rotation)]);
  assert.deepEqual(rotated, replay);
  assert.notEqual(rotated.access, credentialsA.access);
  assert.equal((await native('/account', { authorization: rotated.access })).email, emailA);
  const newer = await rotate({ token: rotated.refresh, requestId: randomUUID() });
  await rotate(rotation, 401);
  assert.equal((await native('/account', { authorization: newer.access })).email, emailA);
  await rotate({ ...rotation, requestId: randomUUID() }, 401);
  await native('/account', { authorization: newer.access, status: 401 });
  assert.equal((await (await webA.call('/account')).json()).email, emailA);
  assert.equal((await mobileB.account()).email, emailB);
});

test('Phase 5 push opt-in, per-account fan-out, duplicate suppression and Expo receipt', async t => {
  await db.rateLimit.deleteMany({ where: { key: require('../dist/crypto').digest('ip:127.0.0.1') } });
  const a = browser(), b = browser();
  const emailA = await register(a), emailB = await register(b);
  await login(a, emailA);
  const [space] = await (await a.call('/workspaces')).json();
  const root = '/workspaces/' + space.id;
  const wallet = await (await a.call(root + '/wallets', {
    method: 'POST', status: 201, body: { name: 'Ví thông báo', kind: 'CASH', openingMinor: '0', currency: 'VND' },
  })).json();
  const { mobileApi, mobileLogin } = require('../../../packages/api-client/src/mobile.ts');
  async function loginDevice(email) {
    let credentials = await mobileLogin(base, { email, password });
    return mobileApi(base, {
      read: () => ({ credentials }), prepareRotation: async () => {},
      replace: async next => { credentials = next; },
    }, randomUUID);
  }
  const originDevice = await loginDevice(emailA);
  const destinationDevice = await loginDevice(emailA);
  const otherAccount = await loginDevice(emailB);
  const originToken = 'ExpoPushToken[' + randomUUID() + ']';
  const destinationToken = 'ExpoPushToken[' + randomUUID() + ']';
  const otherToken = 'ExpoPushToken[' + randomUUID() + ']';
  assert.deepEqual(await destinationDevice.pushStatus(), { available: true, registered: false });
  await originDevice.pushRegister(originToken);
  await destinationDevice.pushRegister(destinationToken);
  await destinationDevice.pushRegister(destinationToken);
  await otherAccount.pushRegister(otherToken);

  const providerRequests = [];
  const realFetch = global.fetch;
  const ticket = randomUUID();
  t.mock.method(global, 'fetch', async (url, options) => {
    if (!String(url).startsWith('https://exp.host/--/api/v2/push/')) return realFetch(url, options);
    const path = url.split('/').at(-1);
    providerRequests.push({ path, body: JSON.parse(options.body) });
    return Response.json({ data: path === 'send' ? { status: 'ok', id: ticket } : { [ticket]: { status: 'ok' } } });
  });

  const snapshot = await originDevice.pull(space.id);
  const requestId = randomUUID();
  const operation = { action: 'CREATE', requestId, movement: {
    requestId, kind: 'INCOME', amountMinor: '123456', walletId: wallet.id, occurredOn: snapshot.day, note: 'Riêng tư',
  } };
  const [applied, replay] = await Promise.all([originDevice.write(space.id, operation), originDevice.write(space.id, operation)]);
  assert.deepEqual(applied, replay);
  const eventKey = applied.transactionId + ':CREATE';
  const jobs = await db.pushDelivery.findMany({ where: { eventKey }, include: { device: true } });
  assert.deepEqual(jobs.map(job => job.device.token), [destinationToken]);
  const push = app.get(MobilePush);
  await push.dispatch();
  assert.equal(providerRequests[0].path, 'send');
  assert.equal(providerRequests[0].body.to, destinationToken);
  assert.deepEqual(providerRequests[0].body.data, { kind: 'sync' });
  assert.doesNotMatch(JSON.stringify(providerRequests[0].body), /123456|Riêng tư|Ví thông báo/);
  await db.pushDelivery.update({ where: { id: jobs[0].id }, data: { availableAt: new Date(0) } });
  await push.dispatch();
  assert.deepEqual(providerRequests.map(request => request.path), ['send', 'getReceipts']);
  assert.ok((await db.pushDelivery.findUnique({ where: { id: jobs[0].id } })).finishedAt);
  await destinationDevice.pushRemove();
  assert.deepEqual(await destinationDevice.pushStatus(), { available: true, registered: false });
});

test('Phase 6 FIRE precision, family roles, private isolation, expiry and AI quotas', async t => {
  await db.rateLimit.deleteMany({ where: { key: require('../dist/crypto').digest('ip:127.0.0.1') } });
  const owner = browser(), member = browser(), outsider = browser();
  const ownerEmail = await register(owner), memberEmail = await register(member);
  const outsiderEmail = await register(outsider);
  await login(owner, ownerEmail); await login(member, memberEmail); await login(outsider, outsiderEmail);
  const [personal] = await (await owner.call('/workspaces')).json();
  const root = '/workspaces/' + personal.id;
  const user = await (await owner.call('/account')).json();
  const post = async (client, url, body, status = 200) => (await client.call(url, { method: 'POST', body, status })).json();
  const fire = { currency: 'VND', age: 30, retirementAge: 40, assetsMinor: '0',
    monthlyIncomeMinor: '200', monthlyExpensesMinor: '100', annualBps: 0, inflationBps: 0, withdrawalBps: 400 };
  await post(owner, root + '/fire', fire, 403);
  await post(owner, '/families', { name: 'Gia đình' }, 403);
  const order = await post(owner, '/billing/checkout', { planCode: 'PREMIUM_FAMILY', requestKey: randomUUID() });
  paymentIds.add(order.id);
  await post(browser(), '/billing/webhooks/payos', payos.transfer(order.orderCode, Number(order.amountMinor), 'PAID'), 200);
  const result = await post(owner, root + '/fire', fire);
  assert.equal(result.targetMinor, '30000');
  assert.equal(result.projectedMinor, '12000');
  assert.equal(result.coastMinor, '30000');
  assert.equal(result.rows.length, 11);
  assert.equal(result.reachedAge, null);
  assert.equal((await post(owner, root + '/fire', { ...fire, assetsMinor: '30000', retirementAge: 30 })).reachedAge, 30);
  await post(owner, root + '/fire', { ...fire, retirementAge: 29 }, 400);

  const family = await post(owner, '/families', { name: 'Gia đình test' }, 201);
  const familyRoot = '/workspaces/' + family.id;
  const invitation = await post(owner, '/families/' + family.id + '/invitations', { email: memberEmail, role: 'VIEWER' }, 201);
  await post(outsider, '/families/accept', { token: invitation.token }, 404);
  const [accepted, replay] = await Promise.all([
    post(member, '/families/accept', { token: invitation.token }),
    post(member, '/families/accept', { token: invitation.token }),
  ]);
  assert.deepEqual(accepted, replay);
  const memberId = (await (await member.call('/account')).json()).id;
  const walletInput = { name: 'Ví chung', kind: 'CASH', currency: 'VND', openingMinor: '100000' };
  const wallet = await post(owner, familyRoot + '/wallets', walletInput, 201);
  assert.equal((await (await member.call(familyRoot + '/wallets')).json())[0].id, wallet.id);
  await post(member, familyRoot + '/wallets', walletInput, 403);
  await member.call(root + '/wallets', { status: 404 });
  await outsider.call(familyRoot + '/wallets', { status: 404 });
  await owner.call('/families/' + family.id + '/members/' + memberId, { method: 'PATCH', status: 204, body: { role: 'MEMBER' } });
  const day = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  const move = { kind: 'EXPENSE', walletId: wallet.id, amountMinor: '25000', category: '=private', occurredOn: day, requestId: randomUUID() };
  const [first, duplicate] = await Promise.all([
    post(member, familyRoot + '/transactions', move, 201), post(member, familyRoot + '/transactions', move, 201),
  ]);
  assert.equal(first.id, duplicate.id);
  assert.equal((await (await owner.call(familyRoot + '/wallets')).json())[0].balanceMinor, '75000');
  const reportPath = familyRoot + '/reports/advanced?from=' + day + '&to=' + day;
  const report = await (await member.call(reportPath)).json();
  assert.equal(report.groups[0].expensesMinor, '25000');
  assert.equal(report.groups[0].netWorthMinor, '75000');
  const csv = await (await member.call(familyRoot + '/reports/advanced.csv?from=' + day + '&to=' + day)).text();
  assert.match(csv, /'=private/);
  await outsider.call(reportPath, { status: 404 });

  const limitKey = { planCode_feature: { planCode: 'PREMIUM_FAMILY', feature: 'FAMILY_MEMBERS' } };
  const aiKey = { planCode_feature: { planCode: 'PREMIUM_FAMILY', feature: 'AI_MONTHLY' } };
  const oldSeat = await db.planEntitlement.findUniqueOrThrow({ where: limitKey });
  const oldAi = await db.planEntitlement.findUniqueOrThrow({ where: aiKey });
  const oldKey = process.env.AI_API_KEY, oldModel = process.env.AI_MODEL;
  t.after(async () => {
    await db.planEntitlement.update({ where: limitKey, data: { quota: oldSeat.quota } });
    await db.planEntitlement.update({ where: aiKey, data: { quota: oldAi.quota } });
    if (oldKey === undefined) delete process.env.AI_API_KEY; else process.env.AI_API_KEY = oldKey;
    if (oldModel === undefined) delete process.env.AI_MODEL; else process.env.AI_MODEL = oldModel;
  });
  await db.planEntitlement.update({ where: limitKey, data: { quota: 2 } });
  await post(owner, '/families/' + family.id + '/invitations', { email: outsiderEmail, role: 'MEMBER' }, 409);
  await owner.call('/families/' + family.id + '/members/' + memberId, { method: 'DELETE', status: 204 });
  await member.call(familyRoot + '/wallets', { status: 404 });
  await post(member, '/families/accept', { token: invitation.token }, 404);
  const expired = await post(owner, '/families/' + family.id + '/invitations', { email: memberEmail, role: 'VIEWER' }, 201);
  await db.familyInvitation.update({ where: { id: expired.id }, data: { expiresAt: new Date(0) } });
  await post(member, '/families/accept', { token: expired.token }, 409);
  await owner.call('/families/' + family.id + '/invitations/' + expired.id, { method: 'DELETE', status: 204 });

  const aiBody = { requestId: randomUUID(), question: 'Giải thích dòng tiền', consent: true };
  await post(owner, root + '/assistant', aiBody, 503);
  process.env.AI_API_KEY = 'test-fixture-only'; process.env.AI_MODEL = 'test-fixture';
  await db.planEntitlement.update({ where: aiKey, data: { quota: 1 } });
  const providerCalls = [];
  const realFetch = global.fetch;
  t.mock.method(global, 'fetch', async (url, options) => {
    if (String(url) !== 'https://api.openai.com/v1/chat/completions') return realFetch(url, options);
    providerCalls.push(JSON.parse(options.body));
    await delay(50);
    return Response.json({ choices: [{ message: { content: 'Dữ liệu đã được tổng hợp theo tiền tệ.' } }], usage: { prompt_tokens: 80, completion_tokens: 12 } });
  });
  await post(owner, root + '/assistant', { ...aiBody, consent: false }, 403);
  await post(member, root + '/assistant', aiBody, 404);
  const competing = await Promise.allSettled([
    post(owner, root + '/assistant', aiBody),
    post(owner, root + '/assistant', { ...aiBody, requestId: randomUUID() }),
  ]);
  const successful = competing.filter(result => result.status === 'fulfilled');
  const denied = competing.filter(result => result.status === 'rejected');
  assert.equal(successful.length, 1);
  assert.equal(denied.length, 1);
  assert.equal(denied[0].reason.actual, 403);
  const aiA = successful[0].value;
  assert.equal(aiA.outputTokens, 12);
  assert.equal((await post(owner, root + '/assistant', { ...aiBody, requestId: aiA.requestId })).answer, aiA.answer);
  assert.equal(providerCalls.length, 1);
  assert.equal(providerCalls[0].store, false);
  assert.doesNotMatch(JSON.stringify(providerCalls), new RegExp(ownerEmail + '|' + memberEmail + '|private|Ví chung'));
  assert.equal((await (await owner.call('/assistant/status')).json()).used, 1);
  assert.equal((await (await outsider.call('/assistant/history')).json()).length, 0);
  assert.equal(await db.aiRequest.count({ where: { userId: user.id } }), 1);
  await db.subscription.updateMany({ where: { userId: user.id }, data: { endsAt: new Date(Date.now() - 1000), startsAt: new Date(Date.now() - 10000) } });
  await post(owner, root + '/fire', fire, 403);
  await post(owner, familyRoot + '/wallets', walletInput, 403);
  assert.equal((await (await owner.call(familyRoot + '/wallets')).json())[0].balanceMinor, '75000');
});
