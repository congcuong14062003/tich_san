const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Database } = require('../dist/database');
const { MobilePush } = require('../dist/mobile/push');
const { SmtpAccountMail } = require('../dist/mail');
const { SMTPServer } = require('smtp-server');

assert.ok(process.env.TICHSAN_TEST_DATABASE_URL, 'Use a separate migrated test database');
process.env.DATABASE_URL = process.env.TICHSAN_TEST_DATABASE_URL;
process.env.EXPO_PUSH_ENABLED = 'true';
let db, user, push;
before(async () => {
  db = new Database();
  await db.$connect();
  user = await db.user.create({ data: { email: randomUUID() + '@example.test', passwordHash: null } });
  const session = await db.session.create({ data: { userId: user.id, device: 'push test', channel: 'MOBILE',
    accessDigest: randomUUID().replaceAll('-', '').repeat(2), refreshDigest: randomUUID().replaceAll('-', '').repeat(2),
    accessExpiresAt: new Date(Date.now() + 3600000), expiresAt: new Date(Date.now() + 3600000) } });
  user.device = await db.mobilePushDevice.create({ data: { sessionId: session.id, token: 'ExpoPushToken[' + randomUUID() + ']' } });
  push = new MobilePush(db);
});
after(async () => { if (user) await db.user.delete({ where: { id: user.id } }); if (db) await db.$disconnect(); });

test('concurrent workers claim each queued push once, then confirm its receipt', async () => {
  const row = await db.pushDelivery.create({ data: { deviceId: user.device.id, eventKey: randomUUID() } });
  const other = new MobilePush(db);
  let sends = 0, receipts = 0;
  const call = async (path) => {
    if (path === 'send') { sends++; return { data: { status: 'ok', id: 'ticket-' + row.id } }; }
    receipts++; return { data: { ['ticket-' + row.id]: { status: 'ok' } } };
  };
  push.call = call; other.call = call;
  await Promise.all([push.dispatch(), other.dispatch()]);
  assert.equal(sends, 1);
  const pending = await db.pushDelivery.findUniqueOrThrow({ where: { id: row.id } });
  assert.equal(pending.ticketId, 'ticket-' + row.id);
  assert.equal(pending.finishedAt, null);
  await db.pushDelivery.update({ where: { id: row.id }, data: { availableAt: new Date(0) } });
  await push.dispatch();
  assert.equal(receipts, 1);
  assert.ok((await db.pushDelivery.findUniqueOrThrow({ where: { id: row.id } })).finishedAt);
  await push.dispatch();
  assert.equal(sends, 1);
});

test('provider outage leaves durable work for a later cron retry', async () => {
  const row = await db.pushDelivery.create({ data: { deviceId: user.device.id, eventKey: randomUUID() } });
  push.call = async () => { throw Error('Expo temporarily unavailable'); };
  await push.dispatch();
  const retry = await db.pushDelivery.findUniqueOrThrow({ where: { id: row.id } });
  assert.equal(retry.finishedAt, null);
  assert.equal(retry.attempts, 1);
  assert.ok(retry.availableAt > new Date());
  await db.pushDelivery.update({ where: { id: row.id }, data: { availableAt: new Date(0) } });
  push.call = async () => ({ data: { status: 'ok', id: 'retry-ticket' } });
  await push.dispatch();
  assert.equal((await db.pushDelivery.findUniqueOrThrow({ where: { id: row.id } })).ticketId, 'retry-ticket');
});

test('crashed worker lease expires and the next cron can reclaim it', async () => {
  const row = await db.pushDelivery.create({ data: { deviceId: user.device.id, eventKey: randomUUID(),
    attempts: 1, availableAt: new Date(Date.now() + 120000) } });
  let sends = 0;
  push.call = async () => { sends++; return { data: { status: 'ok', id: 'lease-ticket' } }; };
  await push.dispatch();
  assert.equal(sends, 0);
  await db.pushDelivery.update({ where: { id: row.id }, data: { availableAt: new Date(0) } });
  await push.dispatch();
  assert.equal(sends, 1);
});

test('SMTP send waits for the receiver acknowledgment', async () => {
  let accepted = false;
  const smtp = new SMTPServer({ disabledCommands: ['AUTH', 'STARTTLS'], closeTimeout: 500,
    onData(stream, session, callback) {
      stream.resume();
      stream.on('end', () => setTimeout(() => { accepted = true; callback(); }, 100));
    } });
  await new Promise(resolve => smtp.listen(0, '127.0.0.1', resolve));
  try {
    const mail = new SmtpAccountMail({ smtpUrl: 'smtp://127.0.0.1:' + smtp.server.address().port,
      secure: false, origin: new URL('http://localhost:3000'), mailFrom: 'test@example.test' });
    await mail.send('recipient@example.test', 'VERIFY', 'test-token');
    assert.equal(accepted, true);
  } finally { await new Promise(resolve => smtp.close(resolve)); }
});
