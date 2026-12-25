import assert from 'node:assert/strict';
import { fireProjection } from '../src/advanced/fire';
import { createHmac, randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { TOTP } from 'otpauth';
import { decryptSecret, digest, encryptSecret, hashPassword, newTotpSecret, randomToken, totpStep, validToken, verifyPassword } from '../src/crypto';
import { assertWalletBalance, currentDay, dateKey, parseDay, valuationState } from '../src/finance/money';
import { addMonths, annualized, compound, loanSchedule, presentValue, quantityOf, quotedValue, roundedShare, schedule, timeWeighted, unitsOf, xirr } from '../src/planning/calculation';
import { hostedCheckout, payosSignature, providerTime, validPayosSignature } from '../src/billing/payos';
import { addBillingMonths, subscriptionTerms } from '../src/billing/periods';
import { csvCell } from '../src/billing/csv';

test('passwords use individually salted Argon2id hashes', async () => {
  const first = await hashPassword('matching test password');
  const second = await hashPassword('matching test password');
  assert.match(first, /^\$argon2id\$/);
  assert.notEqual(first, second);
  assert.equal(await verifyPassword(first, 'matching test password'), true);
  assert.equal(await verifyPassword(first, 'incorrect test password'), false);
});

test('tokens carry 256 bits and the stored digest is separate', () => {
  const token = randomToken();
  assert.equal(Buffer.from(token, 'base64url').length, 32);
  assert.equal(validToken(token), true);
  assert.equal(validToken(token + 'x'), false);
  assert.match(digest(token), /^[0-9a-f]{64}$/);
});

test('encrypted TOTP secrets bind to the account and use random IVs', () => {
  const key = randomBytes(32);
  const secret = newTotpSecret();
  const encrypted = encryptSecret(secret, key, 'account-a');
  assert.notEqual(encrypted, encryptSecret(secret, key, 'account-a'));
  assert.equal(decryptSecret(encrypted, key, 'account-a'), secret);
  assert.throws(() => decryptSecret(encrypted, key, 'account-b'));
});

test('authenticator validation derives the expected time step', () => {
  const timestamp = 1797000000000;
  const secret = newTotpSecret();
  const otp = new TOTP({ secret });
  assert.equal(totpStep(secret, otp.generate({ timestamp }), timestamp), BigInt(timestamp / 30000));
  assert.equal(totpStep(secret, 'invalid', timestamp), null);
});

test('finance dates use the Vietnam calendar and reject normalized invalid days', () => {
  assert.equal(dateKey(currentDay(new Date('2026-02-28T16:59:59Z'))), '2026-02-28');
  assert.equal(dateKey(currentDay(new Date('2026-02-28T17:00:00Z'))), '2026-03-01');
  assert.throws(() => parseDay('2026-02-29'));
  assert.equal(dateKey(parseDay('2028-02-29')), '2028-02-29');
  assert.equal(valuationState(parseDay('2026-01-01'), parseDay('2026-01-31')), 'CURRENT');
  assert.equal(valuationState(parseDay('2026-01-01'), parseDay('2026-02-01')), 'STALE');
});

test('wallet balance checks preserve bigint precision and credit balance signs', () => {
  assert.doesNotThrow(() => assertWalletBalance(9_000_000_000_000_000_000n, false));
  assert.throws(() => assertWalletBalance(9_000_000_000_000_000_001n, false));
  assert.throws(() => assertWalletBalance(-1n, false));
  assert.doesNotThrow(() => assertWalletBalance(-1n, true));
  assert.throws(() => assertWalletBalance(1n, true));
});

test('compound uses effective annual growth, deposit timing and unchanged purchasing power at equal rates', () => {
  const options = { initialMinor: 1000n, periodicMinor: 100n, periods: 2, perYear: 1, annualBps: 1000, inflationBps: 0 };
  assert.equal(compound(options).futureMinor, 1420n);
  assert.equal(compound({ ...options, timing: 'START' }).futureMinor, 1441n);
  assert.equal(compound({ ...options, periodicMinor: 0n, inflationBps: 1000 }).realMinor, 1000n);
  assert.equal(compound({ ...options, annualBps: 0 }, 1200n).reachedPeriod, 2);
  assert.equal(compound({ ...options, annualBps: -1000, periodicMinor: 0n }).futureMinor, 810n);
  assert.equal(presentValue(1210n, 1000, 24), 1000n);
});

test('trade math rounds partial lots without losing units or cents', () => {
  assert.equal(quantityOf(unitsOf('7.12345678')), '7.12345678');
  assert.equal(quotedValue(unitsOf('0.01'), '150.5'), 2n);
  assert.equal(roundedShare(1001n, 1n, 2n), 501n);
  assert.equal(roundedShare(500n, 1n, 1n), 500n);
});

test('performance math rejects ambiguous sequences and links valid subperiod returns', () => {
  assert.equal(annualized(1000n, 1100n, 365), '1000');
  assert.equal(xirr([{ day: parseDay('2025-01-01'), amount: -1000n }, { day: parseDay('2026-01-01'), amount: 1100n }]), '1000');
  assert.equal(xirr([
    { day: parseDay('2024-01-01'), amount: -1000n }, { day: parseDay('2025-01-01'), amount: 100n },
    { day: parseDay('2026-01-01'), amount: -50n }, { day: parseDay('2026-12-01'), amount: 1200n },
  ]), null);
  assert.equal(timeWeighted([{ start: 1000n, end: 1100n }, { start: 1500n, end: 1350n }]), '-100');
});

test('loan repayment and period calendar reconcile exact minor units', () => {
  const loan = loanSchedule(1000n, 0, 3);
  assert.deepEqual(loan.rows.map(row => row.paymentMinor), [333n, 333n, 334n]);
  assert.equal(loan.rows.at(-1)?.remainingMinor, 0n);
  assert.equal(dateKey(addMonths(parseDay('2026-01-31'), 1)), '2026-02-28');
  assert.deepEqual(schedule(parseDay('2026-01-31'), parseDay('2026-03-31'), 'MONTHLY').dates,
    ['2026-01-31', '2026-02-28', '2026-03-31']);
});

test('PayOS canonical signatures use ordered fields and reject changes', () => {
  const key = 'phase4-fixture-checksum';
  const input = { returnUrl: 'https://tichsan.example/billing', amount: 49000, orderCode: 42 };
  const signature = payosSignature(input, key);
  assert.equal(signature, createHmac('sha256', key).update('amount=49000&orderCode=42&returnUrl=https://tichsan.example/billing').digest('hex'));
  assert.ok(validPayosSignature(input, signature, key));
  assert.ok(!validPayosSignature({ ...input, amount: 1 }, signature, key));
  assert.ok(!validPayosSignature(input, 'abc', key));
  assert.equal(providerTime('2026-02-28 07:15:00')?.toISOString(), '2026-02-28T00:15:00.000Z');
  assert.equal(providerTime('2026-02-30 07:15:00'), null);
});

test('hosted checkout only returns known PayOS paths', () => {
  const id = '124c33293c43417ab7879e14c8d9eb18';
  const hosted = 'https://pay.payos.vn/web/' + id;
  assert.equal(hostedCheckout(hosted, id), hosted);
  assert.throws(() => hostedCheckout('https://pay.payos.vn.evil.test/web/' + id, id));
  assert.throws(() => hostedCheckout('https://pay.payos.vn@evil.test/web/' + id, id));
  assert.throws(() => hostedCheckout(hosted + '?next=https://evil.test', id));
});

test('renewals extend prior terms while delayed reconciliation honors the purchase date', () => {
  const jan = new Date('2026-01-31T11:00:00+07:00');
  assert.equal(addBillingMonths(jan, 1).toISOString(), '2026-02-28T04:00:00.000Z');
  assert.equal(addBillingMonths(new Date('2024-02-29T08:00:00+07:00'), 12).toISOString(), '2025-02-28T01:00:00.000Z');
  const terms = subscriptionTerms([
    { id: 'renewal', orderCode: 2, paidAt: new Date('2026-02-01T00:00:00Z'), durationMonths: 1 },
    { id: 'first', orderCode: 1, paidAt: jan, durationMonths: 1 },
    { id: 'later', orderCode: 3, paidAt: new Date('2026-06-01T00:00:00Z'), durationMonths: 12 },
  ]);
  assert.equal(terms[0].startsAt.toISOString(), jan.toISOString());
  assert.equal(terms[1].startsAt.toISOString(), terms[0].endsAt.toISOString());
  assert.equal(terms[1].endsAt.toISOString(), '2026-03-28T04:00:00.000Z');
  assert.equal(terms[2].startsAt.toISOString(), '2026-06-01T00:00:00.000Z');
});

test('premium report escapes CSV cells including spreadsheet formula prefixes', () => {
  assert.equal(csvCell('a,b"c'), '"a,b""c"');
  assert.equal(csvCell('  =2+2'), '"\'  =2+2"');
  assert.equal(csvCell('@SUM(A1)'), '"\'@SUM(A1)"');
});

test('FIRE keeps real purchasing power, exact deposits and fractional withdrawal assumptions', async () => {
  const input = {
    currency: 'VND' as const, age: 30, retirementAge: 60, assetsMinor: '1000000000',
    monthlyIncomeMinor: '25000000', monthlyExpensesMinor: '15000000',
    annualBps: 500, inflationBps: 500, withdrawalBps: 400,
  };
  const samePurchasingPower = fireProjection(input);
  assert.equal(samePurchasingPower.projectedMinor, '4600000000');
  assert.equal(samePurchasingPower.targetMinor, '4500000000');
  assert.equal(samePurchasingPower.coastMinor, '4500000000');
  assert.equal(samePurchasingPower.reachedAge, 60);
  const depleted = fireProjection({ ...input, assetsMinor: '1', monthlyIncomeMinor: '0' });
  assert.equal(depleted.projectedMinor, '0');
  const fractional = fireProjection({ ...input, withdrawalBps: 333 });
  assert.equal(fractional.targetMinor, '5405405405');
  assert.throws(() => fireProjection({ ...input, retirementAge: 29 }));
});
test('manual Premium reservations extend paid renewals without inventing revenue or dropping paid months', () => {
  const first = { id: 'first', orderCode: 1, paidAt: new Date('2026-01-01T00:00:00Z'), durationMonths: 1 };
  const renewal = { id: 'second', orderCode: 2, paidAt: new Date('2026-01-20T00:00:00Z'), durationMonths: 1 };
  const reserved = { startsAt: new Date('2026-02-01T00:00:00Z'), endsAt: new Date('2026-02-08T00:00:00Z') };
  const terms = subscriptionTerms([first, renewal], [reserved]);
  assert.equal(terms[1].startsAt.toISOString(), reserved.endsAt.toISOString());
  assert.equal(terms[1].endsAt.toISOString(), '2026-03-08T00:00:00.000Z');
});
