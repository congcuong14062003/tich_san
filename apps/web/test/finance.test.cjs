const assert = require('node:assert/strict');
const { test } = require('node:test');
const { chromium } = require('playwright');

const base = process.env.TICHSAN_BROWSER_URL ?? 'http://localhost:3000';
const email = process.env.TICHSAN_BROWSER_EMAIL;
const password = process.env.TICHSAN_BROWSER_PASSWORD;

test('finance flows from rendered forms to persisted balances and dashboard', { timeout: 90000 }, async () => {
  assert.ok(email && password, 'Supply a fresh disposable development account');
  const browser = await chromium.launch({ executablePath: process.env.TICHSAN_BROWSER_EXECUTABLE || undefined, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 960 } });
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on('pageerror', error => errors.push(String(error)));
    await page.goto(base + '/auth/login');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Mật khẩu').fill(password);
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await page.waitForURL('**/workspace');

    const nav = page.getByRole('navigation', { name: 'Không gian làm việc' });
    const dialog = page.getByRole('dialog');
    const click = name => page.getByRole('button', { name, exact: true }).click();
    const navTo = name => nav.getByRole('link', { name, exact: true }).click();
    async function save(name = 'Lưu') {
      await dialog.getByRole('button', { name, exact: true }).click();
      await dialog.waitFor({ state: 'hidden' });
    }
    async function createWallet(name, kind, opening) {
      await click('Thêm ví');
      await dialog.getByLabel('Tên ví').fill(name);
      await dialog.getByLabel('Loại ví').selectOption(kind);
      await dialog.getByLabel('Số dư đầu kỳ (VND)').fill(opening);
      await save();
    }

    await navTo('Ví và tài khoản');
    await page.getByText('Thêm ví đầu tiên để ghi số dư', { exact: false }).waitFor();
    await createWallet('Ngân hàng kiểm thử', 'BANK', '1000');
    await createWallet('Đầu tư kiểm thử', 'INVESTMENT', '0');
    await navTo('Giao dịch');

    async function movement(kind, amount, destination) {
      await click('Thêm giao dịch');
      await dialog.getByLabel('Loại giao dịch').selectOption(kind);
      const source = dialog.getByRole('combobox', { name: kind === 'TRANSFER' ? 'Ví chuyển đi' : 'Ví', exact: true });
      await source.selectOption({ label: 'Ngân hàng kiểm thử · VND' });
      if (destination) await dialog.getByLabel('Ví nhận').selectOption({ label: destination });
      await dialog.getByLabel('Số tiền (VND)').fill(amount);
      await save();
    }
    await movement('INCOME', '200');
    await movement('EXPENSE', '50');
    await movement('TRANSFER', '300', 'Đầu tư kiểm thử');
    await page.getByText('Ngân hàng kiểm thử → Đầu tư kiểm thử', { exact: false }).waitFor();

    await navTo('Tài sản');
    async function createAsset(name, value, included) {
      await click('Thêm tài sản');
      await dialog.getByLabel('Tên tài sản').fill(name);
      if (included) await dialog.getByLabel('Giá trị đã có trong ví').selectOption({ label: included });
      await save();
      const card = page.getByRole('article').filter({ has: page.getByRole('heading', { name, exact: true }) });
      await card.getByRole('button', { name: 'Định giá', exact: true }).click();
      await dialog.getByLabel('Tổng giá trị (VND)').fill(value);
      await save('Lưu định giá');
    }
    await createAsset('Tài sản ngoài ví', '400');
    await createAsset('Tài sản đã nằm trong ví', '300', 'Đầu tư kiểm thử');

    await navTo('Vay và cho vay');
    await click('Thêm khoản nợ');
    await dialog.getByLabel('Tên khoản nợ').fill('Nợ kiểm thử');
    await dialog.getByLabel('Dư nợ gốc ban đầu (VND)').fill('200');
    await save();
    await click('Ghi khoản trả');
    await dialog.getByLabel('Ví thanh toán').selectOption({ label: 'Ngân hàng kiểm thử' });
    await dialog.getByLabel('Tiền gốc (VND)').fill('100');
    await dialog.getByLabel('Tiền lãi (VND)').fill('20');
    await save('Ghi thanh toán');

    await navTo('Tổng quan');
    await page.getByRole('heading', { name: 'Thu và chi' }).waitFor();
    const format = amount => new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(amount);
    const total = label => page.locator('article').filter({ has: page.getByText(label, { exact: true }) }).locator('strong').textContent();
    assert.equal(await total('Tổng tài sản'), format(1430));
    assert.equal(await total('Tổng dư nợ'), format(100));
    assert.equal(await total('Dòng tiền ròng'), format(130));
    assert.equal(await page.locator('.summary-primary strong').textContent(), format(1330));

    await page.reload();
    await page.getByRole('heading', { name: 'Thu và chi' }).waitFor();
    assert.equal(await page.locator('.summary-primary strong').textContent(), format(1330));
    await click('Ẩn số dư');
    assert.equal(await page.locator('.summary-primary strong').textContent(), '••••');
    await page.getByText('Biểu đồ đang ẩn.').waitFor();
    await click('Hiện số dư');
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
