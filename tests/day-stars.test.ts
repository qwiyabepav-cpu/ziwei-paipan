import test from 'node:test';
import assert from 'node:assert/strict';
import { generateChart, getDayStarPositions, getSupportingStarPositions } from '../lib/ziwei/algorithm';
import { BRANCHES, DAY_STAR_NAMES } from '../lib/ziwei/constants';

// 期望值逐格抄自《天纪·天机道》书页15《安日系诸星表》（PDF 物理页 19），
// 并由教材书页24–26的真实案例盘逐盘核对：
//   三台：左辅起初一，顺行数到本日；
//   八座：右弼起初一，逆行数到本日；
//   恩光/天贵：文昌/文曲起初一，顺行数到本日再退后一步。
const TEXTBOOK_CASES: Array<{
  id: string;
  year: number;
  month: number;
  day: number;
  hour: number;
  gender: 'male' | 'female';
  lunarMonth: number;
  lunarDay: number;
  expected: Record<string, string>;
}> = [
  // p28-a（民国54年乙巳 28日辰时，阴男）：四星见于书页24上盘。
  {
    id: 'p28-a', year: 1965, month: 11, day: 20, hour: 4, gender: 'male',
    lunarMonth: 10, lunarDay: 28,
    expected: { '三台': '辰', '八座': '戌', '恩光': '申', '天贵': '戌' },
  },
  // p29-a（民国44年乙未 05日未时，阴男）：四星见于书页25上盘。
  {
    id: 'p29-a', year: 1955, month: 2, day: 26, hour: 7, gender: 'male',
    lunarMonth: 2, lunarDay: 5,
    expected: { '三台': '酉', '八座': '巳', '恩光': '午', '天贵': '寅' },
  },
  // p29-b（民国56年丁未 02日卯时，阴女）：四星见于书页25下盘。
  {
    id: 'p29-b', year: 1967, month: 2, day: 10, hour: 3, gender: 'female',
    lunarMonth: 1, lunarDay: 2,
    expected: { '三台': '巳', '八座': '酉', '恩光': '未', '天贵': '未' },
  },
  // p30-a（民国83年甲戌 19日巳时，阳女）：四星见于书页26上盘。
  {
    id: 'p30-a', year: 1994, month: 2, day: 28, hour: 5, gender: 'female',
    lunarMonth: 1, lunarDay: 19,
    expected: { '三台': '戌', '八座': '辰', '恩光': '戌', '天贵': '寅' },
  },
];

function chartDayStarBranches(chart: ReturnType<typeof generateChart>): Record<string, number> {
  const result: Record<string, number> = {};
  for (const palace of chart.palaces) {
    for (const star of palace.stars) {
      if ((DAY_STAR_NAMES as readonly string[]).includes(star.name)) {
        result[star.name] = palace.branch;
      }
    }
  }
  return result;
}

test('教材案例盘：日系四星实际落宫逐盘一致', () => {
  for (const testCase of TEXTBOOK_CASES) {
    const chart = generateChart({
      year: testCase.year,
      month: testCase.month,
      day: testCase.day,
      hour: testCase.hour,
      gender: testCase.gender,
    });
    assert.deepEqual(
      [chart.lunarInfo.lunarMonth, chart.lunarInfo.lunarDay],
      [testCase.lunarMonth, testCase.lunarDay],
      `${testCase.id} 农历生日`,
    );
    const actual = chartDayStarBranches(chart);
    for (const star of DAY_STAR_NAMES) {
      const expectedBranch = BRANCHES.indexOf(testCase.expected[star] as typeof BRANCHES[number]);
      assert.equal(actual[star], expectedBranch, `${testCase.id} ${star} 应在${testCase.expected[star]}宫`);
    }
    assert.equal(Object.keys(actual).length, DAY_STAR_NAMES.length, `${testCase.id} 应恰有四颗日系星`);
  }
});

test('日系四星按宫落星且标记为 minor', () => {
  const chart = generateChart({ year: 1965, month: 11, day: 20, hour: 4, gender: 'male' });
  const dayStars = chart.palaces.flatMap(p =>
    p.stars.filter(s => (DAY_STAR_NAMES as readonly string[]).includes(s.name))
      .map(s => ({ name: s.name, type: s.type, branch: p.branch })),
  );
  assert.equal(dayStars.length, DAY_STAR_NAMES.length);
  for (const star of dayStars) {
    assert.equal(star.type, 'minor', `${star.name} 应为 minor`);
  }
  assert.deepEqual(dayStars.map(s => s.name).sort(), [...DAY_STAR_NAMES].sort());
});

test('getDayStarPositions：复用左辅/右弼/文昌/文曲锚点并按日顺逆数', () => {
  const anchors = { '左辅': 4, '右弼': 10, '文昌': 10, '文曲': 4 };
  assert.deepEqual(getDayStarPositions(1, anchors), {
    '三台': 4, '八座': 10, '恩光': 9, '天贵': 3,
  });
  assert.deepEqual(getDayStarPositions(2, anchors), {
    '三台': 5, '八座': 9, '恩光': 10, '天贵': 4,
  });
  assert.deepEqual(getDayStarPositions(30, anchors), {
    '三台': 9, '八座': 5, '恩光': 2, '天贵': 8,
  });
  assert.throws(() => getDayStarPositions(0, anchors), /农历生日须为1至30/);
  assert.throws(() => getDayStarPositions(31, anchors), /农历生日须为1至30/);
  assert.throws(
    () => getDayStarPositions(1, { ...anchors, '文昌': undefined } as unknown as Record<string, number>),
    /缺少日系杂曜锚点/,
  );
});

test('闰月使用与 generateChart 一致的有效月份：闰六月与七月同日同时辰四星一致', () => {
  // 2025 闰六月十五、七月十五
  const leap = generateChart({ year: 2025, month: 8, day: 8, hour: 6, gender: 'male' });
  const july = generateChart({ year: 2025, month: 9, day: 6, hour: 6, gender: 'male' });
  assert.deepEqual([leap.lunarInfo.isLeapMonth, leap.lunarInfo.lunarMonth, leap.lunarInfo.lunarDay], [true, 6, 15]);
  assert.deepEqual([july.lunarInfo.isLeapMonth, july.lunarInfo.lunarMonth, july.lunarInfo.lunarDay], [false, 7, 15]);
  assert.deepEqual(chartDayStarBranches(leap), chartDayStarBranches(july));
});

test('日系四星的锚点来自 getSupportingStarPositions 同一结果', () => {
  const month = 10;
  const hour = 4;
  const yearStem = 1;
  const yearBranch = 1;
  const anchors = getSupportingStarPositions(month, hour, yearStem, yearBranch);
  assert.deepEqual(getDayStarPositions(28, anchors), {
    '三台': (anchors['左辅'] + 27) % 12,
    '八座': ((anchors['右弼'] - 27) % 12 + 12) % 12,
    '恩光': ((anchors['文昌'] + 27 - 1) % 12 + 12) % 12,
    '天贵': ((anchors['文曲'] + 27 - 1) % 12 + 12) % 12,
  });
});
