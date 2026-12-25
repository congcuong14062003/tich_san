const assert = require('node:assert/strict');
const { test } = require('node:test');
const { chromium } = require('playwright');

const base = process.env.TICHSAN_BROWSER_URL ?? 'http://localhost:3000';

test('guest pages validate the current session and recover after logout', { timeout: 120000 }, async () => {
  const email = process.env.TICHSAN_BROWSER_EMAIL;
  const password = process.env.TICHSAN_BROWSER_PASSWORD;
  assert.ok(email && password, 'Supply a disposable development account');
  const browser = await chromium.launch({ executablePath: process.env.TICHSAN_BROWSER_EXECUTABLE || undefined });
  const context = await browser.newContext({ ignoreHTTPSErrors: process.env.TICHSAN_BROWSER_IGNORE_HTTPS_ERRORS === 'true' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  async function login() {
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    try { await page.waitForURL('**/workspace'); }
    catch (error) { throw new Error('Login did not reach workspace: ' + await page.getByRole('alert').allTextContents(), { cause: error }); }
    await page.locator('.sidebar').waitFor();
  }
  async function guest() {
    await page.getByRole('heading', { name: 'Chào mừng trở lại', exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname, '/auth/login');
  }
  try {
    await page.goto(base + '/auth/register');
    await page.getByRole('heading', { name: 'Tạo tài khoản', exact: true }).waitFor();
    await page.goto(base + '/auth/login');
    await guest();
    await login();

    for (const route of ['/auth/login', '/auth/register']) {
      await page.goto(base + route);
      await page.waitForURL('**/workspace');
      assert.equal(await page.locator('form input[name="password"]').count(), 0);
    }

    const tab = await context.newPage();
    await tab.goto(base + '/auth/login');
    await tab.waitForURL('**/workspace');
    await tab.close();

    await page.locator('.sidebar a[href="/"]').click();
    await page.getByRole('link', { name: 'Đăng nhập', exact: true }).click();
    await page.waitForURL('**/workspace');
    await page.goBack();
    await page.waitForURL(base + '/');
    await page.goForward();
    await page.waitForURL('**/workspace');

    await context.clearCookies({ name: /tichsan_access$/ });
    await page.goto(base + '/auth/login');
    await page.waitForURL('**/workspace');
    assert.ok((await context.cookies()).some(cookie => cookie.name.endsWith('tichsan_access')));

    await page.locator('.sidebar').getByRole('button', { name: 'Đăng xuất', exact: true }).click();
    await guest();
    await login();

    // Revoke through the real API without clearing the UI's cached account.
    const revokedCookies = await context.cookies();
    assert.equal(await page.evaluate(async () => (await fetch('/api/v1/auth/logout', { method: 'POST' })).status), 204);
    await page.locator('.sidebar a[href="/"]').click();
    await page.getByRole('link', { name: 'Đăng nhập', exact: true }).click();
    await guest();

    await context.addCookies(revokedCookies);
    await page.goto(base + '/auth/login');
    await guest();
    await context.clearCookies();

    await page.route('**/api/v1/account', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Temporarily unavailable' }) }));
    await page.goto(base + '/auth/login');
    await page.locator('.auth-panel [role="alert"]').waitFor();
    assert.equal(await page.locator('input[name="password"]').count(), 0);
    await page.unroute('**/api/v1/account');
    await page.getByRole('button', { name: 'Thử lại', exact: true }).click();
    await guest();
    assert.deepEqual(errors, []);
  } finally {
    await context.request.post(base + '/api/v1/auth/logout', { headers: { Origin: base } }).catch(() => {});
    await browser.close();
  }
});
