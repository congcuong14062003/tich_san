import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromMinor, money, toMinor } from '../src/money.ts';

test('Displays exact minor units for all currencies without platform-specific Intl methods', () => {
  assert.equal(money('900719925474099123', 'VND'), '900.719.925.474.099.123 ₫');
  assert.equal(money('-12', 'USD'), '−0,12 $');
  assert.equal(money('123456', 'EUR'), '1.234,56 €');
  assert.equal(money('3000', 'JPY'), '3.000 ¥');
  assert.equal(toMinor(fromMinor('999999999999999', 'USD'), 'USD'), '999999999999999');
  assert.throws(() => toMinor('1,25', 'VND'), /hợp lệ/);
});
