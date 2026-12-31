import {test} from 'node:test';
import assert from 'node:assert/strict';
import {dialValue,dialPoint,validClock,twoDigits,localToday} from '../src/timeDial.ts';

test('все 24 часа соответствуют внутреннему и внешнему кольцу',()=>{
  for(let n=0;n<24;n++){
    const p=dialPoint(n,12,n>=1&&n<=12?29:42);
    assert.equal(dialValue((p.x-50)/100,(p.y-50)/100,'hours'),n);
  }
});
test('циферблат выбирает каждую из 60 минут, а не только кратные пяти',()=>{
  for(let n=0;n<60;n++){
    const p=dialPoint(n,60,42);
    assert.equal(dialValue((p.x-50)/100,(p.y-50)/100,'minutes'),n);
  }
});
test('ручной ввод сохраняет формат HH:mm и проверяет диапазон',()=>{
  assert.equal(validClock('00','00'),true);
  assert.equal(validClock('23','59'),true);
  for(const [h,m] of [['24','00'],['12','60'],['','3'],['-1','1'],['a','10']])assert.equal(validClock(h,m),false);
  assert.equal(twoDigits(7),'07');
  assert.equal(localToday(new Date(2026,11,30,23,59)),'2026-12-30');
});
