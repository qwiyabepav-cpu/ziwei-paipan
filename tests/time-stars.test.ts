import test from 'node:test';
import assert from 'node:assert/strict';
import { generateChart, getTimeStarPositions } from '../lib/ziwei/algorithm';
import { BRANCHES, TIME_STAR_NAMES } from '../lib/ziwei/constants';

// 期望值逐格抄自《天纪·天机道》书页14《安时系诸星表》
// （PDF 物理页 18，300dpi 渲染后逐格核对）。
// 十二列依次为子、丑、寅……亥时；每列按下方星名顺序给出落宫。
const TEXTBOOK_TIME_STARS: string[][] = [
  // 子时
  ['午', '寅'],
  // 丑时
  ['未', '卯'],
  // 寅时
  ['申', '辰'],
  // 卯时
  ['酉', '巳'],
  // 辰时
  ['戌', '午'],
  // 巳时
  ['亥', '未'],
  // 午时
  ['子', '申'],
  // 未时
  ['丑', '酉'],
  // 申时
  ['寅', '戌'],
  // 酉时
  ['卯', '亥'],
  // 戌时
  ['辰', '子'],
  // 亥时
  ['巳', '丑'],
];

function chartTimeStarBranches(chart: ReturnType<typeof generateChart>): Record<string, number> {
  const result: Record<string, number> = {};
  for (const palace of chart.palaces) {
    for (const star of palace.stars) {
      if ((TIME_STAR_NAMES as readonly string[]).includes(star.name)) {
        result[star.name] = palace.branch;
      }
    }
  }
  return result;
}

test('教材书页14 时系诸星表：12 时辰 × 2 星 = 24 格逐格一致', () => {
  let cells = 0;
  for (let hourBranch = 0; hourBranch < 12; hourBranch++) {
    const positions = getTimeStarPositions(hourBranch);
    TIME_STAR_NAMES.forEach((star, starIndex) => {
      const expectedBranch = BRANCHES.indexOf(TEXTBOOK_TIME_STARS[hourBranch][starIndex]);
      assert.equal(
        positions[star],
        expectedBranch,
        `${BRANCHES[hourBranch]}时 ${star} 应在${TEXTBOOK_TIME_STARS[hourBranch][starIndex]}宫`,
      );
      cells++;
    });
  }
  assert.equal(cells, 24);
});

test('generateChart：12 个生时支的台辅、封诰实际落宫与教材一致', () => {
  let cells = 0;
  for (let hourBranch = 0; hourBranch < 12; hourBranch++) {
    const chart = generateChart({ year: 2024, month: 7, day: 1, hour: hourBranch, gender: 'male' });
    const actual = chartTimeStarBranches(chart);
    assert.equal(Object.keys(actual).length, TIME_STAR_NAMES.length, `${BRANCHES[hourBranch]}时应恰有两颗时系星`);
    TIME_STAR_NAMES.forEach((star, starIndex) => {
      assert.equal(
        actual[star],
        BRANCHES.indexOf(TEXTBOOK_TIME_STARS[hourBranch][starIndex]),
        `${BRANCHES[hourBranch]}时 ${star}`,
      );
      cells++;
    });
  }
  assert.equal(cells, 24);
});

test('时系两星按宫落星且标记为 minor', () => {
  const chart = generateChart({ year: 2024, month: 7, day: 1, hour: 6, gender: 'male' });
  const stars = chart.palaces.flatMap(p =>
    p.stars.filter(s => (TIME_STAR_NAMES as readonly string[]).includes(s.name))
      .map(s => ({ name: s.name, type: s.type })),
  );
  assert.equal(stars.length, TIME_STAR_NAMES.length);
  for (const star of stars) {
    assert.equal(star.type, 'minor', `${star.name} 应为 minor`);
  }
  assert.deepEqual(stars.map(s => s.name).sort(), [...TIME_STAR_NAMES].sort());
});

test('时系两星只随生时支变化', () => {
  const first = generateChart({ year: 2024, month: 3, day: 10, hour: 0, gender: 'male' });
  const second = generateChart({ year: 2024, month: 9, day: 20, hour: 11, gender: 'female' });
  assert.notDeepEqual(chartTimeStarBranches(first), chartTimeStarBranches(second));

  const sameHour = generateChart({ year: 2024, month: 12, day: 25, hour: 0, gender: 'female' });
  assert.deepEqual(chartTimeStarBranches(first), chartTimeStarBranches(sameHour));
});

test('getTimeStarPositions：非法生时支抛错', () => {
  assert.throws(() => getTimeStarPositions(-1), /生时支须为0至11/);
  assert.throws(() => getTimeStarPositions(12), /生时支须为0至11/);
  assert.throws(() => getTimeStarPositions(1.5), /生时支须为0至11/);
});
