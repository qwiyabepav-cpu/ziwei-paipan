import test from 'node:test';
import assert from 'node:assert/strict';
import { generateChart, getBranchStarBPositions } from '../lib/ziwei/algorithm';
import {
  BRANCHES,
  BRANCH_STAR_B_NAMES,
  BRANCH_STAR_B_DIRECT_NAMES,
  TIANCAI_PALACE_ORDER,
} from '../lib/ziwei/constants';

// 期望值逐格抄自《天纪·天机道》书页16《安支系诸星表》
// （PDF 物理页 20，300dpi 渲染后逐格核对）。
// 十二列依次为子、丑、寅……亥年；每列按直查六星顺序给出落宫。
const TEXTBOOK_BRANCH_STARS_B: string[][] = [
  // 子年
  ['辰', '戌', '申', '巳', '丑', '巳'],
  // 丑年
  ['巳', '酉', '酉', '丑', '寅', '午'],
  // 寅年
  ['午', '申', '戌', '酉', '卯', '未'],
  // 卯年
  ['未', '未', '巳', '巳', '辰', '申'],
  // 辰年
  ['申', '午', '午', '丑', '巳', '酉'],
  // 巳年
  ['酉', '巳', '未', '酉', '午', '戌'],
  // 午年
  ['戌', '辰', '寅', '巳', '未', '亥'],
  // 未年
  ['亥', '卯', '卯', '丑', '申', '子'],
  // 申年
  ['子', '寅', '辰', '酉', '酉', '丑'],
  // 酉年
  ['丑', '丑', '亥', '巳', '戌', '寅'],
  // 戌年
  ['寅', '子', '子', '丑', '亥', '卯'],
  // 亥年
  ['卯', '亥', '丑', '酉', '子', '辰'],
];

// 天才表自子年起依次为命宫、父母、福德、田宅、事业、友仆、迁移、
// 疾厄、财帛、子女、夫妻、兄弟（教材原文宫名）。
const TEXTBOOK_TIANCAI_PALACES = [
  '命宫', '父母宫', '福德宫', '田宅宫', '官禄宫', '交友宫',
  '迁移宫', '疾厄宫', '财帛宫', '子女宫', '夫妻宫', '兄弟宫',
] as const;

test('天才十二宫序常量与教材一致', () => {
  assert.deepEqual([...TIANCAI_PALACE_ORDER], [...TEXTBOOK_TIANCAI_PALACES]);
});

function chartBranchStars(chart: ReturnType<typeof generateChart>): Record<string, number> {
  const result: Record<string, number> = {};
  for (const palace of chart.palaces) {
    for (const star of palace.stars) {
      if ((BRANCH_STAR_B_NAMES as readonly string[]).includes(star.name)) {
        result[star.name] = palace.branch;
      }
    }
  }
  return result;
}

test('教材书页16 支系B直查六星：12 年支 × 6 星 = 72 格逐格一致', () => {
  let cells = 0;
  for (let yearBranch = 0; yearBranch < 12; yearBranch++) {
    const positions = getBranchStarBPositions(yearBranch, 0, 0);
    BRANCH_STAR_B_DIRECT_NAMES.forEach((star, starIndex) => {
      const expected = BRANCHES.indexOf(TEXTBOOK_BRANCH_STARS_B[yearBranch][starIndex]);
      assert.equal(
        positions[star],
        expected,
        `${BRANCHES[yearBranch]}年 ${star} 应在${TEXTBOOK_BRANCH_STARS_B[yearBranch][starIndex]}宫`,
      );
      cells++;
    });
  }
  assert.equal(cells, 72);
});

test('generateChart：12 个生年支的支系B直查六星实际落宫与教材一致', () => {
  // 2024 甲辰至 2035 乙卯，覆盖十二地支各一次。
  let cells = 0;
  for (let year = 2024; year < 2036; year++) {
    const chart = generateChart({ year, month: 7, day: 1, hour: 0, gender: 'male' });
    const yearBranch = chart.lunarInfo.yearBranch;
    const actual = chartBranchStars(chart);
    assert.equal(
      Object.keys(actual).length,
      BRANCH_STAR_B_NAMES.length,
      `${year} 年应恰有八颗支系B星`,
    );
    BRANCH_STAR_B_DIRECT_NAMES.forEach((star, starIndex) => {
      assert.equal(
        actual[star],
        BRANCHES.indexOf(TEXTBOOK_BRANCH_STARS_B[yearBranch][starIndex]),
        `${BRANCHES[yearBranch]}年 ${star}`,
      );
      cells++;
    });
  }
  assert.equal(cells, 72);
});

test('天才：命宫起子按十二宫序，12 年支落宫与教材宫名一致', () => {
  // 天才表自子年起依次为命宫、父母、福德、田宅、事业、友仆、迁移、
  // 疾厄、财帛、子女、夫妻、兄弟。用盘上的实际宫名反查宫位，
  // 不复用 (命宫 + 年支) 公式。
  for (let year = 2024; year < 2036; year++) {
    const chart = generateChart({ year, month: 7, day: 1, hour: 0, gender: 'male' });
    const yearBranch = chart.lunarInfo.yearBranch;
    const expectedPalaceName = TEXTBOOK_TIANCAI_PALACES[yearBranch];
    const expectedPalace = chart.palaces.find(p => p.name === expectedPalaceName);
    assert.ok(expectedPalace, `${BRANCHES[yearBranch]}年应有${expectedPalaceName}`);

    const actual = chartBranchStars(chart);
    assert.equal(
      actual['天才'],
      expectedPalace.branch,
      `${BRANCHES[yearBranch]}年 天才 应在${expectedPalaceName}`,
    );
  }
});

test('天寿：身宫起子顺行数至生年支', () => {
  for (let year = 2024; year < 2036; year++) {
    const chart = generateChart({ year, month: 7, day: 1, hour: 0, gender: 'male' });
    const yearBranch = chart.lunarInfo.yearBranch;
    const expected = (chart.shenGongBranch + yearBranch) % 12;
    const actual = chartBranchStars(chart);
    assert.equal(
      actual['天寿'],
      expected,
      `${BRANCHES[yearBranch]}年 天寿 应自${BRANCHES[chart.shenGongBranch]}身宫顺数${yearBranch}宫`,
    );
  }
});

test('支系B八星按宫落星且标记为 minor', () => {
  const chart = generateChart({ year: 2024, month: 7, day: 1, hour: 0, gender: 'male' });
  const stars = chart.palaces.flatMap(p =>
    p.stars.filter(s => (BRANCH_STAR_B_NAMES as readonly string[]).includes(s.name))
      .map(s => ({ name: s.name, type: s.type })),
  );
  assert.equal(stars.length, BRANCH_STAR_B_NAMES.length);
  for (const star of stars) {
    assert.equal(star.type, 'minor', `${star.name} 应为 minor`);
  }
  assert.deepEqual(stars.map(s => s.name).sort(), [...BRANCH_STAR_B_NAMES].sort());
});

test('支系B直查六星不随月份、日期、时辰变化；天才天寿随命身宫变化', () => {
  const first = generateChart({ year: 2024, month: 3, day: 10, hour: 0, gender: 'male' });
  const second = generateChart({ year: 2024, month: 9, day: 20, hour: 11, gender: 'female' });
  assert.equal(first.lunarInfo.yearBranch, second.lunarInfo.yearBranch);

  const firstStars = chartBranchStars(first);
  const secondStars = chartBranchStars(second);
  for (const star of BRANCH_STAR_B_DIRECT_NAMES) {
    assert.equal(firstStars[star], secondStars[star], `${star} 只按年支`);
  }
  assert.notEqual(first.mingGongBranch, second.mingGongBranch);
  assert.notEqual(firstStars['天才'], secondStars['天才']);
  assert.notEqual(firstStars['天寿'], secondStars['天寿']);
});

test('getBranchStarBPositions：非法年支、命宫、身宫抛错', () => {
  assert.throws(() => getBranchStarBPositions(-1, 0, 0), /生年支须为0至11/);
  assert.throws(() => getBranchStarBPositions(12, 0, 0), /生年支须为0至11/);
  assert.throws(() => getBranchStarBPositions(1.5, 0, 0), /生年支须为0至11/);
  assert.throws(() => getBranchStarBPositions(0, -1, 0), /命宫须为0至11/);
  assert.throws(() => getBranchStarBPositions(0, 12, 0), /命宫须为0至11/);
  assert.throws(() => getBranchStarBPositions(0, 0, -1), /身宫须为0至11/);
  assert.throws(() => getBranchStarBPositions(0, 0, 12), /身宫须为0至11/);
});
