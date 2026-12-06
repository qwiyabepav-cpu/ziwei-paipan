import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { generateChart } from '../lib/ziwei/algorithm';
import {
  resolveYangzhaiHexagram,
  analyzeKitchenToilet,
  analyzeChartDirections,
  analyzeCityMigration,
  checkHairWhorlMatch,
  analyzeSancai,
  buildSancaiContext,
} from '../lib/ziwei/sancai';
import {
  retrieveSancaiKnowledge,
  formatSancaiKnowledgeForPrompt,
} from '../lib/ziwei/sancai-knowledge';
import { analyzeFengshui, analyzeDimaiFengshui } from '../lib/ziwei/fengshui';

const ROOT_DIR = process.cwd();

test('1. dimai-index.json: 64 卦完整、8x8 组合不重复且繁转简无残余繁体字', () => {
  const filePath = path.join(ROOT_DIR, 'lib', 'ziwei', 'dimai-index.json');
  const data = JSON.parse(fs.readFileSync(filePath, 'utf-8'));

  assert.ok(Array.isArray(data.principles) && data.principles.length >= 6);
  assert.equal(data.hexagrams.length, 64);

  const pairSet = new Set<string>();
  const traditionalLeakRe = /[為陰陽風澤]/;

  for (const hex of data.hexagrams) {
    assert.ok(hex.name && hex.content && hex.content.length >= 20, `hexagram ${hex.number} missing content`);
    assert.ok(hex.upperTrigram && hex.lowerTrigram);
    const key = `${hex.upperTrigram}->${hex.lowerTrigram}`;
    assert.equal(pairSet.has(key), false, `duplicate trigram pair ${key}`);
    pairSet.add(key);

    assert.equal(traditionalLeakRe.test(hex.name), false, `traditional leak in name: ${hex.name}`);
    assert.equal(traditionalLeakRe.test(hex.summary), false, `traditional leak in summary: ${hex.summary}`);
    assert.equal(traditionalLeakRe.test(hex.content), false, `traditional leak in content: ${hex.name}`);
  }
  assert.equal(pairSet.size, 64);
});

test('2. renjian-index.json: 64 条人间道 + 16 条十二时辰脏腑常识，零医疗红线词', () => {
  const filePath = path.join(ROOT_DIR, 'lib', 'ziwei', 'renjian-index.json');
  const data = JSON.parse(fs.readFileSync(filePath, 'utf-8'));

  assert.ok(data.renjianEntries.length >= 50);
  assert.equal(data.renjianEntries.length, 64);
  assert.equal(data.organEntries.length, 16);

  const branches = new Set(
    data.organEntries.slice(0, 12).map((e: { branch: string }) => e.branch),
  );
  assert.equal(branches.size, 12);

  const medicalRedlineRe =
    /(?:汤方|处方|剂量|每日[一二三]剂|\d+克|生附子|生半夏|炙甘草|下针|针刺|进针)/;

  for (const entry of [...data.renjianEntries, ...data.organEntries]) {
    assert.ok(entry.content && entry.content.length >= 20);
    assert.equal(
      medicalRedlineRe.test(entry.content),
      false,
      `medical redline matched in ${entry.id}`,
    );
  }
});

test('3. resolveYangzhaiHexagram: 6 组人地定位与中宫提醒精确映射', () => {
  const tun = resolveYangzhaiHexagram('坎', 'E');
  assert.equal(tun?.isCenter, false);
  assert.equal(tun?.name, '水雷屯');

  const sui = resolveYangzhaiHexagram('兑', 'E');
  assert.equal(sui?.isCenter, false);
  assert.equal(sui?.name, '泽雷随');

  const xiaoxu = resolveYangzhaiHexagram('巽', 'NW');
  assert.equal(xiaoxu?.isCenter, false);
  assert.equal(xiaoxu?.name, '风天小畜');
  assert.ok(xiaoxu?.topics?.includes('love'));

  const qian = resolveYangzhaiHexagram('乾', 'NW');
  assert.equal(qian?.name, '乾为天');
  assert.equal(qian?.isAligned, true);

  const kun = resolveYangzhaiHexagram('坤', 'SW');
  assert.equal(kun?.name, '坤为地');
  assert.equal(kun?.isAligned, true);

  const weiji = resolveYangzhaiHexagram('离', 'N');
  assert.equal(weiji?.name, '火水未济');
  assert.equal(weiji?.upperTrigram, '离');
  assert.equal(weiji?.lowerTrigram, '坎');

  const center = resolveYangzhaiHexagram('巽', 'CENTER');
  assert.equal(center?.isCenter, true);
  assert.ok(center?.centeredWarning?.includes('中宫不属八方定位'));
});

test('4. analyzeKitchenToilet: 西北火烧天门、西南坤位、中宫厕与卧室重合预警', () => {
  const nwAlerts = analyzeKitchenToilet('NW', 'CENTER', 'NW');
  assert.ok(nwAlerts.some(a => a.area === 'kitchen' && a.direction === 'NW' && a.level === 'high' && a.title.includes('火烧天门')));
  assert.ok(nwAlerts.some(a => a.area === 'toilet' && a.direction === 'CENTER' && a.level === 'high' && a.title.includes('中宫')));
  assert.ok(nwAlerts.some(a => a.area === 'bedroom' && a.direction === 'NW' && a.level === 'warn'));

  const swAlerts = analyzeKitchenToilet('SW', 'E', 'E');
  assert.ok(swAlerts.some(a => a.area === 'kitchen' && a.direction === 'SW' && a.level === 'high' && a.title.includes('西南坤位')));
  assert.ok(swAlerts.some(a => a.area === 'bedroom' && a.direction === 'E' && a.title.includes('卫生间同落')));
});

test('5. analyzeChartDirections: 科方/禄方/延年/避忌及「禄忌同宫」剔除', () => {
  // 1996-01-01 子时男盘：乙年禄存落卯(正东)，生年太阴化忌同落卯(田宅宫) -> 必须剔除正东
  const luJiChart = generateChart({
    year: 1996,
    month: 1,
    day: 1,
    hour: 0,
    gender: 'male',
  });
  const luJiDirs = analyzeChartDirections(luJiChart, {
    deskFacing: 'E',
    bedHeadDir: 'NE',
  });

  assert.ok(luJiDirs.keDirection !== null);
  assert.ok(luJiDirs.filteredLuDueToJi.length >= 1);
  assert.ok(luJiDirs.filteredLuDueToJi.some(item => item.direction === 'E' && item.hasJiInSamePalace));
  assert.equal(
    luJiDirs.luDirections.some(item => item.direction === 'E'),
    false,
    '禄忌同宫方位不可留在推荐禄方中',
  );
  assert.ok(luJiDirs.yannianDirections.length >= 1);
  assert.ok(luJiDirs.jiDirections.some(item => item.direction === 'E'));
  assert.ok(luJiDirs.geoCrossChecks.some(text => text.includes('化忌方')));
});

test('6. analyzeCityMigration: 北京→上海东南离乡、广州→北京正北离乡、同城不计离乡', () => {
  const chart = generateChart({
    year: 1997,
    month: 2,
    day: 6,
    hour: 1,
    gender: 'female',
    province: '江苏省',
    city: '宿迁市',
  });

  const bjToSh = analyzeCityMigration('北京市', '北京', '上海市', '上海', chart);
  assert.ok(bjToSh);
  assert.equal(bjToSh.bearingDir, 'SE');
  assert.equal(bjToSh.isAwayFromHometown, true);
  assert.ok(bjToSh.distanceKm > 900);

  const gzToBj = analyzeCityMigration('广东省', '广州', '北京市', '北京', chart);
  assert.ok(gzToBj);
  assert.equal(gzToBj.bearingDir, 'N');
  assert.equal(gzToBj.isAwayFromHometown, true);
  assert.ok(gzToBj.distanceKm > 1500);

  const sameCity = analyzeCityMigration('北京市', '北京', '北京市', '北京', chart);
  assert.ok(sameCity);
  assert.equal(sameCity.isAwayFromHometown, false);
});

test('7. checkHairWhorlMatch: 子午卯酉/寅申巳亥/辰戌丑未 发旋定生时自检', () => {
  // 子时 (0) 应为居中或偏左
  const ziOk = checkHairWhorlMatch(0, 'center_left');
  assert.equal(ziOk?.matched, true);
  const ziBad = checkHairWhorlMatch(0, 'right');
  assert.equal(ziBad?.matched, false);

  // 寅时 (2) 应为偏右
  const yinOk = checkHairWhorlMatch(2, 'right');
  assert.equal(yinOk?.matched, true);

  // 丑时 (1) 应为双旋及以上
  const chouOk = checkHairWhorlMatch(1, 'double');
  assert.equal(chouOk?.matched, true);
  const chouBad = checkHairWhorlMatch(1, 'center_left');
  assert.equal(chouBad?.matched, false);
});

test('8. retrieveSancaiKnowledge: 领域隔离不乱串地脉，有地脉/健康信号精准召回', () => {
  const chart = generateChart({
    year: 1997,
    month: 2,
    day: 6,
    hour: 1,
    gender: 'female',
    province: '江苏省',
    city: '宿迁市',
  });

  // 纯事业问题 + 无 geo 输入 -> 绝不返回任何 dimai 条目
  const pureCareer = retrieveSancaiKnowledge(chart, {
    query: '我适合公务员还是自己创业？',
    view: 'mingpan',
  });
  assert.equal(
    pureCareer.some(e => e.tier === 'dimai'),
    false,
    '无地脉输入且非风水提问时不得混入地脉条目',
  );
  assert.ok(pureCareer.some(e => e.tier === 'renjian'));

  // 巽位住西北乾位 + 问婚恋 -> 精确召回《地脉道》风天小畜
  const withDimai = retrieveSancaiKnowledge(chart, {
    query: '我现在未婚和父母同住，婚姻顺利吗？',
    view: 'mingpan',
    human: { familyRole: '巽', maritalStatus: 'single' },
    geo: { bedroomDir: 'NW', kitchenDir: 'SW' },
  });
  assert.ok(
    withDimai.some(e => e.tier === 'dimai' && e.section.includes('风天小畜')),
    '应精确召回风天小畜条目',
  );
  const promptText = formatSancaiKnowledgeForPrompt(withDimai);
  assert.ok(promptText.includes('[地脉道 · 风天小畜'));

  // 健康提问 -> 召回与命盘疾厄/命宫对应地支的脏腑常识条目
  const withHealth = retrieveSancaiKnowledge(chart, {
    query: '我最近身体老是熬夜疲倦，体检要注意哪些脏腑系统？',
    view: 'mingpan',
  });
  assert.ok(
    withHealth.some(e => e.tier === 'organ'),
    '健康专题应召回对应宫位地支的脏腑常识条目',
  );
});

test('9. analyzeFengshui 向后兼容 + buildSancaiContext & analyzeDimaiFengshui', () => {
  const chart = generateChart({
    year: 1997,
    month: 2,
    day: 6,
    hour: 1,
    gender: 'female',
    province: '江苏省',
    city: '宿迁市',
  });

  const legacyFs = analyzeFengshui(chart);
  assert.ok(legacyFs.elementCounts);
  assert.ok(Array.isArray(legacyFs.missingElements));
  assert.ok(Array.isArray(legacyFs.remedies));
  assert.ok(legacyFs.auspiciousDir.main);
  assert.ok(legacyFs.auspiciousDir.sub);
  assert.ok(legacyFs.chartDirections);
  assert.ok(legacyFs.chartDirections.keDirection !== null);

  const sancaiInput = {
    human: {
      occupation: '医院职员',
      familyRole: '巽' as const,
      hairWhorl: 'double' as const,
    },
    geo: {
      currentProvince: '江苏省',
      currentCity: '宿迁',
      bedroomDir: 'NW' as const,
      kitchenDir: 'SW' as const,
    },
  };
  const dimaiFs = analyzeDimaiFengshui(chart, sancaiInput.geo, '巽');
  assert.equal(dimaiFs.yangzhaiHexagram?.name, '风天小畜');

  const fullSancai = analyzeSancai(chart, sancaiInput);
  const context = buildSancaiContext(chart, sancaiInput, fullSancai);
  assert.ok(context.includes('风天小畜'));
  assert.ok(context.includes('医院职员'));
  assert.ok(context.includes('西南坤位'));
});
