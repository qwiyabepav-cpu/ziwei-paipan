import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { generateChart } from '../lib/ziwei/algorithm';
import { BRANCHES, MAIN_STAR_BRIGHTNESS_ROWS, SUPPORT_STAR_BRIGHTNESS_ROWS } from '../lib/ziwei/constants';
import type { BrightnessRaw } from '../lib/ziwei/types';

interface TextbookCase {
  id: string;
  year?: number;
  month?: number;
  day?: number;
  hour?: string;
  gender?: 'male' | 'female';
  skip?: boolean;
}

const HOUR_BRANCH: Record<string, number> = Object.fromEntries(
  [...'子丑寅卯辰巳午未申酉戌亥'].map((char, index) => [char, index]),
);

const root = path.join(__dirname, 'fixtures');
const cases: TextbookCase[] = JSON.parse(fs.readFileSync(path.join(root, 'textbook-cases.json'), 'utf8'));
const expectedByCase: Record<string, Record<string, Record<string, BrightnessRaw>>> =
  JSON.parse(fs.readFileSync(path.join(root, 'textbook-brightness.json'), 'utf8'));

test('主星亮度表为完整的 14 × 12，且所有格都有盘面依据', () => {
  assert.equal(Object.keys(MAIN_STAR_BRIGHTNESS_ROWS).length, 14);
  for (const [star, row] of Object.entries(MAIN_STAR_BRIGHTNESS_ROWS)) {
    assert.equal(row.length, 12, star);
    assert.ok(row.every(value => value !== null), `${star} 应有 12 格盘面值`);
  }
});

test('辅星/煞星亮度表为完整的 14 × 12，未覆盖格保持 null', () => {
  assert.equal(Object.keys(SUPPORT_STAR_BRIGHTNESS_ROWS).length, 14);
  for (const [star, row] of Object.entries(SUPPORT_STAR_BRIGHTNESS_ROWS)) {
    assert.equal(row.length, 12, star);
  }
  assert.ok(SUPPORT_STAR_BRIGHTNESS_ROWS['左辅'].every(value => value === null));
  assert.ok(SUPPORT_STAR_BRIGHTNESS_ROWS['右弼'].every(value => value === null));
  assert.ok(SUPPORT_STAR_BRIGHTNESS_ROWS['禄存'].every(value => value === null));
});

for (const testCase of cases) {
  if (testCase.skip) continue;
  test(`${testCase.id}：盘面亮度逐格一致`, () => {
    const chart = generateChart({
      year: testCase.year!,
      month: testCase.month!,
      day: testCase.day!,
      hour: HOUR_BRANCH[testCase.hour!],
      gender: testCase.gender!,
    });

    const expected: Record<string, Record<string, BrightnessRaw>> = expectedByCase[testCase.id];
    assert.ok(expected, `${testCase.id} 缺少亮度 fixture`);

    for (const [branchName, stars] of Object.entries(expected)) {
      const branch = BRANCHES.indexOf(branchName as typeof BRANCHES[number]);
      const palace = chart.palaces.find(candidate => candidate.branch === branch)!;
      assert.ok(palace, `${testCase.id} ${branchName} 宫`);
      for (const [starName, raw] of Object.entries(stars)) {
        const star = palace.stars.find((candidate) => candidate.name === starName);
        assert.ok(star, `${testCase.id} ${branchName} ${starName} 落宫`);
        assert.equal(star!.brightnessRaw, raw, `${testCase.id} ${branchName} ${starName}`);
        assert.equal(
          star!.brightness,
          raw === '庙' || raw === '旺' ? 'bright' : raw === '平' || raw === '闲' ? 'normal' : 'dim',
          `${testCase.id} ${branchName} ${starName} 三档映射`,
        );
      }
    }
  });
}

test('盘面未印亮度的格子不输出 brightnessRaw 或 brightness', () => {
  const chart = generateChart({ year: 1923, month: 1, day: 15, hour: 1, gender: 'male' });
  const leftFu = chart.palaces.flatMap(palace => palace.stars).find(star => star.name === '左辅');
  const luCun = chart.palaces.flatMap(palace => palace.stars).find(star => star.name === '禄存');
  assert.ok(leftFu);
  assert.ok(luCun);
  assert.equal(leftFu!.brightnessRaw, undefined);
  assert.equal(leftFu!.brightness, undefined);
  assert.equal(luCun!.brightnessRaw, undefined);
  assert.equal(luCun!.brightness, undefined);
});
