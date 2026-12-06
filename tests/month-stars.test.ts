import test from 'node:test';
import assert from 'node:assert/strict';
import { generateChart, getMonthStarPositions } from '../lib/ziwei/algorithm';
import { BRANCHES, MONTH_STAR_NAMES } from '../lib/ziwei/constants';

// ─────────────────────────────────────────────────────────────
// 期望值逐格抄自《天纪·天机道》书页15《安月系诸星表》
// （PDF 物理页 19，300dpi 渲染后逐格核对）。
// 表头十二列依次为正月、二月……十二月，每列给出五颗星所落地支。
// 闰月生人作下月论。
// ─────────────────────────────────────────────────────────────
const TEXTBOOK_MONTH_STARS: string[][] = [
  // 正月
  ['酉', '丑', '巳', '戌', '寅'],
  // 二月
  ['戌', '寅', '申', '巳', '子'],
  // 三月
  ['亥', '卯', '寅', '辰', '戌'],
  // 四月
  ['子', '辰', '亥', '寅', '申'],
  // 五月
  ['丑', '巳', '巳', '未', '午'],
  // 六月
  ['寅', '午', '申', '卯', '辰'],
  // 七月
  ['卯', '未', '寅', '亥', '寅'],
  // 八月
  ['辰', '申', '亥', '未', '子'],
  // 九月
  ['巳', '酉', '巳', '寅', '戌'],
  // 十月
  ['午', '戌', '申', '午', '申'],
  // 十一月
  ['未', '亥', '寅', '戌', '午'],
  // 十二月
  ['申', '子', '亥', '寅', '辰'],
];

// 各农历月十五的公历日期（2024 农历年，十二月对应 2025-01-14）。
const MONTH_FIFTEENTH_SOLAR: Array<[number, number, number]> = [
  [2024, 2, 24], [2024, 3, 24], [2024, 4, 23], [2024, 5, 22],
  [2024, 6, 20], [2024, 7, 20], [2024, 8, 18], [2024, 9, 17],
  [2024, 10, 17], [2024, 11, 15], [2024, 12, 15], [2025, 1, 14],
];

function chartMonthStarBranches(year: number, month: number, day: number): Record<string, number> {
  const chart = generateChart({ year, month, day, hour: 0, gender: 'male' });
  const result: Record<string, number> = {};
  for (const palace of chart.palaces) {
    for (const star of palace.stars) {
      if ((MONTH_STAR_NAMES as readonly string[]).includes(star.name)) {
        result[star.name] = palace.branch;
      }
    }
  }
  return result;
}

test('教材书页15 月系诸星表：12 月 × 5 星 = 60 格逐格一致', () => {
  let cells = 0;
  for (let index = 0; index < 12; index++) {
    const [year, month, day] = MONTH_FIFTEENTH_SOLAR[index];
    const chart = generateChart({ year, month, day, hour: 0, gender: 'male' });
    assert.equal(chart.lunarInfo.lunarMonth, index + 1, `公历 ${year}-${month}-${day} 应为农历${index + 1}月`);

    const actual = chartMonthStarBranches(year, month, day);
    MONTH_STAR_NAMES.forEach((star, starIndex) => {
      const expectedBranch = BRANCHES.indexOf(TEXTBOOK_MONTH_STARS[index][starIndex]);
      assert.equal(
        actual[star],
        expectedBranch,
        `农历${index + 1}月 ${star} 应在${TEXTBOOK_MONTH_STARS[index][starIndex]}宫`
      );
      cells++;
    });
  }
  assert.equal(cells, 60);
});

test('月系诸星按宫落星且标记为 minor', () => {
  const chart = generateChart({ year: 2024, month: 2, day: 24, hour: 0, gender: 'male' });
  const monthStars = chart.palaces.flatMap(p =>
    p.stars.filter(s => (MONTH_STAR_NAMES as readonly string[]).includes(s.name))
      .map(s => ({ name: s.name, type: s.type, branch: p.branch }))
  );
  assert.equal(monthStars.length, 5);
  for (const star of monthStars) {
    assert.equal(star.type, 'minor', `${star.name} 应为 minor`);
  }
  assert.deepEqual(
    monthStars.map(s => s.name).sort(),
    [...MONTH_STAR_NAMES].sort()
  );
});

test('闰月作下月：闰六月月系杂曜与七月一致', () => {
  // 2025 闰六月十五、七月十五
  const leap = generateChart({ year: 2025, month: 8, day: 8, hour: 6, gender: 'male' });
  const july = generateChart({ year: 2025, month: 8, day: 23, hour: 6, gender: 'male' });
  assert.deepEqual([leap.lunarInfo.isLeapMonth, leap.lunarInfo.lunarMonth], [true, 6]);
  assert.deepEqual([july.lunarInfo.isLeapMonth, july.lunarInfo.lunarMonth], [false, 7]);

  const monthStarsOf = (chart: typeof leap) => Object.fromEntries(
    chart.palaces.flatMap(p =>
      p.stars.filter(s => (MONTH_STAR_NAMES as readonly string[]).includes(s.name))
        .map(s => [s.name, p.branch])
    )
  );
  assert.deepEqual(monthStarsOf(leap), monthStarsOf(july));
});

test('getMonthStarPositions：逐月与教材表一致，非法月份抛错', () => {
  for (let lunarMonth = 1; lunarMonth <= 12; lunarMonth++) {
    const positions = getMonthStarPositions(lunarMonth);
    MONTH_STAR_NAMES.forEach((star, starIndex) => {
      assert.equal(
        positions[star],
        BRANCHES.indexOf(TEXTBOOK_MONTH_STARS[lunarMonth - 1][starIndex]),
        `农历${lunarMonth}月 ${star}`
      );
    });
  }
  assert.throws(() => getMonthStarPositions(0), /农历月份须为1至12/);
  assert.throws(() => getMonthStarPositions(13), /农历月份须为1至12/);
});
