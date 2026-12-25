const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const { chromium } = require('playwright');

const base = process.env.TICHSAN_BROWSER_URL ?? 'http://localhost:3000';
const email = process.env.TICHSAN_BROWSER_EMAIL;
const password = process.env.TICHSAN_BROWSER_PASSWORD;
const adminPassword = process.env.TICHSAN_BROWSER_BILLING_ADMIN_PASSWORD;
const adminTotp = process.env.TICHSAN_BROWSER_BILLING_ADMIN_TOTP;

function open() {
  return chromium.launch({ executablePath: process.env.TICHSAN_BROWSER_EXECUTABLE || undefined, headless: true });
}

async function login(page, address, secret, totp) {
  await page.goto(base + '/auth/login');
  await page.getByLabel('Email').fill(address);
  await page.getByLabel('Mật khẩu').fill(secret);
  const submit = page.getByRole('button', { name: 'Đăng nhập', exact: true });
  await submit.click();
  if (totp) {
    const { TOTP } = require('../../api/node_modules/otpauth');
    await page.getByLabel('Mã xác thực hoặc mã khôi phục').fill(new TOTP({ secret: totp }).generate());
    await submit.click();
  }
  await page.waitForURL('**/workspace');
}

test('billing renders the live catalog, honest checkout availability and access restrictions', { timeout: 60000 }, async () => {
  assert.ok(email && password, 'Supply a disposable development account');
  const browser = await open();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 960 } });
    await login(page, email, password);
    await page.getByRole('link', { name: 'Gói và thanh toán', exact: true }).click();
    await page.getByRole('heading', { name: 'Gói và thanh toán' }).waitFor();
    const catalog = page.getByRole('region', { name: 'Các gói hiện có' });
    await catalog.getByRole('heading', { name: 'Premium tháng' }).waitFor();
    await catalog.getByRole('heading', { name: 'Premium năm' }).waitFor();
    await page.getByText('Kênh thanh toán payOS chưa được cấu hình', { exact: false }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Chọn gói' }).count(), 0);
    assert.equal(await page.getByRole('link', { name: 'Quản trị thanh toán' }).count(), 0);
    const checkout = await page.request.post(base + '/api/v1/billing/checkout', {
      headers: { Origin: new URL(base).origin },
      data: { planCode: 'PREMIUM_MONTHLY', requestKey: randomUUID() },
    });
    assert.equal(checkout.status(), 503);
    await page.goto(base + '/admin/billing');
    await page.getByText('Tài khoản thiếu quyền quản trị thanh toán.').waitFor();
    const stats = await page.request.get(base + '/api/v1/admin/billing/stats');
    assert.equal(stats.status(), 403);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('link', { name: 'Gói và thanh toán', exact: true }).click();
    await catalog.getByRole('heading', { name: 'Premium tháng' }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  } finally { await browser.close(); }
});

test('billing administrator signs in with 2FA and can publish a real catalog price', {
  timeout: 60000, skip: !adminPassword || !adminTotp,
}, async () => {
  const browser = await open();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 960 } });
    await login(page, 'billing-admin@tichsan.test', adminPassword, adminTotp);
    await page.getByRole('link', { name: 'Quản trị thanh toán' }).click();
    await page.getByRole('heading', { name: 'Quản trị thanh toán' }).waitFor();
    await page.getByText('Doanh thu sau hoàn').waitFor();
    const row = page.getByRole('row').filter({ has: page.getByRole('rowheader', { name: 'Premium tháng' }) });
    const editor = page.getByRole('dialog');
    async function editPrice(price) {
      await row.getByRole('button', { name: 'Sửa giá và hiển thị' }).click();
      const field = editor.getByLabel('Giá bán (VND)');
      const previous = await field.inputValue();
      await field.fill(price);
      await editor.getByRole('button', { name: 'Lưu', exact: true }).click();
      await editor.waitFor({ state: 'hidden' });
      return previous;
    }
    const auditUrl = base + '/api/v1/admin/billing/activity';
    const before = new Set((await (await page.request.get(auditUrl)).json()).map(row => row.id));
    const original = await editPrice('52000');
    try {
      const res = await page.request.get(base + '/api/v1/billing/plans');
      assert.equal((await res.json()).plans.find(plan => plan.code === 'PREMIUM_MONTHLY').amountMinor, '52000');
      const activity = await (await page.request.get(auditUrl)).json();
      assert.ok(activity.some(row => !before.has(row.id) && row.action === 'billing.plan.updated.premium_monthly'));
      await page.getByText('Cập nhật gói · premium_monthly', { exact: true }).first().waitFor();
    } finally { await editPrice(original); }
  } finally { await browser.close(); }
});
