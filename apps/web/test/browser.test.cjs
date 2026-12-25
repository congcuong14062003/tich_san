const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { test } = require('node:test');
const { chromium } = require('playwright');

const base = process.env.TICHSAN_BROWSER_URL ?? 'http://localhost:3000';
const email = process.env.TICHSAN_BROWSER_EMAIL;
const password = process.env.TICHSAN_BROWSER_PASSWORD;

test('desktop account workflow and compact-width registration', { timeout: 60000 }, async () => {
  assert.ok(email && password, 'Supply a disposable development account');
  const browser = await chromium.launch({
    executablePath: process.env.TICHSAN_BROWSER_EXECUTABLE || undefined,
    headless: true,
  });

  try {
    const desktop = await browser.newContext({ viewport: { width: 1350, height: 1000 }, acceptDownloads: true });
    const page = await desktop.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(String(error)));

    await page.goto(base);
    await page.getByRole('heading', { name: 'Vững vàng hơn với từng bước tích sản.' }).waitFor();
    await page.getByRole('link', { name: 'Đăng nhập', exact: true }).click();
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Mật khẩu').fill(password);
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await page.waitForURL('**/workspace');
    await page.getByRole('heading', { name: 'Không gian làm việc' }).waitFor();

    await page.getByRole('link', { name: 'Tài khoản', exact: true }).click();
    const nameInput = page.getByLabel('Tên hiển thị');
    await nameInput.waitFor();
    const originalName = await nameInput.inputValue();
    await nameInput.fill('Kiểm thử TichSan');
    await page.getByRole('button', { name: 'Lưu hồ sơ' }).click();
    await page.getByText('Đã lưu hồ sơ.').waitFor();

    const downloadReady = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Tải dữ liệu' }).click();
    const download = await downloadReady;
    assert.equal(download.suggestedFilename(), 'tichsan-personal-data.json');
    assert.equal(JSON.parse(await readFile(await download.path(), 'utf8')).account.profile.name, 'Kiểm thử TichSan');

    await nameInput.fill(originalName);
    const saved = page.waitForResponse(response => response.request().method() === 'PATCH' && response.url().endsWith('/api/v1/account'));
    await page.getByRole('button', { name: 'Lưu hồ sơ' }).click();
    assert.equal((await saved).status(), 200);

    await page.getByRole('button', { name: 'Đổi giao diện sáng hoặc tối' }).click();
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
    await page.getByRole('complementary').getByRole('button', { name: 'Đăng xuất', exact: true }).click();
    await page.waitForURL('**/auth/login');
    await page.goto(base + '/workspace');
    await page.waitForURL('**/auth/login');
    assert.deepEqual(errors, []);

    const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await mobile.goto(base);
    assert.equal(await mobile.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    await mobile.getByRole('link', { name: 'Bắt đầu miễn phí' }).click();
    await mobile.getByRole('heading', { name: 'Tạo tài khoản', exact: true }).waitFor();
    assert.equal(await mobile.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  } finally {
    await browser.close();
  }
});
