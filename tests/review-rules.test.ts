import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateChart, getCurrentAge, getCurrentDaXianIndex, getLunarInfo,
} from '../lib/ziwei/algorithm';
import { STEMS, BRANCHES, DAY_STAR_NAMES } from '../lib/ziwei/constants';

const YIN_STEMS = [2, 4, 6, 8, 0];

test('五虎遁：10 年干 × 12 宫共 120 格与教材书页12一致', () => {
  let cells = 0;
  for (let yearStem = 0; yearStem < 10; yearStem++) {
    const year = 2024 + yearStem; // 甲辰至癸亥，十种年干各出现一次
    for (let day = 1; day <= 10; day++) {
      const lunar = getLunarInfo(year, 3, day);
      if (lunar.lunarYear !== year || lunar.yearStem !== yearStem) continue;
      const chart = generateChart({ year, month: 3, day, hour: 0, gender: 'male' });
      for (const palace of chart.palaces) {
        const expected = (YIN_STEMS[yearStem % 5] + (palace.branch - 2 + 12) % 12) % 10;
        assert.equal(palace.stem, expected, `${STEMS[yearStem]}年${BRANCHES[palace.branch]}宫`);
        cells++;
      }
      break;
    }
  }
  assert.equal(cells, 120);
});

test('虚岁：同一出生农历年跨春节加一岁，不按周岁', () => {
  const eve = new Date(2025, 0, 28);
  const newYear = new Date(2025, 0, 29); // 农历乙巳年正月初一
  assert.equal(getLunarInfo(2025, 1, 28).lunarYear, 2024);
  assert.equal(getLunarInfo(2025, 1, 29).lunarYear, 2025);
  assert.equal(getCurrentAge(2024, eve), 1);
  assert.equal(getCurrentAge(2024, newYear), 2);
  assert.equal(getCurrentAge(2023, eve), 2);
  assert.equal(getCurrentAge(2023, newYear), 3);
  assert.equal(getCurrentAge(2025, newYear), 1);
});

test('大限：起运前显式童限，首限起止边界正确', () => {
  const chart = generateChart({ year: 2024, month: 6, day: 1, hour: 0, gender: 'male' });
  const start = chart.daXians[0].startAge;
  assert.equal(getCurrentDaXianIndex(start - 1, chart.daXians), -1);
  assert.equal(getCurrentDaXianIndex(start, chart.daXians), 0);
  assert.equal(getCurrentDaXianIndex(chart.daXians[0].endAge, chart.daXians), 0);
  assert.equal(getCurrentDaXianIndex(chart.daXians[0].endAge + 1, chart.daXians), 1);
});

test('闰月整月作下月：闰六月十五与十六同一路径', () => {
  const day15 = generateChart({ year: 2025, month: 8, day: 8, hour: 6, gender: 'male' });
  const day16 = generateChart({ year: 2025, month: 8, day: 9, hour: 6, gender: 'male' });
  assert.deepEqual([day15.lunarInfo.isLeapMonth, day15.lunarInfo.lunarDay], [true, 15]);
  assert.deepEqual([day16.lunarInfo.isLeapMonth, day16.lunarInfo.lunarDay], [true, 16]);
  const july = generateChart({ year: 2025, month: 8, day: 23, hour: 6, gender: 'male' });
  assert.equal(july.lunarInfo.lunarMonth, 7);
  assert.equal(july.lunarInfo.lunarDay, 1);
  for (const leap of [day15, day16]) {
    assert.equal(leap.mingGongBranch, july.mingGongBranch);
    assert.equal(leap.shenGongBranch, july.shenGongBranch);
    assert.deepEqual(leap.palaces.map(p => p.stem), july.palaces.map(p => p.stem));
    // 日系杂曜按本生日安星，闰月与下月同日亦须随日数变化，不能作为月系同路径断言。
    const support = (chart: typeof leap) => Object.fromEntries(chart.palaces.flatMap(p =>
      p.stars
        .filter(s => s.type !== 'major' && !(DAY_STAR_NAMES as readonly string[]).includes(s.name))
        .map(s => [s.name, p.branch])));
    assert.deepEqual(support(leap), support(july));
  }
});
