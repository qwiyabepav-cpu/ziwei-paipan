import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import { generateChart } from '../lib/ziwei/algorithm';
import { buildChartContext } from '../lib/ziwei/context';
import { analyzeChartDeep, formatMasterDiagnosis } from '../lib/ziwei/inference-engine';
import { STAR_SYSTEM_RULES, evaluateStarSystems } from '../lib/ziwei/star-systems';
import {
  BARNUM_BLACKLIST,
  SCHOOL_MIXING_TERMS,
  auditReadingDraft,
} from '../lib/ziwei/redteam-audit';
import {
  displayWidth,
  renderChartAscii,
  renderChartHtml,
} from '../scripts/ziwei-cli';
import type { BirthInfo, ZiweiChart } from '../lib/ziwei/types';

const SAMPLE_BIRTH: BirthInfo = {
  year: 2003,
  month: 6,
  day: 8,
  hour: 5, // 巳时
  gender: 'male',
};

const TSX_BIN = path.resolve(process.cwd(), 'node_modules', '.bin', 'tsx');
const CLI_PATH = path.resolve(process.cwd(), 'scripts', 'ziwei-cli.ts');

function runCliSubprocess(args: string[], input?: string) {
  return spawnSync(TSX_BIN, [CLI_PATH, ...args], {
    cwd: process.cwd(),
    encoding: 'utf8',
    input,
    timeout: 30000,
  });
}

test('STAR_SYSTEM_RULES covers >=60 TianJiDao rules, all 14 main stars, all 24 dual combos, 12 palaces, and strict 6-tier brightness', () => {
  assert.ok(STAR_SYSTEM_RULES.length >= 60, `Expected >=60 rules, got ${STAR_SYSTEM_RULES.length}`);

  const main14 = [
    '紫微', '天机', '太阳', '武曲', '天同', '廉贞', '天府',
    '太阴', '贪狼', '巨门', '天相', '天梁', '七杀', '破军',
  ];
  const allDualCombos: Array<[string, string]> = [
    ['紫微', '天府'], ['紫微', '贪狼'], ['紫微', '天相'], ['紫微', '七杀'], ['紫微', '破军'],
    ['天机', '太阴'], ['天机', '巨门'], ['天机', '天梁'],
    ['太阳', '太阴'], ['太阳', '巨门'], ['太阳', '天梁'],
    ['武曲', '天府'], ['武曲', '贪狼'], ['武曲', '天相'], ['武曲', '七杀'], ['武曲', '破军'],
    ['天同', '太阴'], ['天同', '巨门'], ['天同', '天梁'],
    ['廉贞', '天府'], ['廉贞', '贪狼'], ['廉贞', '天相'], ['廉贞', '七杀'], ['廉贞', '破军'],
  ];
  const corePalaces = [
    '命宫', '身宫', '夫妻宫', '财帛宫', '官禄宫', '疾厄宫',
    '田宅宫', '福德宫', '父母宫', '兄弟宫', '子女宫', '交友宫',
  ];

  // Check uniqueness of IDs and grounding citations
  const ids = new Set<string>();
  for (const r of STAR_SYSTEM_RULES) {
    assert.ok(!ids.has(r.id), `Duplicate rule id: ${r.id}`);
    ids.add(r.id);
    assert.ok(r.source.trim().length > 0, `Rule ${r.id} missing source citation`);
    assert.ok(r.verdict.trim().length > 0, `Rule ${r.id} missing verdict`);
    assert.ok(r.actionHint.trim().length > 0, `Rule ${r.id} missing actionHint`);
    // Ensure strictly 6 brightness levels and zero external school contamination in rules
    const combinedText = `${r.name} ${r.verdict} ${r.actionHint}`;
    for (const term of SCHOOL_MIXING_TERMS) {
      assert.ok(!combinedText.includes(term), `Rule ${r.id} contains external term ${term}`);
    }
    if (Array.isArray(r.condition.brightness)) {
      for (const b of r.condition.brightness) {
        assert.ok(['庙', '旺', '平', '闲', '陷', '地'].includes(b), `Invalid brightness "${b}" in ${r.id}`);
      }
    }
    if (Array.isArray(r.condition.secondBrightness)) {
      for (const b of r.condition.secondBrightness) {
        assert.ok(['庙', '旺', '平', '闲', '陷', '地'].includes(b), `Invalid secondBrightness "${b}" in ${r.id}`);
      }
    }
  }

  for (const star of main14) {
    const hasSoloOrRef = STAR_SYSTEM_RULES.some(
      r => r.condition.starsAll.includes(star) || r.condition.starsAny?.includes(star)
    );
    assert.ok(hasSoloOrRef, `Missing rule coverage for main star ${star}`);
  }

  for (const [s1, s2] of allDualCombos) {
    const hasDual = STAR_SYSTEM_RULES.some(
      r => r.category === 'dual' &&
        r.condition.starsAll.includes(s1) &&
        r.condition.starsAll.includes(s2)
    );
    assert.ok(hasDual, `Missing dual-star rule for ${s1}+${s2}`);
  }

  for (const palace of corePalaces) {
    const hasPalace = STAR_SYSTEM_RULES.some(
      r => palace === '身宫'
        ? r.condition.scope === 'shen_palace'
        : r.condition.palaces?.includes(palace)
    );
    assert.ok(hasPalace, `Missing rule coverage for palace ${palace}`);
  }
});

test('evaluateStarSystems integrates cleanly into analyzeChartDeep and formatMasterDiagnosis', () => {
  const chart = generateChart(SAMPLE_BIRTH);
  const matches = evaluateStarSystems(chart);

  assert.ok(matches.length >= 3, `Expected multiple star-system matches, got ${matches.length}`);
  assert.ok(matches.some(m => m.matchedStars.includes('紫微') && m.matchedStars.includes('破军')), 'Expected 紫微+破军 rule match on 2003-06-08 巳 男');
  assert.ok(matches.some(m => m.matchedStars.includes('廉贞') && m.matchedStars.includes('贪狼')), 'Expected 廉贞+贪狼 rule match in 官禄宫');

  const diag = analyzeChartDeep(chart);
  assert.ok(Array.isArray(diag.starSystemVerdicts));
  assert.equal(diag.starSystemVerdicts.length, matches.length);
  assert.deepEqual(
    diag.starSystemVerdicts.map(m => m.ruleId),
    matches.map(m => m.ruleId)
  );

  const formatted = formatMasterDiagnosis(diag);
  assert.match(formatted, /【天机道星系断语】/);
  assert.match(formatted, /紫破|廉贪/);
});

test('auditReadingDraft passes well-grounded chart readings and rejects all 6 red-team violations', () => {
  const chart = generateChart(SAMPLE_BIRTH);
  const context = buildChartContext(chart);
  const diag = analyzeChartDeep(chart);
  const diagnosisText = formatMasterDiagnosis(diag);

  // 0. Baseline deterministic output itself must pass with strictCitations: true
  const selfAudit = auditReadingDraft(chart, `${diagnosisText}\n${context}`, {
    injectedContext: `${diagnosisText}\n${context}`,
    strictCitations: true,
  });
  assert.equal(selfAudit.passed, true, `Baseline diagnosis+context failed audit: ${JSON.stringify(selfAudit.errors)}`);

  // Clean manual draft aligned with 2003-06-08 巳 男
  const cleanDraft = [
    '【一句话结论】紫微(庙)破军(旺)[禄]坐丑宫立命，官禄宫廉贞(陷)贪狼(陷)[忌]，属先经官禄折腾后凭破军开局之格，宜技术实业、严禁合伙担保。',
    '◎ 命宫丑宫坐紫微(庙)与破军(旺)[禄]，擎羊(庙)同度，主开疆拓土但性格刚烈。',
    '◎ 夫妻宫亥宫为空宫，借对宫官禄宫廉贞(陷)贪狼(陷)[忌]安星，主感情波动较大，宜晚婚。',
    '◎ 下一大限（34-43岁）走壬戌宫子女宫（太阳(陷)），需严防化忌与破财风险，不宜盲目借贷扩张。',
  ].join('\n');
  const cleanRes = auditReadingDraft(chart, cleanDraft);
  assert.equal(cleanRes.passed, true, `Expected clean draft to pass: ${JSON.stringify(cleanRes.errors)}`);
  assert.equal(cleanRes.errors.length, 0);

  // Gate 1: Fake Star / Brightness / SiHua contradiction
  const badBrightnessDraft = '命宫为空宫，紫微(陷)与天府(庙)同宫，并见廉贞[禄]照会。';
  const gate1Res = auditReadingDraft(chart, badBrightnessDraft);
  assert.equal(gate1Res.passed, false);
  assert.ok(gate1Res.errors.some(e => e.gate === 'fake_star_brightness_sihua'));
  assert.ok(gate1Res.errors.some(e => e.code === 'WRONG_BRIGHTNESS'));
  assert.ok(gate1Res.errors.some(e => e.code === 'WRONG_NATAL_SIHUA_BRACKET'));
  assert.ok(gate1Res.errors.some(e => e.code === 'FALSE_EMPTY_PALACE'));

  // Valid borrowed-palace expression must NOT cause WRONG_PALACE_STAR error
  const borrowedDraft = '夫妻宫为空宫，借对宫官禄宫廉贞(陷)贪狼(陷)[忌]论配偶与感情格局。';
  const borrowedRes = auditReadingDraft(chart, borrowedDraft);
  assert.equal(
    borrowedRes.errors.filter(e => e.gate === 'fake_star_brightness_sihua').length,
    0,
    `Borrowed palace phrasing triggered unexpected error: ${JSON.stringify(borrowedRes.errors)}`
  );

  // Gate 2: Next-DaXian Guard
  // Find a chart whose next DaXian is 高危严防 or 守成避险 or has limit-stem SiHua Ji in 命/财/官/夫
  let riskyChart: ZiweiChart | null = null;
  for (let y = 1988; y <= 2005 && !riskyChart; y++) {
    const candidate = generateChart({ year: y, month: 6, day: 15, hour: 3, gender: 'male' });
    const d = analyzeChartDeep(candidate);
    const nextIdx = candidate.currentDaXianIndex + 1;
    const nextRating = nextIdx >= 1 && nextIdx < d.daXianTimeline.length ? d.daXianTimeline[nextIdx] : undefined;
    if (nextRating && (nextRating.verdict === '高危严防' || nextRating.verdict === '守成避险')) {
      riskyChart = candidate;
    }
  }
  assert.ok(riskyChart, 'Should find a sample chart whose next DaXian is 高危严防 or 守成避险');
  const riskyNextDraft = '进入下一大限后将迎来全盘转折，财源广进、顺风顺水，可以大举扩张并抓紧买房。';
  const gate2Res = auditReadingDraft(riskyChart, riskyNextDraft);
  assert.equal(gate2Res.passed, false);
  assert.ok(gate2Res.errors.some(e => e.gate === 'next_daxian_guard'), `Expected next_daxian_guard error, got ${JSON.stringify(gate2Res)}`);

  // When explicit risk warning is included in the same claim, Gate 2 must allow it
  const warnedNextDraft = '进入下一大限虽有机会发力，但大限化忌冲破防线，严防破财亏损与担保踩坑，切勿盲目借贷扩张。';
  const gate2Warned = auditReadingDraft(riskyChart, warnedNextDraft);
  assert.equal(gate2Warned.errors.filter(e => e.gate === 'next_daxian_guard').length, 0);

  // Gate 3: Barnum / AI Water Blacklist
  const barnumSample = `综上所述，此盘好坏参半，性格外柔内刚，只要努力就能把握机会。`;
  const gate3Res = auditReadingDraft(chart, barnumSample);
  assert.equal(gate3Res.passed, false);
  assert.ok(gate3Res.errors.filter(e => e.gate === 'barnum_blacklist').length >= 4);
  assert.ok(BARNUM_BLACKLIST.includes('好坏参半'));

  // Gate 4: External School Mixing
  const schoolSample = '此处采用北派飞星看夫妻宫离心自化忌与来因宫转化。';
  const gate4Res = auditReadingDraft(chart, schoolSample);
  assert.equal(gate4Res.passed, false);
  assert.ok(gate4Res.errors.some(e => e.gate === 'school_mixing'));

  // Gate 5: Citation Integrity
  const citationDraft = '参考《天机道》[P11]与伪造条目[P99]论述半空折翅之象。';
  const gate5Warn = auditReadingDraft(chart, citationDraft, {
    allowedTags: ['P11', '《天机道终稿》'],
    strictCitations: false,
  });
  assert.equal(gate5Warn.passed, true);
  assert.ok(gate5Warn.warnings.some(w => w.gate === 'citation_integrity' && w.excerpt?.includes('[P99]')));
  assert.ok(!gate5Warn.warnings.some(w => w.excerpt?.includes('[P11]')));

  const gate5Strict = auditReadingDraft(chart, citationDraft, {
    allowedTags: ['P11'],
    strictCitations: true,
  });
  assert.equal(gate5Strict.passed, false);
  assert.ok(gate5Strict.errors.some(e => e.gate === 'citation_integrity'));

  // Gate 6: Medical Redline
  const medicalDraft = '疾厄宫偏弱，建议每日用当归15克、黄芪30克水煎服，并配合针灸足三里穴调理。';
  const gate6Res = auditReadingDraft(chart, medicalDraft);
  assert.equal(gate6Res.passed, false);
  assert.ok(gate6Res.errors.some(e => e.gate === 'medical_redline'));
});

test('renderChartAscii produces aligned 4x4 grid with exact CJK display widths and renderChartHtml outputs standalone dark-gold HTML', () => {
  const chart = generateChart(SAMPLE_BIRTH);
  const ascii = renderChartAscii(chart);
  const lines = ascii.split('\n');

  assert.ok(lines.length >= 25);
  const expectedWidth = displayWidth(lines[0]);
  assert.ok(expectedWidth > 80);
  for (let i = 0; i < lines.length; i++) {
    assert.equal(
      displayWidth(lines[i]),
      expectedWidth,
      `Line ${i} displayWidth mismatch (${displayWidth(lines[i])} vs ${expectedWidth}): ${lines[i]}`
    );
  }
  // Check top row [巳 午 未 申] and bottom row [寅 丑 子 亥]
  assert.match(ascii, /丁巳.*戊午.*己未.*庚申/);
  assert.match(ascii, /甲寅.*乙丑.*甲子.*癸亥/);
  assert.match(ascii, /命主:巨门/);
  assert.match(ascii, /身主:天相/);
  assert.match(ascii, /金四局/);
  assert.match(ascii, /四化\(癸\)/);

  const compactAscii = renderChartAscii(chart, { compact: true });
  const compactLines = compactAscii.split('\n');
  const compactWidth = displayWidth(compactLines[0]);
  for (let i = 0; i < compactLines.length; i++) {
    assert.equal(displayWidth(compactLines[i]), compactWidth);
  }

  const html = renderChartHtml(chart, { title: '测试单文件命盘' });
  assert.match(html, /<!doctype html>/i);
  assert.match(html, /测试单文件命盘/);
  assert.match(html, /#0d0b09/i);
  assert.match(html, /#d4a653/i);
  assert.match(html, /<script>/);
  assert.match(html, /三方四正/);
});

test('ziwei-cli executes all key subcommands and enforces audit exit codes 0 and 2', () => {
  // 1. --help
  const helpRun = runCliSubprocess(['--help']);
  assert.equal(helpRun.status, 0, helpRun.stderr);
  for (const cmd of ['chart', 'transit', 'sancai', 'synastry', 'infer-hour', 'search', 'audit', 'render-ascii', 'render-html']) {
    assert.ok(helpRun.stdout.includes(cmd), `Help missing subcommand ${cmd}`);
  }

  // 2. chart --json
  const chartRun = runCliSubprocess([
    'chart', '--birth', '2003-06-08', '--hour', '巳', '--gender', 'male', '--json',
  ]);
  assert.equal(chartRun.status, 0, chartRun.stderr);
  const chartJson = JSON.parse(chartRun.stdout);
  assert.equal(chartJson.chart.wuxingJuName, '金四局');
  assert.ok(Array.isArray(chartJson.diagnosis.starSystemVerdicts));
  assert.ok(chartJson.diagnosis.starSystemVerdicts.length >= 1);

  // 3. transit --json
  const transitRun = runCliSubprocess([
    'transit', '--birth', '2003-06-08', '--hour', '巳', '--gender', 'male', '--view', 'liunian', '--year', '2026', '--json',
  ]);
  assert.equal(transitRun.status, 0, transitRun.stderr);
  const transitJson = JSON.parse(transitRun.stdout);
  assert.equal(transitJson.view, 'liunian');
  assert.ok(typeof transitJson.timeline === 'string' && transitJson.timeline.length > 0);

  // 4. sancai --json
  const sancaiRun = runCliSubprocess([
    'sancai', '--birth', '2003-06-08', '--hour', '巳', '--gender', 'male',
    '--hair', 'right', '--city', '上海', '--kitchen', 'NW', '--toilet', 'S', '--json',
  ]);
  assert.equal(sancaiRun.status, 0, sancaiRun.stderr);
  const sancaiJson = JSON.parse(sancaiRun.stdout);
  assert.ok(sancaiJson.analysis);
  assert.ok(typeof sancaiJson.context === 'string');

  // 5. synastry --json
  const synastryRun = runCliSubprocess([
    'synastry', '--birth', '1990-05-15', '--hour', '辰', '--gender', 'male',
    '--b-birth', '1992-08-12', '--b-hour', '午', '--b-gender', 'female',
    '--relation', 'spouse', '--json',
  ]);
  assert.equal(synastryRun.status, 0, synastryRun.stderr);
  const synastryJson = JSON.parse(synastryRun.stdout);
  assert.equal(synastryJson.requestedRelation, 'spouse');
  assert.ok(synastryJson.analysis);

  // 6. infer-hour --all12 --json
  const inferRun = runCliSubprocess([
    'infer-hour', '--birth', '1990-05-15', '--gender', 'male',
    '--facts', '早年离家发展', '--all12', '--json',
  ]);
  assert.equal(inferRun.status, 0, inferRun.stderr);
  const inferJson = JSON.parse(inferRun.stdout);
  assert.equal(inferJson.candidates.length, 12, 'infer-hour --all12 must return all 12 birth-hour skeletons');

  // 7. search --json (must work without data/ziwei.db and must NOT create data/)
  const dbPathBefore = path.join(process.cwd(), 'data', 'ziwei.db');
  const hadDbBefore = fs.existsSync(dbPathBefore);
  const searchRun = runCliSubprocess([
    'search', '--q', '半空折翅', '--birth', '2003-06-08', '--hour', '巳', '--gender', 'male', '--limit', '5', '--json',
  ]);
  assert.equal(searchRun.status, 0, searchRun.stderr);
  const searchJson = JSON.parse(searchRun.stdout);
  assert.ok(Array.isArray(searchJson.videoEntries));
  assert.ok(Array.isArray(searchJson.librarySnippets));
  assert.ok(
    searchJson.videoEntries.length + searchJson.librarySnippets.length > 0,
    'Expected search results from docs/'
  );
  if (!hadDbBefore) {
    assert.equal(fs.existsSync(dbPathBefore), false, 'CLI search must NOT create data/ziwei.db');
  }

  // 8. audit exit 0 and exit 2
  const cleanAuditRun = runCliSubprocess([
    'audit', '--birth', '2003-06-08', '--hour', '巳', '--gender', 'male',
    '--draft', '命宫紫微(庙)破军(旺)[禄]坐丑，性格刚直决断，事业宜技术研发与实体制造，切勿替人担保借贷。',
    '--json',
  ]);
  assert.equal(cleanAuditRun.status, 0, cleanAuditRun.stderr);
  const cleanAuditJson = JSON.parse(cleanAuditRun.stdout);
  assert.equal(cleanAuditJson.passed, true);

  const failAuditRun = runCliSubprocess([
    'audit', '--birth', '2003-06-08', '--hour', '巳', '--gender', 'male',
    '--draft', '综上所述此盘好坏参半，且北派飞星见夫妻宫自化忌，建议用黄芪30克水煎服。',
    '--json',
  ]);
  assert.equal(failAuditRun.status, 2, `Expected exit 2 on failed audit, got ${failAuditRun.status}`);
  const failAuditJson = JSON.parse(failAuditRun.stdout);
  assert.equal(failAuditJson.passed, false);
  assert.ok(failAuditJson.errors.length >= 3);

  // 9. render-ascii + render-html --out
  const asciiRun = runCliSubprocess([
    'render-ascii', '--birth', '2003-06-08', '--hour', '巳', '--gender', 'male',
  ]);
  assert.equal(asciiRun.status, 0, asciiRun.stderr);
  assert.match(asciiRun.stdout, /紫微斗数 · 天机道命盘/);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ziwei-cli-test-'));
  try {
    const outHtml = path.join(tmpDir, 'chart.html');
    const htmlRun = runCliSubprocess([
      'render-html', '--birth', '2003-06-08', '--hour', '巳', '--gender', 'male',
      '--out', outHtml, '--title', '命令行单文件命盘',
    ]);
    assert.equal(htmlRun.status, 0, htmlRun.stderr);
    assert.ok(fs.existsSync(outHtml));
    const htmlContent = fs.readFileSync(outHtml, 'utf8');
    assert.match(htmlContent, /<!doctype html>/i);
    assert.match(htmlContent, /命令行单文件命盘/);

    // Also test --draft-file and --stdin on audit
    const draftPath = path.join(tmpDir, 'draft.txt');
    fs.writeFileSync(draftPath, '命宫紫微(庙)破军(旺)[禄]坐丑，只适合专注工程研发与独立承包，严防替人担保。', 'utf8');
    const fileAudit = runCliSubprocess([
      'audit', '--birth', '2003-06-08', '--hour', '巳', '--gender', 'male',
      '--draft-file', draftPath, '--json',
    ]);
    assert.equal(fileAudit.status, 0, fileAudit.stderr);

    const stdinAudit = runCliSubprocess(
      ['audit', '--birth', '2003-06-08', '--hour', '巳', '--gender', 'male', '--stdin', '--json'],
      '此盘机遇与挑战并存，好坏参半。'
    );
    assert.equal(stdinAudit.status, 2);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
