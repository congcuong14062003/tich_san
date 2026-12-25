const assert = require('node:assert/strict');
const { test, before, after } = require('node:test');
const { randomBytes, randomUUID } = require('node:crypto');
assert.ok(process.env.TICHSAN_TEST_DATABASE_URL, 'Use a separate test database');
process.env.DATABASE_URL = process.env.TICHSAN_TEST_DATABASE_URL;
process.env.NODE_ENV = 'test';
process.env.APP_ORIGIN = 'http://localhost:3000';
process.env.AUTH_ENCRYPTION_KEY = randomBytes(32).toString('hex');
const { createApp } = require('../dist/app');
const { Database } = require('../dist/database');
const { hashPassword, digest } = require('../dist/crypto');
let app, db, base, passwordHash;
const password = 'Lending isolated account password 2026', users = [];
const today = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
before(async () => {
  app = await createApp(); await app.listen(0, '127.0.0.1'); base = await app.getUrl() + '/api/v1';
  db = app.get(Database); passwordHash = await hashPassword(password);
});
after(async () => {
  try { await db.user.deleteMany({ where: { id: { in: users } } }); }
  finally { app.getHttpServer().closeAllConnections(); await app.close(); }
});
async function call(user, path, body, expected = 200, method = body ? 'POST' : 'GET') {
  const response = await fetch(base + path, { method, headers: { Origin: process.env.APP_ORIGIN,
    ...(user ? { Cookie: user.cookie } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  assert.equal(response.status, expected, path + ' ' + await response.clone().text());
  return response.status === 204 ? null : response.json();
}
const root = user => '/workspaces/' + user.workspace;
const personal = user => root(user) + '/personal';
async function account() {
  const row = await db.user.create({ data: { email: randomUUID() + '@example.test', passwordHash, verifiedAt: new Date(),
    profile: { create: { name: 'Lending fixture' } }, settings: { create: {} }, personalWorkspace: { create: { name: 'Loan test', kind: 'PERSONAL' } } }, include: { personalWorkspace: true } });
  users.push(row.id);
  await db.workspaceMember.create({ data: { userId: row.id, workspaceId: row.personalWorkspace.id, role: 'OWNER' } });
  const response = await fetch(base + '/auth/login', { method: 'POST', headers: { Origin: process.env.APP_ORIGIN, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: row.email, password }) });
  assert.equal(response.status, 204);
  return { id: row.id, workspace: row.personalWorkspace.id, cookie: response.headers.getSetCookie().map(value => value.split(';')[0]).join('; ') };
}
async function reset() { await db.rateLimit.deleteMany({ where: { key: digest('ip:127.0.0.1') } }); }
const wallet = (user, name = 'Cash', openingMinor = '10000000', kind = 'CASH', currency = 'VND') => call(user, root(user) + '/wallets', { name, kind, currency, openingMinor }, 201);
const lend = (user, walletId, amountMinor, rest = {}) => call(user, personal(user) + '/loans', { name: 'Borrower', walletId, amountMinor, occurredOn: today, requestId: randomUUID(), ...rest });
const collect = (user, assetId, input, status = 200) => call(user, personal(user) + '/receivables/' + assetId + '/collect', { occurredOn: today, requestId: randomUUID(), ...input }, status);
const summary = async user => (await call(user, root(user) + '/dashboard')).groups.find(row => row.currency === 'VND');
const balance = async id => (await db.wallet.findUniqueOrThrow({ where: { id } })).balanceMinor;
async function balanced(user) {
  const rows = await db.transactionEntry.groupBy({ by: ['transactionId'], where: { workspaceId: user.workspace }, _sum: { amountMinor: true } });
  assert.ok(rows.length > 0); assert.ok(rows.every(row => row._sum.amountMinor === 0n));
  for (const row of await db.wallet.findMany({ where: { workspaceId: user.workspace } })) {
    const entries = await db.transactionEntry.aggregate({ where: { workspaceId: user.workspace, walletId: row.id }, _sum: { amountMinor: true } });
    assert.equal(row.balanceMinor, entries._sum.amountMinor ?? 0n);
  }
}

test('lending, partial principal, interest-only and final collection conserve assets and count only interest as income', async () => {
  await reset(); const user = await account(), cash = await wallet(user), bank = await wallet(user, 'Bank', '0');
  const input = { name: 'An', walletId: cash.id, amountMinor: '3000000', occurredOn: today, dueOn: today, requestId: randomUUID() };
  const [first, again] = await Promise.all([call(user, personal(user) + '/loans', input), call(user, personal(user) + '/loans', input)]);
  assert.equal(first.actionId, again.actionId); assert.equal(first.assetId, again.assetId);
  assert.equal(await balance(cash.id), 7000000n);
  let totals = await summary(user);
  assert.equal(totals.assetsMinor, '10000000'); assert.equal(totals.otherAssetsMinor, '3000000');
  assert.equal(totals.incomeMinor, '0'); assert.equal(totals.expensesMinor, '0');
  await call(user, personal(user) + '/loans', { ...input, amountMinor: '1' }, 409);
  const receipt = { walletId: bank.id, amountMinor: '1000000', interestMinor: '100000', occurredOn: today, requestId: randomUUID() };
  const [a, b] = await Promise.all([collect(user, first.assetId, receipt), collect(user, first.assetId, receipt)]);
  assert.equal(a.actionId, b.actionId); assert.equal(await balance(bank.id), 1100000n);
  await collect(user, first.assetId, { ...receipt, interestMinor: '1' }, 409);
  await collect(user, first.assetId, { walletId: bank.id, amountMinor: '0', interestMinor: '50000' });
  await collect(user, first.assetId, { walletId: cash.id, amountMinor: '2000000', interestMinor: '150000' });
  const loans = await call(user, personal(user) + '/loans');
  assert.equal(loans.length, 1); assert.equal(loans[0].remainingMinor, '0'); assert.equal(loans[0].transactions.length, 4);
  totals = await summary(user);
  assert.equal(totals.netWorthMinor, '10300000'); assert.equal(totals.otherAssetsMinor, '0');
  assert.equal(totals.incomeMinor, '300000'); assert.equal(totals.expensesMinor, '0');
  const insights = await call(user, personal(user) + '/overview');
  assert.equal(insights.incomeMinor, '300000'); assert.equal(insights.passiveMinor, '300000');
  assert.equal(insights.jars.reduce((sum, row) => sum + BigInt(row.allocatedMinor), 0n), 300000n);
  await collect(user, first.assetId, { walletId: bank.id, amountMinor: '1' }, 409);
  await collect(user, first.assetId, { walletId: bank.id, amountMinor: '0', interestMinor: '1000' });
  assert.equal((await summary(user)).netWorthMinor, '10301000');
  const assets = await call(user, root(user) + '/assets'); assert.equal(assets[0].gainMinor, null); assert.equal(assets[0].loanManaged, true);
  const exported = await call(user, '/account/export'); assert.ok(exported.finance.assets.some(asset => asset.id === first.assetId && asset.loanStartedOn));
  await balanced(user);
});

test('invalid lending and collections roll back without orphan assets or wallet changes', async () => {
  await reset(); const user = await account(), cash = await wallet(user, 'Cash', '1000000'), usd = await wallet(user, 'USD', '0', 'BANK', 'USD'), credit = await wallet(user, 'Credit', '0', 'CREDIT');
  for (const [extra, status] of [[{ amountMinor: '1000001' }, 409], [{ walletId: credit.id }, 400], [{ amountMinor: '0' }, 400], [{ amountMinor: '-1' }, 400], [{ occurredOn: '2026-02-30' }, 400], [{ occurredOn: '2099-01-01' }, 400], [{ dueOn: '2020-01-01' }, 400], [{ name: '   ' }, 400]]) {
    await call(user, personal(user) + '/loans', { name: 'Fixture', walletId: cash.id, amountMinor: '500000', occurredOn: today, requestId: randomUUID(), ...extra }, status);
  }
  assert.equal(await db.asset.count({ where: { workspaceId: user.workspace } }), 0); assert.equal(await balance(cash.id), 1000000n);
  const loan = await lend(user, cash.id, '500000');
  for (const [extra, status] of [[{ amountMinor: '500001' }, 409], [{ walletId: usd.id }, 409], [{ walletId: credit.id }, 400], [{ amountMinor: '0', interestMinor: '0' }, 400], [{ interestMinor: '-1' }, 400], [{ occurredOn: '2020-01-01' }, 409], [{ occurredOn: '2099-01-01' }, 400]]) {
    await collect(user, loan.assetId, { walletId: cash.id, amountMinor: '100000', ...extra }, status);
  }
  assert.equal(await balance(cash.id), 500000n); assert.equal((await call(user, personal(user) + '/loans'))[0].remainingMinor, '500000');
  await db.wallet.update({ where: { id: usd.id }, data: { archivedAt: new Date(), currency: 'USD' } });
  await call(user, personal(user) + '/loans', { name: 'Archived', walletId: usd.id, amountMinor: '100', occurredOn: today, requestId: randomUUID() }, 409);
  await balanced(user);
});

test('concurrent disbursements and collections cannot overspend or collect principal twice', async () => {
  await reset(); const user = await account(), cash = await wallet(user, 'Cash', '1000000');
  const body = () => ({ name: 'Concurrent', walletId: cash.id, amountMinor: '800000', occurredOn: today, requestId: randomUUID() });
  const send = async path => {
    const response = await fetch(base + path, { method: 'POST', headers: { Origin: process.env.APP_ORIGIN, Cookie: user.cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body()) });
    return { status: response.status, value: await response.json() };
  };
  const results = await Promise.all([send(personal(user) + '/loans'), send(personal(user) + '/loans')]);
  assert.deepEqual(results.map(row => row.status).sort(), [200, 409]);
  const loan = results.find(row => row.status === 200).value;
  assert.equal(await db.asset.count({ where: { workspaceId: user.workspace } }), 1); assert.equal(await balance(cash.id), 200000n);
  const payments = await Promise.all([0, 1].map(async () => {
    const response = await fetch(base + personal(user) + '/receivables/' + loan.assetId + '/collect', { method: 'POST', headers: { Origin: process.env.APP_ORIGIN, Cookie: user.cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ walletId: cash.id, amountMinor: '800000', occurredOn: today, requestId: randomUUID() }) });
    return response.status;
  }));
  assert.deepEqual(payments.sort(), [200, 409]); assert.equal(await balance(cash.id), 1000000n);
  assert.equal((await summary(user)).netWorthMinor, '1000000'); await balanced(user);
});

test('loan records are isolated between two accounts and cannot be manually repriced, relinked, edited or voided', async () => {
  await reset(); const user = await account(), other = await account(), cash = await wallet(user), foreign = await wallet(other);
  const loan = await lend(user, cash.id, '1000000');
  await call(other, personal(user) + '/loans', undefined, 404);
  await call(other, personal(user) + '/loans', { name: 'Denied', walletId: cash.id, amountMinor: '1', occurredOn: today, requestId: randomUUID() }, 404);
  await lend(other, foreign.id, '1');
  await collect(other, loan.assetId, { walletId: foreign.id, amountMinor: '1' }, 404);
  await collect(user, loan.assetId, { walletId: foreign.id, amountMinor: '1' }, 404);
  await call(other, personal(other) + '/loans', { name: 'Denied source', walletId: cash.id, amountMinor: '1', occurredOn: today, requestId: randomUUID() }, 404);
  await call(user, root(user) + '/assets/' + loan.assetId + '/valuations', { valueMinor: '9999999', valuedOn: today }, 409);
  await call(user, root(user) + '/assets/' + loan.assetId, { name: 'Changed', kind: 'GOLD', ticker: null, costMinor: '1', includedWalletId: null, archived: true }, 409, 'PATCH');
  await call(user, root(user) + '/transactions/' + loan.transactionIds[0], undefined, 409, 'DELETE');
  await call(user, root(user) + '/transactions/' + loan.transactionIds[0], { kind: 'INCOME', walletId: cash.id, amountMinor: '1', occurredOn: today, requestId: randomUUID() }, 409, 'PATCH');
  const paid = await collect(user, loan.assetId, { walletId: cash.id, amountMinor: '200000', interestMinor: '10000' });
  await call(user, root(user) + '/transactions/' + paid.transactionIds[0], undefined, 409, 'DELETE');
  assert.equal((await summary(user)).netWorthMinor, '10010000');
  assert.equal((await call(other, personal(other) + '/loans')).length, 1); await balanced(user); await balanced(other);
});

test('foreign currency principal and interest remain exact and principal balances do not become stale market quotes', async () => {
  await reset(); const user = await account(), usd = await wallet(user, 'Dollar account', '10001', 'BANK', 'USD');
  const oldDate = new Date(Date.now() - 45 * 86400000).toISOString().slice(0, 10);
  const loan = await lend(user, usd.id, '1000', { occurredOn: oldDate });
  const before = (await call(user, root(user) + '/dashboard')).groups.find(row => row.currency === 'USD');
  assert.equal(before.netWorthMinor, '10001'); assert.equal(before.staleValuations, 0);
  await collect(user, loan.assetId, { walletId: usd.id, amountMinor: '1000', interestMinor: '3' });
  const after = (await call(user, root(user) + '/dashboard')).groups.find(row => row.currency === 'USD');
  assert.equal(after.netWorthMinor, '10004'); assert.equal(after.incomeMinor, '3'); assert.equal(await balance(usd.id), 10004n);
  await balanced(user);
});
