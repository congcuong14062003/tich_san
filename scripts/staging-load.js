import http from 'k6/http';
import { check, sleep } from 'k6';
import crypto from 'k6/crypto';
import { Counter, Rate } from 'k6/metrics';
const fixture = JSON.parse(open(__ENV.FIXTURE_FILE || '/fixtures/fixtures.json'));
const base = __ENV.BASE_URL || 'https://host.docker.internal:8443';
const committed = new Counter('committed_transfers');
const retries = new Counter('duplicate_submissions');
const isolation = new Counter('isolation_denials');
const webPages = new Counter('web_page_requests');
const serverErrors = new Rate('server_errors');
export const options = {
  insecureSkipTLSVerify: false,
  scenarios: {
    readers: { executor: 'ramping-arrival-rate', exec: 'read', startRate: 5, timeUnit: '1s',
      preAllocatedVUs: 50, maxVUs: 100, gracefulStop: '15s',
      stages: [{ duration: '30s', target: 25 }, { duration: '60s', target: 50 },
        { duration: '60s', target: 75 }, { duration: '30s', target: 0 }] },
    writer: { executor: 'per-vu-iterations', exec: 'write', vus: 1, iterations: 20, startTime: '65s', maxDuration: '100s' },
  },
  thresholds: {
    http_req_failed: ['rate==0'], server_errors: ['rate==0'], checks: ['rate==1'],
    'http_req_duration{operation:read}': ['p(95)<1000', 'p(99)<2000'],
    'http_req_duration{operation:write}': ['p(95)<2000'],
    'http_req_duration{operation:web}': ['p(95)<1500', 'p(99)<3000'],
    web_page_requests: ['count>0'],
    dropped_iterations: ['count==0'], committed_transfers: ['count==20'], duplicate_submissions: ['count==20'],
  },
  summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};
function params(actor, operation, expected = 200) {
  return { headers: { Authorization: 'Bearer ' + actor.token, 'Content-Type': 'application/json' },
    tags: { operation }, responseCallback: http.expectedStatuses(expected), timeout: '10s' };
}
export function read() {
  const choice = Math.floor(Math.random() * 100), owner = fixture.owner;
  if (choice < 10) {
    const response = http.get(base + '/auth/login', { tags: { operation: 'web' }, timeout: '10s' });
    serverErrors.add(response.status >= 500 || response.status === 0);
    if (check(response, {
      'web HTML responds through TLS': result => result.status === 200 && (result.headers['Content-Type'] || '').includes('text/html'),
      'web HSTS present': result => !!result.headers['Strict-Transport-Security'],
    })) webPages.add(1);
    return;
  }
  const denied = choice >= 90;
  const paths = ['/dashboard', '/wallets', '/transactions?limit=25', '/sync'];
  const suffix = denied ? '/wallets' : paths[choice < 45 ? 0 : choice < 70 ? 1 : choice < 80 ? 2 : 3];
  const response = http.get(base + '/api/v1/workspaces/' + owner.workspaceId + suffix,
    params(denied ? fixture.other : owner, 'read', denied ? 404 : 200));
  serverErrors.add(response.status >= 500 || response.status === 0);
  const valid = check(response, {
    'expected status through TLS': result => result.status === (denied ? 404 : 200),
    'request id present': result => /^[a-f0-9-]{36}$/.test(result.headers['X-Request-Id'] || ''),
    'response is not cached': result => result.headers['Cache-Control'] === 'no-store',
  });
  if (denied && valid) isolation.add(1);
}
function uuid() {
  const bytes = new Uint8Array(crypto.randomBytes(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, byte => ('0' + byte.toString(16)).slice(-2)).join('');
  return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16) + '-' + hex.slice(16, 20) + '-' + hex.slice(20);
}
export function write() {
  const owner = fixture.owner, requestId = uuid();
  const body = JSON.stringify({ action: 'CREATE', requestId, movement: {
    requestId, kind: 'TRANSFER', walletId: owner.source.id, destinationWalletId: owner.target.id,
    amountMinor: '1000', occurredOn: fixture.today,
  } });
  const url = base + '/api/v1/workspaces/' + owner.workspaceId + '/sync/transactions';
  const first = http.post(url, body, params(owner, 'write'));
  const retry = http.post(url, body, params(owner, 'write'));
  serverErrors.add(first.status >= 500 || first.status === 0);
  serverErrors.add(retry.status >= 500 || retry.status === 0);
  const firstId = first.status === 200 ? first.json('transactionId') : null;
  const valid = check(first, {
    'transfer commits once': result => result.status === 200 && !!firstId,
    'retry returns same transaction': () => retry.status === 200 && retry.json('transactionId') === firstId,
  });
  if (valid) { committed.add(1); retries.add(1); }
  sleep(3);
}
export function handleSummary(data) {
  return { '/results/load-summary.json': JSON.stringify(data, null, 2) };
}
