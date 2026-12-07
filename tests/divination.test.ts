import assert from 'node:assert/strict';
import test from 'node:test';
import {
  castJinQianGua,
  castXiaoLiuRen,
  formatJinQianGuaText,
  formatXiaoLiuRenText,
  resolveHexagramByCodes,
} from '../lib/ziwei/divination';

test('易经金钱卦：8x8=64 卦全射双射无遗漏，且互卦/变卦准确', () => {
  const seenNumbers = new Set<number>();
  const seenNames = new Set<string>();
  for (let upper = 0; upper < 8; upper += 1) {
    for (let lower = 0; lower < 8; lower += 1) {
      const hex = resolveHexagramByCodes(upper, lower);
      assert.ok(hex.number >= 1 && hex.number <= 64);
      assert.ok(hex.renjianExcerpt.length > 20, `第${hex.number}卦 缺少人间道原文`);
      seenNumbers.add(hex.number);
      seenNames.add(hex.name);
    }
  }
  assert.equal(seenNumbers.size, 64, '应完整覆盖文王六十四卦');
  assert.equal(seenNames.size, 64, '64卦名称应唯一');

  // 水雷屯：下震(1,0,0) 上坎(0,1,0) -> coins 初九(7), 六二(8), 六三(8), 六四(8), 九五(7), 上六(8)
  const tun = castJinQianGua({
    mode: 'coins',
    coins: [7, 8, 8, 8, 7, 8],
    question: '合作立项能否推进',
  });
  assert.equal(tun.benGua.name, '水雷屯');
  assert.equal(tun.benGua.number, 3);
  assert.equal(tun.huGua.name, '山地剥');
  assert.equal(tun.bianGua, null);
  assert.deepEqual(tun.movingLines, []);

  // 初九老阳(9)发动 -> 屯之比（水地比 #8）
  const tunMoving = castJinQianGua({
    mode: 'coins',
    coins: [9, 8, 8, 8, 7, 8],
    question: '此时去留',
  });
  assert.equal(tunMoving.benGua.name, '水雷屯');
  assert.deepEqual(tunMoving.movingLines, [1]);
  assert.equal(tunMoving.bianGua?.name, '水地比');
  assert.equal(tunMoving.asciiDiagram.length, 6);
  const ycText = formatJinQianGuaText(tunMoving);
  assert.match(ycText, /水雷屯/);
  assert.match(ycText, /山地剥/);
  assert.match(ycText, /水地比/);
});

test('易经金钱卦：倪师六枚铜板(six_coins)、报数(numbers)与一键摇卦(auto)', () => {
  // 全阳(1,1,1,1,1,1) = 乾为天 #1，若上爻(6)动 -> 泽天夬 #43
  const six = castJinQianGua({
    mode: 'six_coins',
    sixCoins: [1, 1, 1, 1, 1, 1],
    movingLine: 6,
  });
  assert.equal(six.benGua.name, '乾为天');
  assert.deepEqual(six.movingLines, [6]);
  assert.equal(six.bianGua?.name, '泽天夬');

  // 先天数：上6坎(水)、下4震(雷)、第1爻动 -> 水雷屯 -> 变水地比
  const numGua = castJinQianGua({
    mode: 'numbers',
    numbers: [6, 4, 1],
  });
  assert.equal(numGua.benGua.name, '水雷屯');
  assert.deepEqual(numGua.movingLines, [1]);
  assert.equal(numGua.bianGua?.name, '水地比');

  const autoGua = castJinQianGua({ mode: 'auto', question: '测试摇卦' });
  assert.equal(autoGua.lines.length, 6);
  assert.ok(autoGua.benGua.number >= 1 && autoGua.benGua.number <= 64);

  assert.throws(() => castJinQianGua({ mode: 'coins', coins: [7, 8, 9] }));
  assert.throws(() => castJinQianGua({ mode: 'six_coins', sixCoins: [1, 0, 2, 1, 0, 1] }));
});

test('小六壬：数字起课与农历时间起课精确推演', () => {
  // [1,1,1] -> 大安 -> 大安 -> 大安
  const r1 = castXiaoLiuRen({ mode: 'numbers', numbers: [1, 1, 1], question: '出行' });
  assert.deepEqual(r1.steps.map(s => s.name), ['大安', '大安', '大安']);
  assert.equal(r1.finalPalace.name, '大安');
  assert.equal(r1.finalPalace.polarity, '大吉');

  // [1,2,2] -> 大安 -> 留连 -> 速喜
  const r2 = castXiaoLiuRen({ mode: 'numbers', numbers: [1, 2, 2] });
  assert.deepEqual(r2.steps.map(s => s.name), ['大安', '留连', '速喜']);
  assert.equal(r2.finalPalace.name, '速喜');

  // [1,2,3] -> 大安 -> 留连 -> 赤口
  const r3 = castXiaoLiuRen({ mode: 'numbers', numbers: [1, 2, 3] });
  assert.deepEqual(r3.steps.map(s => s.name), ['大安', '留连', '赤口']);
  assert.equal(r3.finalPalace.name, '赤口');

  // 固定公历 2026-02-17（农历丙午年正月初一）子时(hour=0 -> 1)：1 -> 1 -> 1 => 大安
  const rTime = castXiaoLiuRen({
    mode: 'time',
    solarDate: '2026-02-17',
    hourBranch: 0,
    question: '今日开局',
  });
  assert.deepEqual(rTime.inputs, [1, 1, 1]);
  assert.equal(rTime.finalPalace.name, '大安');
  const txt = formatXiaoLiuRenText(rTime);
  assert.match(txt, /【小六壬快占】/);
  assert.match(txt, /大安/);

  assert.throws(() => castXiaoLiuRen({ mode: 'numbers', numbers: [0, 2, 3] as [number, number, number] }));
});
