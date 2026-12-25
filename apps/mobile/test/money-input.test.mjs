import assert from 'node:assert/strict';
import {test} from 'node:test';
import {editMoneyInput,formatMoneyInput,normalizeMoneyInput,moneyInputCaret} from '@tichsan/utils';
import {toMinor} from '../src/money.ts';

test('groups typed money incrementally, supports paste, deletion and negative credit balances',()=>{
 let value='';
 for(const digit of '123456789')value=editMoneyInput(value,value+digit,'VND');
 assert.equal(value,'123.456.789');
 assert.equal(formatMoneyInput('1000000'),'1.000.000');
 assert.equal(formatMoneyInput('1.000.000'),'1.000.000');
 assert.equal(editMoneyInput('1.000.000','1.000.00','VND'),'100.000');
 assert.equal(editMoneyInput('1.000','','VND'),'');
 assert.equal(formatMoneyInput('-1000000'),'-1.000.000');
 assert.equal(formatMoneyInput('-'),'-');
 assert.equal(formatMoneyInput('1000000.00'),'1000000,00');
 assert.throws(()=>toMinor(formatMoneyInput('1000000.00'),'VND'));
 assert.equal(formatMoneyInput('1.234.56'),'1.234.56');
 assert.throws(()=>toMinor(formatMoneyInput('1.234.56'),'VND'));
 assert.equal(formatMoneyInput('999999999999999'),'999.999.999.999.999');
});
test('keeps API minor units exact for grouped money and Vietnamese expressions',()=>{
 assert.equal(toMinor('1.000.000','VND'),'1000000');
 assert.equal(toMinor('999.999.999.999.999','VND'),'999999999999999');
 assert.equal(toMinor('3.000','JPY'),'3000');
 assert.equal(toMinor('1.234,56','USD'),'123456');
 assert.equal(toMinor('9.999.999.999.999,99','EUR'),'999999999999999');
 assert.equal(toMinor('1.000.000 + 200k','VND'),'1200000');
 assert.equal(toMinor('1,5tr - 250k','VND'),'1250000');
 assert.equal(toMinor('1.000k','VND'),'1000000');
 assert.equal(formatMoneyInput('30k + 15k'),'30k + 15k');
 assert.equal(formatMoneyInput('1,5tr'),'1,5tr');
 assert.equal(normalizeMoneyInput('1.234.56'),'1.234.56');
 assert.throws(()=>toMinor('1.234.56','VND'));
});
test('foreign currency keeps comma decimals and deleting a grouping digit never becomes a decimal',()=>{
 assert.equal(formatMoneyInput('1234567,89','USD'),'1.234.567,89');
 assert.equal(formatMoneyInput('12.34','EUR'),'12,34');
 assert.equal(editMoneyInput('12','12.','USD'),'12,');
 assert.equal(editMoneyInput('1.234','1.23','USD'),'123');
 assert.equal(editMoneyInput('1.234','1.2345','USD'),'12.345');
 assert.equal(formatMoneyInput('12.3456','USD'),'12,3456');
 assert.throws(()=>toMinor(formatMoneyInput('12.3456','USD'),'USD'));
 assert.equal(editMoneyInput('1.234','1.234.','USD'),'1.234,');
});
test('caret tracks the same digits after formatting and when editing inside the amount',()=>{
 assert.equal(moneyInputCaret('1000',4,'1.000'),5);
 assert.equal(moneyInputCaret('19000',2,'19.000'),2);
 assert.equal(moneyInputCaret('1234',1,'1.234'),1);
 assert.equal(moneyInputCaret('12.',3,'12,'),3);
 assert.equal(moneyInputCaret('45k',2,'45k'),2);
});
