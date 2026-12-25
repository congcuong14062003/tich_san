const assert = require('node:assert/strict');
const { test } = require('node:test');
const { chromium } = require('playwright');

const base = process.env.TICHSAN_BROWSER_URL ?? 'http://localhost:3000';
const email = process.env.TICHSAN_BROWSER_EMAIL;
const password = process.env.TICHSAN_BROWSER_PASSWORD;

test('portfolio, savings, goals and calculator execute over the live API', { timeout: 90000 }, async () => {
  assert.ok(email && password, 'Supply a disposable development account with a free wallet slot');
  const browser = await chromium.launch({ executablePath: process.env.TICHSAN_BROWSER_EXECUTABLE || undefined, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1300, height: 960 } });
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on('pageerror', error => errors.push(String(error)));
    await page.goto(base + '/auth/login');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Mật khẩu').fill(password);
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await page.waitForURL('**/workspace');
    const spaces = await page.request.get(base + '/api/v1/workspaces');
    const [workspace] = await spaces.json();
    const walletRoute = base + '/api/v1/workspaces/' + workspace.id + '/wallets';
    const wallets = await (await page.request.get(walletRoute)).json();
    const fixture = wallets.find(wallet => wallet.name === 'Ví danh mục kiểm thử');
    if (fixture) assert.equal(fixture.balanceMinor, '1000', 'Use an unused disposable portfolio fixture');
    else {
      const wallet = await page.request.post(walletRoute, {
        headers: { Origin: new URL(base).origin },
        data: { name: 'Ví danh mục kiểm thử', kind: 'INVESTMENT', currency: 'VND', openingMinor: '1000' },
      });
      assert.equal(wallet.status(), 201);
    }

    const nav = page.getByRole('navigation', { name: 'Không gian làm việc' });
    const dialog = page.getByRole('dialog');
    const button = name => page.getByRole('button', { name, exact: true });
    const menu = name => nav.getByRole('link', { name, exact: true }).click();
    async function save(name = 'Lưu') {
      await dialog.getByRole('button', { name, exact: true }).click();
      await dialog.waitFor({ state: 'hidden' });
    }
    const fmt = amount => new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(amount);

    await menu('Danh mục đầu tư');
    await button('Tạo danh mục').click();
    await dialog.getByLabel('Tên danh mục').fill('Danh mục kiểm thử');
    await dialog.getByRole('combobox', { name: /^Ví tiền mặt đầu tư/ }).selectOption({ label: 'Ví danh mục kiểm thử · VND' });
    await save();
    await button('Thêm mã').click();
    await dialog.getByLabel('Mã tài sản').fill('VND-TEST');
    await dialog.getByLabel('Tên tài sản').fill('Tài sản kiểm thử');
    await save();

    async function trade(kind, quantity, gross, fees) {
      await button('Ghi giao dịch').click();
      await dialog.getByRole('combobox', { name: 'Loại giao dịch', exact: true }).selectOption(kind);
      await dialog.getByRole('combobox', { name: 'Mã tài sản', exact: true }).selectOption({ label: 'VND-TEST' });
      await dialog.getByLabel('Số lượng').fill(quantity);
      await dialog.getByLabel('Tổng tiền trước phí và thuế (VND)').fill(gross);
      await dialog.getByLabel('Phí (VND)').fill(fees);
      await save();
    }
    await trade('BUY', '2', '100', '0');
    await trade('SELL', '1', '70', '3');
    await button('Định giá').click();
    await dialog.getByLabel('Giá một đơn vị (VND)').fill('60');
    await save('Lưu giá');
    const benchmark = title => page.getByRole('article').filter({ has: page.getByText(title, { exact: true }) }).locator('strong').textContent();
    assert.equal(await benchmark('Lãi/lỗ đã thực hiện'), fmt(17));
    assert.equal(await benchmark('Lãi/lỗ chưa thực hiện'), fmt(10));

    await menu('Kế hoạch tích sản');
    await button('Tạo kế hoạch').click();
    await dialog.getByLabel('Tên kế hoạch').fill('Kế hoạch kiểm thử');
    await dialog.getByRole('combobox', { name: 'Tần suất', exact: true }).selectOption('YEARLY');
    await dialog.getByLabel('Vốn ban đầu (VND)').fill('1000');
    await dialog.getByLabel('Đóng góp mỗi kỳ (VND)').fill('100');
    await dialog.getByLabel('Mục tiêu tích sản (VND)').fill('2000');
    await dialog.getByLabel('Lợi suất cơ sở (%/năm)').fill('10');
    await dialog.getByLabel('Kịch bản cao (%/năm)').fill('20');
    await save();
    await button('Dự phóng').click();
    await dialog.getByText(fmt(1200), { exact: true }).first().waitFor();
    await dialog.getByRole('button', { name: 'Đóng', exact: true }).click();

    await menu('Mục tiêu tài chính');
    await button('Tạo mục tiêu').click();
    await dialog.getByLabel('Tên mục tiêu').fill('Quỹ kiểm thử');
    await dialog.getByLabel('Đã tích lũy ban đầu (VND)').fill('100');
    await dialog.getByLabel('Số tiền cần đạt (VND)').fill('1000');
    await dialog.getByLabel('Dự định góp mỗi tháng (VND)').fill('100');
    await save();
    await button('Ghi đóng góp').click();
    await dialog.getByLabel('Số tiền đóng góp (VND)').fill('400');
    await save('Ghi đóng góp');
    await page.getByText('50% · Đạt', { exact: true }).waitFor();

    await menu('Công cụ tính');
    await page.getByLabel('Vốn ban đầu (VND)').fill('1000000');
    await page.getByLabel('Lợi suất (%/năm)').fill('10');
    await page.getByLabel('Lạm phát (%/năm)').fill('0');
    await page.getByLabel('Số tháng').fill('24');
    await button('Tính kết quả').click();
    await page.getByText(fmt(1210000), { exact: true }).first().waitFor();
    await page.getByLabel('Số tháng').fill('12');
    await page.getByText(fmt(1100000), { exact: true }).first().waitFor();

    await page.setViewportSize({ width: 390, height: 844 });
    const widths = () => page.evaluate(() => ({ document: document.documentElement.scrollWidth, viewport: innerWidth }));
    const calculator = await widths();
    assert.ok(calculator.document <= calculator.viewport, 'Calculator width ' + JSON.stringify(calculator));
    await menu('Danh mục đầu tư');
    await page.getByRole('heading', { name: 'Vị thế và tỷ trọng' }).waitFor();
    const portfolio = await widths();
    assert.ok(portfolio.document <= portfolio.viewport, 'Portfolio width ' + JSON.stringify(portfolio));
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
