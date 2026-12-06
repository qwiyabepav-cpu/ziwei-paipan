import test from 'node:test';
import assert from 'node:assert/strict';
import { generateChart, getLunarInfo } from '../lib/ziwei/algorithm';
import { formToBirthInfo } from '../lib/ziwei/share';
import type { BirthFormState } from '../components/BirthForm';

function formAt(clockHour: string, clockMinute: string): BirthFormState {
  return {
    name: '',
    year: '2024',
    month: '2',
    day: '9',
    clockHour,
    clockMinute,
    unknownTime: false,
    province: '',
    city: '',
    longitude: 120,
    trueSolar: false,
    gender: 'male',
  };
}

test('晚子时与早子时都归子时，isLateZi 区分 23:30 与 00:30', () => {
  const late = formToBirthInfo(formAt('23', '30'));
  const early = formToBirthInfo(formAt('0', '30'));

  assert.equal(late.hour, 0);
  assert.equal(late.isLateZi, true);
  assert.equal(early.hour, 0);
  assert.equal(early.isLateZi, false);
});

test('晚子时边界：23:00 起为晚子，24:00 即次日 00:00 为早子', () => {
  assert.equal(formToBirthInfo(formAt('23', '0')).isLateZi, true);
  assert.equal(formToBirthInfo(formAt('23', '59')).isLateZi, true);
  assert.equal(formToBirthInfo(formAt('0', '0')).isLateZi, false);
  assert.equal(formToBirthInfo(formAt('22', '59')).isLateZi, false);
});

test('晚子时农历日不推进，日柱口径仍按出生当日', () => {
  const expectedLunar = getLunarInfo(2024, 2, 9);
  const early = generateChart({
    year: 2024, month: 2, day: 9, hour: 0, isLateZi: false, gender: 'male',
  });
  const late = generateChart({
    year: 2024, month: 2, day: 9, hour: 0, isLateZi: true, gender: 'male',
  });

  assert.equal(expectedLunar.lunarDay, 30);
  assert.deepEqual(late.lunarInfo, expectedLunar);
  assert.deepEqual(late.lunarInfo, early.lunarInfo);
  assert.equal(late.birthInfo.isLateZi, true);
  assert.equal(early.birthInfo.isLateZi, false);
});
