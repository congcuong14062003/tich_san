const assert = require('node:assert/strict');
const { createHmac, randomUUID } = require('node:crypto');
const { createServer } = require('node:http');

const checksum = 'payos-integration-checksum-key';
const clientId = 'test-client';
const apiKey = 'test-merchant-api-key';

function sign(data) {
  const canonical = Object.entries(data).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, value]) => {
    if (Array.isArray(value)) {
      return key + '=' + JSON.stringify(value.map(row => Object.fromEntries(Object.entries(row).sort())));
    }
    return key + '=' + (value ?? '');
  }).join('&');
  return createHmac('sha256', checksum).update(canonical).digest('hex');
}

function fixture() {
  const orders = new Map();
  const checked = new Map();
  function response(res, data, status = 200) {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ code: status === 200 ? '00' : '99', data, signature: data ? sign(data) : null }));
  }
  const server = createServer(async (req, res) => {
    try {
      assert.equal(req.headers['x-client-id'], clientId);
      assert.equal(req.headers['x-api-key'], apiKey);
      if (req.method === 'POST' && req.url === '/v2/payment-requests') {
        let body = '';
        for await (const chunk of req) body += chunk.toString();
        const input = JSON.parse(body);
        const { amount, cancelUrl, description, orderCode, returnUrl } = input;
        assert.equal(input.signature, sign({ amount, cancelUrl, description, orderCode, returnUrl }));
        assert.equal(new URL(returnUrl).pathname, '/billing');
        assert.ok(new URL(returnUrl).searchParams.get('order'));
        if (orders.has(orderCode)) { response(res, null, 409); return; }
        const id = randomUUID().replaceAll('-', '');
        orders.set(orderCode, { id, orderCode, amount, amountPaid: 0, amountRemaining: amount, status: 'PENDING', transactions: [] });
        response(res, { paymentLinkId: id, orderCode, amount, currency: 'VND', status: 'PENDING', checkoutUrl: 'https://pay.payos.vn/web/' + id });
        return;
      }
      const [, raw, cancel] = req.url.match(/^\/v2\/payment-requests\/(\d+)(\/cancel)?$/) ?? [];
      const order = orders.get(Number(raw));
      if (!order) { response(res, null, 404); return; }
      if (cancel && req.method === 'POST' && order.status === 'PENDING' && !order.amountPaid) order.status = 'CANCELLED';
      checked.set(order.orderCode, (checked.get(order.orderCode) ?? 0) + 1);
      response(res, order);
    } catch {
      response(res, null, 400);
    }
  });

  function transfer(orderCode, amount, state, date = new Date()) {
    const order = orders.get(orderCode);
    assert.ok(order, 'Merchant order exists');
    order.status = state;
    order.amountPaid += amount;
    order.amountRemaining = Math.max(0, order.amount - order.amountPaid);
    const reference = randomUUID();
    order.transactions.push({ amount, reference, transactionDateTime: date.toISOString(), description: 'bank payment' });
    return payload(orderCode, reference, amount, order.id);
  }

  function payload(orderCode, reference, amount, paymentLinkId) {
    const data = { orderCode, reference, amount, paymentLinkId, currency: 'VND', code: '00', desc: 'fixture', accountNumber: null };
    return { code: '00', desc: 'fixture', success: true, data, signature: sign(data) };
  }

  return {
    orders, transfer, payload, checked,
    async start() {
      await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
      process.env.PAYOS_TEST_ENDPOINT = 'http://127.0.0.1:' + server.address().port;
      process.env.PAYOS_CLIENT_ID = clientId;
      process.env.PAYOS_API_KEY = apiKey;
      process.env.PAYOS_CHECKSUM_KEY = checksum;
    },
    async stop() {
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    },
  };
}

module.exports = { fixture };
