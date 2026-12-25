const { test } = require('node:test');
const assert = require('node:assert/strict');
const { validCronAuthorization, CronController } = require('../dist/cron');
const { PersonalScheduler } = require('../dist/personal/scheduler');
const { MobilePush } = require('../dist/mobile/push');
const { AuthService } = require('../dist/auth.service');
test('scheduled finance endpoint requires the exact configured bearer secret', async () => {
  const previous = process.env.CRON_SECRET;
  const secret = 'test-only-cron-secret-32-characters-long';
  process.env.CRON_SECRET = secret;
  let calls = 0;
  const controller = new CronController({ tick: async (limit, reportFailure) => {
    assert.equal(limit, 200); assert.equal(reportFailure, true); calls++; return 2;
  } });
  try {
    assert.equal(validCronAuthorization(undefined, secret), false);
    assert.equal(validCronAuthorization('Bearer ' + secret, undefined), false);
    assert.equal(validCronAuthorization('Bearer x', secret), false);
    assert.equal(validCronAuthorization('Bearer ' + secret + 'x', secret), false);
    await assert.rejects(controller.personalFinance({ get: () => undefined }), { status: 401 });
    assert.equal(calls, 0);
    assert.deepEqual(await controller.personalFinance({ get: () => 'Bearer ' + secret }), { ok: true, processed: 2 });
  } finally {
    if (previous === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = previous;
  }
});
test('Vercel instances do not start a repeating in-process scheduler', () => {
  const previous = process.env.VERCEL;
  process.env.VERCEL = '1';
  const scheduler = new PersonalScheduler({}, {}, {});
  try { scheduler.onModuleInit(); assert.equal(scheduler.timer, undefined); }
  finally { scheduler.onModuleDestroy(); if (previous === undefined) delete process.env.VERCEL; else process.env.VERCEL = previous; }
});
test('cron reports database failure so the caller sees the failed run', async () => {
  const scheduler = new PersonalScheduler({ routine: { findMany: async () => { throw Error('Database unavailable'); } } }, {}, {});
  await assert.rejects(scheduler.tick(200, true), /Database unavailable/);
});

test('Vercel preview origin follows the deployment host and production keeps the configured domain', () => {
  const { Config } = require('../dist/config');
  const keys = ['VERCEL', 'VERCEL_ENV', 'VERCEL_URL', 'APP_ORIGIN', 'AUTH_ENCRYPTION_KEY', 'SMTP_URL', 'MAIL_FROM', 'NODE_ENV'];
  const saved = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  try {
    Object.assign(process.env, { VERCEL: '1', VERCEL_ENV: 'preview', VERCEL_URL: 'preview.example.test', APP_ORIGIN: 'https://production.example.test', AUTH_ENCRYPTION_KEY: 'a'.repeat(64), SMTP_URL: 'smtps://smtp.example.test:465', MAIL_FROM: 'preview@example.test', NODE_ENV: 'production' });
    assert.equal(new Config().origin.origin, 'https://preview.example.test');
    assert.equal(new Config().trustProxy, 1);
    process.env.VERCEL_ENV = 'production';
    assert.equal(new Config().origin.origin, 'https://production.example.test');
  } finally {
    for (const key of keys) { if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key]; }
  }
});

test('email request waits until SMTP delivery completes', async () => {
  const user = { id: 'user', email: 'user@example.test', verifiedAt: null };
  let finishMail;
  let started;
  const sending = new Promise(resolve => { started = resolve; });
  const tx = { $queryRaw: async () => [], user: { findUnique: async () => user },
    emailToken: { create: async () => ({}) } };
  const auth = new AuthService({ user: tx.user, $transaction: async run => run(tx) }, {}, {}, { check: async () => {} },
    { send: () => { started(); return new Promise(resolve => { finishMail = resolve; }); } });
  let complete = false;
  const request = auth.requestEmail(user.email, 'VERIFY').then(() => { complete = true; });
  await sending;
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(complete, false);
  finishMail();
  await request;
  assert.equal(complete, true);
});

test('Vercel push does not create a background timer even when enabled', async () => {
  const previous = { vercel: process.env.VERCEL, push: process.env.EXPO_PUSH_ENABLED };
  Object.assign(process.env, { VERCEL: '1', EXPO_PUSH_ENABLED: 'true' });
  const push = new MobilePush({});
  try {
    push.onModuleInit();
    assert.equal(push.enabled, true);
    assert.equal(push.timer, undefined);
  } finally {
    await push.onModuleDestroy();
    if (previous.vercel === undefined) delete process.env.VERCEL; else process.env.VERCEL = previous.vercel;
    if (previous.push === undefined) delete process.env.EXPO_PUSH_ENABLED; else process.env.EXPO_PUSH_ENABLED = previous.push;
  }
});

test('push cron is authenticated and awaits queue processing', async () => {
  const previous = process.env.CRON_SECRET;
  const secret = 'test-only-cron-secret-32-characters-long';
  process.env.CRON_SECRET = secret;
  let finish;
  let called = false;
  const controller = new CronController({}, { dispatch: () => { called = true; return new Promise(resolve => { finish = resolve; }); } });
  try {
    await assert.rejects(controller.pushDeliveries({ get: () => undefined }), { status: 401 });
    assert.equal(called, false);
    let done = false;
    const request = controller.pushDeliveries({ get: () => 'Bearer ' + secret }).then(result => { done = true; return result; });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(done, false);
    finish(3);
    assert.deepEqual(await request, { ok: true, processed: 3 });
  } finally {
    if (previous === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = previous;
  }
});

test('push cron propagates infrastructure errors for monitoring', async () => {
  const previous = process.env.CRON_SECRET;
  process.env.CRON_SECRET = 'test-only-cron-secret-32-characters-long';
  try {
    const controller = new CronController({}, { dispatch: async () => { throw Error('Database unavailable'); } });
    await assert.rejects(controller.pushDeliveries({ get: () => 'Bearer ' + process.env.CRON_SECRET }), /Database unavailable/);
  } finally {
    if (previous === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = previous;
  }
});

test('disabled push cron leaves the queue untouched', async () => {
  const previous = process.env.EXPO_PUSH_ENABLED;
  process.env.EXPO_PUSH_ENABLED = 'false';
  try {
    const push = new MobilePush({ $queryRaw: () => { throw Error('Queue must not be accessed'); } });
    assert.equal(await push.dispatch(), 0);
  } finally {
    if (previous === undefined) delete process.env.EXPO_PUSH_ENABLED; else process.env.EXPO_PUSH_ENABLED = previous;
  }
});

test('Vercel service entrypoint exports a callable handler', () => {
  const config = require('../../../vercel.json');
  assert.equal(config.services.api.entrypoint, 'src/app.ts');
  assert.equal(typeof require('../dist/app').default, 'function');
});

test('Vercel handler initializes Nest once for concurrent requests and forwards both', async () => {
  const { createVercelHandler } = require('../dist/app');
  let created = 0;
  let initialized = 0;
  const forwarded = [];
  const handler = createVercelHandler(async () => {
    created++;
    return {
      init: async () => { initialized++; },
      getHttpAdapter: () => ({ getInstance: () => (req, res) => forwarded.push([req, res]) }),
    };
  });
  const req1 = { url: '/api/v1/account' };
  const req2 = { url: '/api/v1/health/ready' };
  await Promise.all([handler(req1, 'res1'), handler(req2, 'res2')]);
  assert.equal(created, 1);
  assert.equal(initialized, 1);
  assert.deepEqual(forwarded, [[req1, 'res1'], [req2, 'res2']]);
});

test('Vercel handler retries initialization after a failed cold start', async () => {
  const { createVercelHandler } = require('../dist/app');
  let attempts = 0;
  let closed = 0;
  let forwarded = 0;
  const handler = createVercelHandler(async () => ({
    init: async () => { if (++attempts === 1) throw Error('Startup failed'); },
    close: async () => { closed++; },
    getHttpAdapter: () => ({ getInstance: () => () => { forwarded++; } }),
  }));
  await assert.rejects(handler({}, {}), /Startup failed/);
  await handler({}, {});
  assert.equal(closed, 1);
  assert.equal(attempts, 2);
  assert.equal(forwarded, 1);
});
