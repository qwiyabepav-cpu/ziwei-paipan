import test from 'node:test';
import assert from 'node:assert/strict';
import { generateChart } from '../lib/ziwei/algorithm';
import { buildChartContext } from '../lib/ziwei/context';
import {
  computeTransitInfo,
  getAnnualDouJunBranch,
  getEffectiveBirthMonth,
  getHourStem,
  getLiuRiBranch,
  getLiuShiBranch,
  getLiuYueBranch,
  getZiYearDouJunBranch,
} from '../lib/ziwei/transit';

test('安斗君诀：历代典籍与倪海夏 P37 算例逐一吻合', () => {
  // 1. P37 倪海夏口述：五月(M=5) 午时(H=6) → 子年斗君落寅(2)，戌年(Y=10)正月落子(0)
  assert.equal(getZiYearDouJunBranch(5, 6), 2);
  assert.equal(getAnnualDouJunBranch(10, 5, 6), 0);

  // 2. 中州派《安星法》算例一：子年(Y=0) 五月(M=5) 卯时(H=3) → 亥(11)
  assert.equal(getAnnualDouJunBranch(0, 5, 3), 11);

  // 3. 丙午年实算例二：午年(Y=6) 七月(M=7) 巳时(H=5) → 巳(5)
  assert.equal(getAnnualDouJunBranch(6, 7, 5), 5);

  // 4. 坊间误例辨正：巳年(Y=5) 六月(M=6) 卯时(H=3) → 实得卯(3)，而非误作戌(10)
  assert.equal(getAnnualDouJunBranch(5, 6, 3), 3);
});

test('安斗君诀轴对称律：(命宫 + 子年斗君) mod 12 === 2 对各类命盘恒成立', () => {
  const cases = [
    { year: 2003, month: 6, day: 8, hour: 5, gender: 'male' as const },
    { year: 1990, month: 5, day: 20, hour: 6, gender: 'female' as const },
    { year: 2023, month: 4, day: 1, hour: 8, gender: 'male' as const }, // 2023 闰二月
    { year: 1990, month: 5, day: 20, hour: 0, isLateZi: true, gender: 'female' as const },
  ];

  for (const input of cases) {
    const chart = generateChart(input);
    const effMonth = getEffectiveBirthMonth(chart);
    const ziDouJun = getZiYearDouJunBranch(effMonth, chart.birthInfo.hour);
    assert.equal((chart.mingGongBranch + ziDouJun) % 12, 2);
  }
});

test('流月、流日、流时与五鼠遁时干递推规则', () => {
  const douJun = 2; // 寅宫为正月
  assert.equal(getLiuYueBranch(douJun, 1), 2);
  assert.equal(getLiuYueBranch(douJun, 10), 11); // 十月在亥

  // 《全集》：月上起初一顺行，1/13/25 同宫
  const liuyue = getLiuYueBranch(douJun, 10); // 11 (亥)
  assert.equal(getLiuRiBranch(liuyue, 1), 11);
  assert.equal(getLiuRiBranch(liuyue, 13), 11);
  assert.equal(getLiuRiBranch(liuyue, 25), 11);
  assert.equal(getLiuRiBranch(liuyue, 27), 1); // 廿七落丑

  // 《全集》：日上起子时顺行
  const liuri = getLiuRiBranch(liuyue, 27); // 1 (丑)
  assert.equal(getLiuShiBranch(liuri, 0), 1); // 子时在丑
  assert.equal(getLiuShiBranch(liuri, 6), 7); // 午时在未

  // 五鼠遁：癸日(9) 子时→壬(8)，午时→戊(4)
  assert.equal(getHourStem(9, 0), 8);
  assert.equal(getHourStem(9, 6), 4);
  // 甲日(0) 子时→甲(0)
  assert.equal(getHourStem(0, 0), 0);
});

test('computeTransitInfo：跨春节仍严格按农历正月初一换年，并正确解析 2026-12-05', () => {
  const chart = generateChart({ year: 2003, month: 6, day: 8, hour: 5, gender: 'male' });

  // 2026-02-10 已过立春(2/4)但未到正月初一(2/17)，斗数仍属乙巳(2025)年腊月廿三
  const preNewYear = computeTransitInfo(chart, { view: 'liuri', solarDate: '2026-02-10', hourBranch: 6 });
  assert.equal(preNewYear.lunarYear, 2025);
  assert.equal(preNewYear.yearStem, 1); // 乙
  assert.equal(preNewYear.yearBranch, 5); // 巳
  assert.equal(preNewYear.lunarMonth, 12);
  assert.equal(preNewYear.lunarDay, 23);

  // 2026-12-05 为丙午年十月廿七 癸丑日
  const today = computeTransitInfo(chart, { view: 'liushi', solarDate: '2026-12-05', hourBranch: 6 });
  assert.equal(today.lunarYear, 2026);
  assert.equal(today.yearStem, 2); // 丙
  assert.equal(today.yearBranch, 6); // 午
  assert.equal(today.lunarMonth, 10);
  assert.equal(today.lunarDay, 27);
  assert.equal(today.dayStem, 9); // 癸
  assert.equal(today.hourStem, 4); // 戊午时
});

test('buildChartContext：流月、流日、流时上下文正确注入落宫与参考四化', () => {
  const chart = generateChart({ year: 2003, month: 6, day: 8, hour: 5, gender: 'male' });

  const monthCtx = buildChartContext(chart, { view: 'liuyue', liunianYear: 2026, liuyueMonth: 10 });
  assert.match(monthCtx, /流年斗君（即流年正月，依《全书》安斗君诀）/);
  assert.match(monthCtx, /流月命宫（十月，依《全集》斗君顺行）/);

  const hourCtx = buildChartContext(chart, {
    view: 'liushi',
    liuriDate: '2026-12-05',
    liushiHour: 6,
  });
  assert.match(hourCtx, /2026-12-05 午时（丙午年十月廿七）流时/);
  assert.match(hourCtx, /流日命宫（丙午年十月廿七，依《全集》月上起初一顺行）/);
  assert.match(hourCtx, /流日日干四化参考（癸丑日·癸干，现代扩展参考/);
  assert.match(hourCtx, /流时命宫（戊午时，依《全集》日上起子时顺行）/);
  assert.match(hourCtx, /流时时干四化参考（五鼠遁戊干，现代扩展参考/);
});
