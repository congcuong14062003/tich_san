const https = require('node:https');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { local, origin } = require('./staging.cjs');
async function client() {
  const ca = await fs.readFile(path.join(local, 'tls/ca.pem'));
  const agent = new https.Agent({ ca, keepAlive: true, maxSockets: 100 });
  function request(route, { method = 'GET', body, token, cookie, headers = {}, absolute } = {}) {
    const url = new URL(absolute || origin + '/api/v1' + route);
    return new Promise((resolve, reject) => {
      const payload = body === undefined ? undefined : JSON.stringify(body);
      const task = (url.protocol === 'https:' ? https : http).request(url, {
        method, agent: url.protocol === 'https:' ? agent : undefined, timeout: 15000,
        headers: { ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
          ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers },
      }, response => {
        let text = '';
        response.setEncoding('utf8');
        response.on('data', chunk => { text += chunk; });
        response.on('end', () => {
          let json;
          try { json = JSON.parse(text); } catch { /* HTML and empty replies are expected too. */ }
          resolve({ status: response.statusCode, headers: response.headers, text, json });
        });
        response.on('error', reject);
      });
      task.on('timeout', () => task.destroy(new Error('Staging request timed out')));
      task.on('error', reject);
      task.end(payload);
    });
  }
  return { request, ca, close: () => agent.destroy() };
}
module.exports = { client };
