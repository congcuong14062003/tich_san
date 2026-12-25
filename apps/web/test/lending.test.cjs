const assert = require('node:assert/strict');
const { test } = require('node:test');
const { chromium } = require('playwright');
const base = process.env.TICHSAN_BROWSER_URL ?? 'http://localhost:3000';

test('lending forms survive lost responses and preserve balances, assets and tenant isolation', { timeout: 120000 }, async () => {
  const email = process.env.TICHSAN_BROWSER_EMAIL, password = process.env.TICHSAN_BROWSER_PASSWORD;
  const otherEmail = process.env.TICHSAN_BROWSER_OTHER_EMAIL, otherPassword = process.env.TICHSAN_BROWSER_OTHER_PASSWORD;
  assert.ok(email && password && otherEmail && otherPassword, 'Supply two new disposable accounts with no wallets');
  const browser = await chromium.launch({ executablePath: process.env.TICHSAN_BROWSER_EXECUTABLE || undefined, headless: true });
  const options = { ignoreHTTPSErrors: process.env.TICHSAN_BROWSER_IGNORE_HTTPS_ERRORS === 'true', viewport: { width: 1365, height: 960 } };
  const context = await browser.newContext(options), other = await browser.newContext(options);
  const page = await context.newPage(), otherPage = await other.newPage(), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(15000);
  const headers = { Origin: base };
  async function login(tab, address, secret) {
    await tab.goto(base + '/auth/login');
    await tab.getByLabel('Email', { exact: true }).fill(address);
    await tab.getByLabel('Mật khẩu', { exact: true }).fill(secret);
    await tab.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await tab.waitForURL('**/workspace'); await tab.locator('.sidebar').waitFor();
  }
  async function json(path, data, status = 200, client = context) {
    const result = data ? await client.request.post(base + '/api/v1' + path, { data, headers }) : await client.request.get(base + '/api/v1' + path);
    assert.equal(result.status(), status, await result.text()); return result.json();
  }
  try {
    await login(page, email, password); await login(otherPage, otherEmail, otherPassword);
    const workspace = (await json('/workspaces'))[0].id, root = '/workspaces/' + workspace;
    assert.equal((await json(root + '/wallets')).length, 0, 'This test only accepts a fresh disposable account');
    const wallet = (name, openingMinor) => json(root + '/wallets', { name, kind: 'BANK', currency: 'VND', openingMinor }, 201);
    const cash = await wallet('Ví xuất kiểm thử', '1000000'), bank = await wallet('Ví nhận kiểm thử', '0');
    await page.getByRole('navigation', { name: 'Không gian làm việc' }).getByRole('link', { name: 'Vay và cho vay', exact: true }).click();
    await page.getByRole('heading', { name: 'Vay và cho vay', exact: true }).waitFor();
    const section = page.getByRole('region', { name: 'Cho vay và khoản phải thu' });
    await section.getByRole('button', { name: 'Cho vay tiền', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Người vay / tên khoản cho vay').fill('Người vay kiểm thử');
    await dialog.getByLabel('Ví xuất tiền').selectOption(cash.id);
    await dialog.getByLabel('Số tiền cho vay (VND)', { exact: true }).fill('500000');
    assert.equal(await dialog.getByLabel('Số tiền cho vay (VND)', { exact: true }).inputValue(), '500.000');
    let lostLoan = false;
    await page.route('**/personal/loans', async route => {
      if (route.request().method() === 'POST' && !lostLoan) {
        const response = await route.fetch(); assert.equal(response.status(), 200); lostLoan = true;
        await route.abort('failed');
      } else await route.continue();
    });
    await dialog.getByRole('button', { name: 'Xác nhận cho vay', exact: true }).click();
    await dialog.locator('[role="alert"]').waitFor();
    await dialog.getByRole('button', { name: 'Xác nhận cho vay', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(lostLoan, true);
    await page.unroute('**/personal/loans');
    let loans = await json(root + '/personal/loans'); assert.equal(loans.length, 1);
    const loanId = loans[0].id;
    const totals = async () => (await json(root + '/dashboard')).groups.find(row => row.currency === 'VND');
    assert.equal((await totals()).netWorthMinor, '1000000'); assert.equal((await totals()).expensesMinor, '0');
    const foreign = await other.request.get(base + '/api/v1' + root + '/personal/loans'); assert.equal(foreign.status(), 404);
    const foreignPayment = await other.request.post(base + '/api/v1' + root + '/personal/receivables/' + loanId + '/collect', {
      headers, data: { walletId: bank.id, amountMinor: '1', occurredOn: new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10), requestId: require('node:crypto').randomUUID() },
    }); assert.equal(foreignPayment.status(), 404);
    const card = section.locator('article').filter({ has: page.getByRole('heading', { name: 'Người vay kiểm thử', exact: true }) });
    await card.getByRole('button', { name: 'Thu hồi gốc/lãi', exact: true }).click();
    await dialog.getByLabel('Ví nhận tiền').selectOption(bank.id);
    await dialog.getByLabel('Tiền gốc thu hồi (VND)', { exact: true }).fill('250000');
    await dialog.getByLabel('Tiền lãi thực nhận (VND)', { exact: true }).fill('10000');
    let lostPayment = false;
    await page.route('**/receivables/*/collect', async route => {
      if (!lostPayment) { const response = await route.fetch(); assert.equal(response.status(), 200); lostPayment = true; await route.abort('failed'); }
      else await route.continue();
    });
    await dialog.getByRole('button', { name: 'Xác nhận thu hồi', exact: true }).click();
    await dialog.locator('[role="alert"]').waitFor();
    await dialog.getByRole('button', { name: 'Xác nhận thu hồi', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' }); assert.equal(lostPayment, true);
    await page.unroute('**/receivables/*/collect');
    loans = await json(root + '/personal/loans');
    assert.equal(loans[0].remainingMinor, '250000'); assert.equal(loans[0].transactions.length, 2);
    const balances = await json(root + '/wallets');
    assert.equal(balances.find(row => row.id === cash.id).balanceMinor, '500000');
    assert.equal(balances.find(row => row.id === bank.id).balanceMinor, '260000');
    assert.equal((await totals()).netWorthMinor, '1010000'); assert.equal((await totals()).incomeMinor, '10000');
    await card.getByRole('button', { name: 'Thu hồi gốc/lãi', exact: true }).click();
    await dialog.getByLabel('Ví nhận tiền').selectOption(bank.id);
    await dialog.getByLabel('Tiền lãi thực nhận (VND)', { exact: true }).fill('5000');
    await dialog.getByRole('button', { name: 'Xác nhận thu hồi', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    await page.reload(); await card.getByText('Đã thu đủ gốc', { exact: true }).waitFor();
    await card.getByText('Lịch sử cho vay và thu hồi', { exact: true }).click();
    assert.equal(await card.locator('details li').count(), 3);
    assert.equal((await totals()).netWorthMinor, '1015000'); assert.equal((await totals()).incomeMinor, '15000');
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    const screenshot = process.env.TICHSAN_BROWSER_SCREENSHOT_DIR;
    if (screenshot) await page.screenshot({ path: require('node:path').join(screenshot, 'lending-mobile.png'), fullPage: true });
    await page.setViewportSize({ width: 1365, height: 960 });
    if (screenshot) await page.screenshot({ path: require('node:path').join(screenshot, 'lending-desktop.png'), fullPage: true });
    await page.goto(base + '/assets');
    const asset = page.locator('article').filter({ has: page.getByRole('heading', { name: 'Người vay kiểm thử', exact: true }) });
    await asset.getByRole('link', { name: 'Quản lý khoản phải thu và thu hồi' }).waitFor();
    assert.equal(await asset.getByRole('button', { name: 'Sửa tài sản', exact: true }).count(), 0);
    await page.goto(base + '/transactions');
    await page.getByText('Gốc 250.000', { exact: false }).first().waitFor();
    assert.equal(await page.locator('.transaction-actions').getByRole('button', { name: 'Hủy', exact: true }).count(), 0);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
