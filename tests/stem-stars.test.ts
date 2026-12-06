import test from 'node:test';
import assert from 'node:assert/strict';
import { generateChart, getStemStarPositions } from '../lib/ziwei/algorithm';
import { BRANCHES, STEMS, STEM_STAR_NAMES } from '../lib/ziwei/constants';

// 期望值逐格抄自《天纪·天机道》书页15《安干系诸星表》
// （PDF 物理页 19，300dpi 渲染后逐格核对）。
// 十列依次为甲、乙、丙……癸年干；每列按下方星名顺序给出落宫。
const TEXTBOOK_STEM_STARS: string[][] = [
  // 甲
  ['未', '酉', '巳'],
  // 乙
  ['辰', '申', '午'],
  // 丙
  ['巳', '子', '子'],
  // 丁
  ['寅', '亥', '巳'],
  // 戊
  ['卯', '卯', '午'],
  // 己
  ['酉', '寅', '申'],
  // 庚
  ['亥', '午', '寅'],
  // 辛
  ['酉', '巳', '午'],
  // 壬
  ['戌', '午', '酉'],
  // 癸
  ['午', '巳', '亥'],
];

function chartStemStarBranches(chart: ReturnType<typeof generateChart>): Record<string, number> {
  const result: Record<string, number> = {};
  for (const palace of chart.palaces) {
    for (const star of palace.stars) {
      if ((STEM_STAR_NAMES as readonly string[]).includes(star.name)) {
        result[star.name] = palace.branch;
      }
    }
  }
  return result;
}

test('教材书页15 干系诸星表：10 年干 × 3 星 = 30 格逐格一致', () => {
  let cells = 0;
  for (let yearStem = 0; yearStem < 10; yearStem++) {
    const positions = getStemStarPositions(yearStem);
    STEM_STAR_NAMES.forEach((star, starIndex) => {
      const expectedBranch = BRANCHES.indexOf(TEXTBOOK_STEM_STARS[yearStem][starIndex]);
      assert.equal(
        positions[star],
        expectedBranch,
        `${STEMS[yearStem]}年 ${star} 应在${TEXTBOOK_STEM_STARS[yearStem][starIndex]}宫`,
      );
      cells++;
    });
  }
  assert.equal(cells, 30);
});

test('generateChart：10 个生年干的三颗干系星实际落宫与教材一致', () => {
  // 2024 甲辰至 2033 癸丑，覆盖十天干各一次。
  let cells = 0;
  for (let year = 2024; year < 2034; year++) {
    const chart = generateChart({ year, month: 7, day: 1, hour: 0, gender: 'male' });
    const yearStem = chart.lunarInfo.yearStem;
    const actual = chartStemStarBranches(chart);
    assert.equal(Object.keys(actual).length, STEM_STAR_NAMES.length, `${year} 年应恰有三颗干系星`);
    STEM_STAR_NAMES.forEach((star, starIndex) => {
      assert.equal(
        actual[star],
        BRANCHES.indexOf(TEXTBOOK_STEM_STARS[yearStem][starIndex]),
        `${STEMS[yearStem]}年 ${star}`,
      );
      cells++;
    });
  }
  assert.equal(cells, 30);
});

test('干系三星按宫落星且标记为 minor', () => {
  const chart = generateChart({ year: 2024, month: 7, day: 1, hour: 0, gender: 'male' });
  const stars = chart.palaces.flatMap(p =>
    p.stars.filter(s => (STEM_STAR_NAMES as readonly string[]).includes(s.name))
      .map(s => ({ name: s.name, type: s.type })),
  );
  assert.equal(stars.length, STEM_STAR_NAMES.length);
  for (const star of stars) {
    assert.equal(star.type, 'minor', `${star.name} 应为 minor`);
  }
  assert.deepEqual(stars.map(s => s.name).sort(), [...STEM_STAR_NAMES].sort());
});

test('干系三星只随生年干变化', () => {
  const first = generateChart({ year: 2024, month: 3, day: 10, hour: 0, gender: 'male' });
  const second = generateChart({ year: 2024, month: 9, day: 20, hour: 11, gender: 'female' });
  assert.equal(first.lunarInfo.yearStem, second.lunarInfo.yearStem);
  assert.deepEqual(chartStemStarBranches(first), chartStemStarBranches(second));

  const nextStem = generateChart({ year: 2025, month: 7, day: 1, hour: 0, gender: 'male' });
  assert.notEqual(nextStem.lunarInfo.yearStem, first.lunarInfo.yearStem);
  assert.notDeepEqual(chartStemStarBranches(first), chartStemStarBranches(nextStem));
});

test('getStemStarPositions：非法年干抛错', () => {
  assert.throws(() => getStemStarPositions(-1), /生年干须为0至9/);
  assert.throws(() => getStemStarPositions(10), /生年干须为0至9/);
  assert.throws(() => getStemStarPositions(1.5), /生年干须为0至9/);
});
