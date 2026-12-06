import test from 'node:test';
import assert from 'node:assert/strict';
import { generateChart, getBranchStarAPositions } from '../lib/ziwei/algorithm';
import { BRANCHES, BRANCH_STAR_A_NAMES } from '../lib/ziwei/constants';

// 期望值逐格抄自《天纪·天机道》书页16《安支系诸星表》
// （PDF 物理页 20，300dpi 渲染后逐格核对）。
// 十二列依次为子、丑、寅……亥年；每列按下方星名顺序给出落宫。
const TEXTBOOK_BRANCH_STARS: string[][] = [
  // 子年
  ['卯', '酉', '寅', '戌', '戌', '午', '午'],
  // 丑年
  ['寅', '申', '寅', '戌', '酉', '巳', '未'],
  // 寅年
  ['丑', '未', '巳', '丑', '申', '辰', '申'],
  // 卯年
  ['子', '午', '巳', '丑', '未', '卯', '酉'],
  // 辰年
  ['亥', '巳', '巳', '丑', '午', '寅', '戌'],
  // 巳年
  ['戌', '辰', '申', '辰', '巳', '丑', '亥'],
  // 午年
  ['酉', '卯', '申', '辰', '辰', '子', '子'],
  // 未年
  ['申', '寅', '申', '辰', '卯', '亥', '丑'],
  // 申年
  ['未', '丑', '亥', '未', '寅', '戌', '寅'],
  // 酉年
  ['午', '子', '亥', '未', '丑', '酉', '卯'],
  // 戌年
  ['巳', '亥', '亥', '未', '子', '申', '辰'],
  // 亥年
  ['辰', '戌', '寅', '戌', '亥', '未', '巳'],
];

function chartBranchStarBranches(chart: ReturnType<typeof generateChart>): Record<string, number> {
  const result: Record<string, number> = {};
  for (const palace of chart.palaces) {
    for (const star of palace.stars) {
      if ((BRANCH_STAR_A_NAMES as readonly string[]).includes(star.name)) {
        result[star.name] = palace.branch;
      }
    }
  }
  return result;
}

test('教材书页16 支系A诸星表：12 年支 × 7 星 = 84 格逐格一致', () => {
  let cells = 0;
  for (let yearBranch = 0; yearBranch < 12; yearBranch++) {
    const positions = getBranchStarAPositions(yearBranch);
    BRANCH_STAR_A_NAMES.forEach((star, starIndex) => {
      const expectedBranch = BRANCHES.indexOf(TEXTBOOK_BRANCH_STARS[yearBranch][starIndex]);
      assert.equal(
        positions[star],
        expectedBranch,
        `${BRANCHES[yearBranch]}年 ${star} 应在${TEXTBOOK_BRANCH_STARS[yearBranch][starIndex]}宫`
      );
      cells++;
    });
  }
  assert.equal(cells, 84);
});

test('generateChart：12 个生年支的七颗支系A星实际落宫与教材一致', () => {
  // 2024 甲辰至 2035 乙卯，覆盖十二地支各一次。
  let cells = 0;
  for (let year = 2024; year < 2036; year++) {
    const chart = generateChart({ year, month: 7, day: 1, hour: 0, gender: 'male' });
    const yearBranch = chart.lunarInfo.yearBranch;
    const actual = chartBranchStarBranches(chart);
    assert.equal(Object.keys(actual).length, BRANCH_STAR_A_NAMES.length, `${year} 年应恰有七颗支系A星`);
    BRANCH_STAR_A_NAMES.forEach((star, starIndex) => {
      assert.equal(
        actual[star],
        BRANCHES.indexOf(TEXTBOOK_BRANCH_STARS[yearBranch][starIndex]),
        `${BRANCHES[yearBranch]}年 ${star}`
      );
      cells++;
    });
  }
  assert.equal(cells, 84);
});

test('支系A七颗星按宫落星且标记为 minor', () => {
  const chart = generateChart({ year: 2024, month: 7, day: 1, hour: 0, gender: 'male' });
  const stars = chart.palaces.flatMap(p =>
    p.stars.filter(s => (BRANCH_STAR_A_NAMES as readonly string[]).includes(s.name))
      .map(s => ({ name: s.name, type: s.type })),
  );
  assert.equal(stars.length, BRANCH_STAR_A_NAMES.length);
  for (const star of stars) {
    assert.equal(star.type, 'minor', `${star.name} 应为 minor`);
  }
  assert.deepEqual(stars.map(s => s.name).sort(), [...BRANCH_STAR_A_NAMES].sort());
});

test('支系A按年支安星，不随月份、日期、时辰变化', () => {
  const first = generateChart({ year: 2024, month: 3, day: 10, hour: 0, gender: 'male' });
  const second = generateChart({ year: 2024, month: 9, day: 20, hour: 11, gender: 'female' });
  assert.equal(first.lunarInfo.yearBranch, second.lunarInfo.yearBranch);
  assert.deepEqual(chartBranchStarBranches(first), chartBranchStarBranches(second));
});

test('getBranchStarAPositions：非法年支抛错', () => {
  assert.throws(() => getBranchStarAPositions(-1), /生年支须为0至11/);
  assert.throws(() => getBranchStarAPositions(12), /生年支须为0至11/);
  assert.throws(() => getBranchStarAPositions(1.5), /生年支须为0至11/);
});
