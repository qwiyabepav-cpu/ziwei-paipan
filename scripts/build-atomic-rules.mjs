#!/usr/bin/env node
/**
 * 零 API 确定性原子规则编译器：
 * 读取《天机道终稿》《听课笔记》、P01–P37 康奈尔笔记、三家合并精读终版、古籍与天纪精要，
 * 提炼 >= 300 条带结构化触发条件与真实出处引用的原子断语至 lib/ziwei/atomic-rules.json。
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DOCS_DIR = path.join(ROOT, 'docs', '命理资料');
const OUTPUT_PATH = path.join(ROOT, 'lib', 'ziwei', 'atomic-rules.json');

const MAJOR_STARS = [
  '紫微', '天机', '太阳', '武曲', '天同', '廉贞',
  '天府', '太阴', '贪狼', '巨门', '天相', '天梁', '七杀', '破军',
];

const LUCKY_AND_MINOR_STARS = [
  '左辅', '右弼', '文昌', '文曲', '天魁', '天钺',
  '禄存', '天马', '红鸾', '天喜', '天刑', '天姚',
  '孤辰', '寡宿', '天哭', '天虚',
];

const SHA_STARS = ['擎羊', '陀罗', '火星', '铃星', '地空', '地劫'];

const ALL_STARS = [...MAJOR_STARS, ...LUCKY_AND_MINOR_STARS, ...SHA_STARS];

const PALACE_NORMALIZATION = [
  ['命宫', /命[宫官]/g],
  ['身宫', /身[宫官]/g],
  ['兄弟宫', /兄弟[宫官]?/g],
  ['夫妻宫', /夫妻[宫官]?/g],
  ['子女宫', /子女[宫官]?/g],
  ['财帛宫', /财帛[宫官]?/g],
  ['疾厄宫', /疾厄[宫官]?/g],
  ['迁移宫', /迁移[宫官]?/g],
  ['交友宫', /(?:交友|仆役|朋友)[宫官]?/g],
  ['官禄宫', /(?:官禄|事业)[宫官]?/g],
  ['田宅宫', /田宅[宫官]?/g],
  ['福德宫', /福德[宫官]?/g],
  ['父母宫', /父母[宫官]?/g],
];

const CANONICAL_PALACES = PALACE_NORMALIZATION.map(([name]) => name);

const SIHUA_LIST = ['化禄', '化权', '化科', '化忌'];

const TOPIC_MATCHERS = [
  ['love', /感情|婚姻|夫妻|结婚|配偶|桃花|离婚|二婚|死别|生离|克夫|克妻|孤鸾|偏房|红鸾|天喜/],
  ['career', /官禄|事业|工作|当官|做官|公职|武职|文职|创业|老板|仕途|职场|从政|军警|将星/],
  ['wealth', /财帛|财运|赚钱|发财|钱财|禄存|禄马|化禄|破财|田宅|置产|合伙|经商|做生意|财库/],
  ['health', /疾厄|健康|生病|手术|脏腑|经络|中风|眼|胃|肝|心|肺|肾|脾|胆|大肠|血光|夭折|寿/],
  ['personality', /性格|个性|性情|脾气|心性|刚强|固执|孤僻|聪明|才艺/],
  ['family', /父母|兄弟|子女|六亲|儿子|女儿|父亲|母亲|双亡|离散|祖业/],
  ['daxian', /大限|大运|流年|十年|斗君|流月|流日|闰月|定生时/],
  ['overview', /命宫|格局|三方四正|空宫|三合|庙旺|落陷|帝座|长生/],
];

const FORBIDDEN_NOISE_RE = /(?:〔叠图〕|〔推断〕|〔板书〕|〔指代〕|待核|两路对不上|两路不一致|语音作|字幕作)/;
const MEDICAL_REDLINE_RE = /(?:\d+\s*[克钱两]|煎服|水煎|开[^。，；]{0,6}(?:药方|中药方|处方|方剂)|药方|汤方|处方|剂量|针灸[^。，；]{0,6}穴|艾灸[^。，；]{0,6}穴|生附子|生半夏|炙甘草|白带丸)/;
const EXTERNAL_SCHOOL_RE = /(?:北派飞星|飞星自化|自化[禄权科忌]|离心自化|向心自化|钦天四化|来因宫)/;
const NON_ZIWEI_ONLY_RE = /^(?:面相|手相|气色|六壬法|测字|属相|承浆穴|眼角纹|眉毛|鼻子|人中|头顶发旋|指纹)/;
const BILI_LINK_RE = /\[(\d{2}:\d{2}:\d{2}(?:[–-]\d{2}:\d{2}:\d{2})?)\]\((https:\/\/www\.bilibili\.com\/video\/[^)\s]+)\)/g;

const PATTERN_STAR_MAP = {
  紫府同宫: ['紫微', '天府'],
  紫府朝垣: ['紫微', '天府'],
  紫府坐垣: ['紫微', '天府'],
  七杀朝斗: ['七杀'],
  机月同梁: ['天机', '太阴', '天同', '天梁'],
  杀破狼: ['七杀', '破军', '贪狼'],
  武曲七杀: ['武曲', '七杀'],
  武杀: ['武曲', '七杀'],
  廉贪: ['廉贞', '贪狼'],
  廉破: ['廉贞', '破军'],
  巨日: ['巨门', '太阳'],
  日月反背: ['太阳', '太阴'],
  日月并明: ['太阳', '太阴'],
  日月同宫: ['太阳', '太阴'],
  日月夹命: ['太阳', '太阴'],
  火贪: ['火星', '贪狼'],
  铃贪: ['铃星', '贪狼'],
  禄马交驰: ['禄存', '天马'],
  月朗天门: ['太阴'],
  日照雷门: ['太阳'],
  日丽中天: ['太阳'],
  水澄桂萼: ['太阴'],
  英星入庙: ['破军'],
  雄宿朝元: ['廉贞'],
  泛水桃花: ['贪狼'],
  明珠出海: ['太阳', '太阴'],
  辅弼夹命: ['左辅', '右弼'],
  魁钺夹命: ['天魁', '天钺'],
  羊陀夹忌: ['擎羊', '陀罗'],
  空劫夹命: ['地空', '地劫'],
  马头带箭: ['擎羊'],
};

function normalizeZiweiText(raw) {
  return raw
    .replace(/紫薇/g, '紫微')
    .replace(/润月/g, '闰月')
    .replace(/天魅/g, '天魁')
    .replace(/钤星/g, '铃星')
    .replace(/紫府坐桓/g, '紫府朝垣')
    .replace(/(命|兄弟|夫妻|子女|财帛|疾厄|迁移|交友|仆役|官禄|事业|田宅|福德|父母|身)官/g, '$1宫')
    .replace(/事业宫/g, '官禄宫')
    .replace(/仆役宫|朋友宫/g, '交友宫')
    .trim();
}

function cleanCornellText(raw) {
  return raw
    .replace(/<img\b[^>]*>/gi, '')
    .replace(/（叠图[^（）]*）/g, '')
    .replace(/（[^（）]*?(?:待核|两路对不上|两路不一致|两路识别|语音作|字幕作|语音一栏|记入待核|按大意转述)[^（）]*）/g, '')
    .replace(/（[^）]*\[(?:\d{2}:\d{2}:\d{2}[^\]]*)\]\(https:\/\/www\.bilibili\.com\/[^)]+\)[^）]*）/g, '')
    .replace(/（\[?\d{2}:\d{2}:\d{2}[^）]*?帧）/g, '')
    .replace(BILI_LINK_RE, '')
    .replace(/[，,]?\s*第\s*\d+(?:[–-]\d+)?\s*帧/g, '')
    .replace(/（\s*）/g, '')
    .replace(/\(\s*\)/g, '')
    .replace(/〔口述〕\s*/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([，。；：！？、])/g, '$1')
    .replace(/([；。，])\s*\1+/g, '$1')
    .replace(/[，、\s]+$/, '')
    .trim();
}

function isCleanZiweiRuleText(text) {
  if (!text || text.length < 14 || text.length > 260) return false;
  if (FORBIDDEN_NOISE_RE.test(text)) return false;
  if (MEDICAL_REDLINE_RE.test(text)) return false;
  if (EXTERNAL_SCHOOL_RE.test(text)) return false;
  if (NON_ZIWEI_ONLY_RE.test(text)) return false;
  if (/字幕|本例|该案例|这个案例|这个盘|这张盘|此盘|那张盘|例[一二三四五]|\d{1,2}[-–—~]\d{1,2}|\d{2}\s*岁/.test(text)) return false;
  if (/小六壬|六神|青龙|朱雀|白虎|玄武|勾陈|螣蛇/.test(text) && !/紫微|命宫|四化|化忌/.test(text)) {
    return false;
  }
  if (/面相|手相|气色|印堂|眼角纹|眉毛|鱼尾纹|人中|鼻如|鼻头/.test(text) &&
      !ALL_STARS.some(s => text.replace(/紫微斗[数术]/g, '').includes(s)) &&
      !CANONICAL_PALACES.some(p => text.includes(p))) {
    return false;
  }
  return true;
}

function getBigramsSet(text) {
  const clean = text.replace(/[\s，。；：！？、“”‘’（）()\[\]【】「」]/g, '');
  const set = new Set();
  for (let i = 0; i < clean.length - 1; i += 1) {
    set.add(clean.slice(i, i + 2));
  }
  return set;
}

function bigramSimilarity(a, b) {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const bg of a) {
    if (b.has(bg)) inter += 1;
  }
  return inter / (a.size + b.size - inter);
}

function extractCondition(rawText) {
  const text = normalizeZiweiText(rawText);
  const textForStars = text.replace(/紫微斗[数术]/g, '');
  const condition = {};

  // 1. Stars mentioned (or implied by pattern names)
  const mentionedStars = [];
  const pushStar = (st) => {
    if (!mentionedStars.includes(st)) mentionedStars.push(st);
  };
  for (const st of ALL_STARS) {
    if (textForStars.includes(st)) pushStar(st);
  }
  for (const [pat, stars] of Object.entries(PATTERN_STAR_MAP)) {
    if (textForStars.includes(pat)) {
      for (const st of stars) pushStar(st);
    }
  }
  // Common shorthands like 辅弼 / 昌曲 / 魁钺 / 羊陀 / 火铃 / 空劫
  if (textForStars.includes('辅弼')) { pushStar('左辅'); pushStar('右弼'); }
  if (textForStars.includes('昌曲') || textForStars.includes('曲昌')) { pushStar('文昌'); pushStar('文曲'); }
  if (textForStars.includes('魁钺')) { pushStar('天魁'); pushStar('天钺'); }
  if (textForStars.includes('羊陀')) { pushStar('擎羊'); pushStar('陀罗'); }
  if (textForStars.includes('火铃')) { pushStar('火星'); pushStar('铃星'); }
  if (textForStars.includes('空劫')) { pushStar('地空'); pushStar('地劫'); }

  // 2. Palaces mentioned
  const matchedPalaces = [];
  for (const [palace, re] of PALACE_NORMALIZATION) {
    re.lastIndex = 0;
    if (re.test(text)) {
      matchedPalaces.push(palace);
    }
  }

  // Primary target palace: pick first concrete palace mention
  const explicitTarget = matchedPalaces.find(p =>
    new RegExp(`(?:^|在|居|入|坐|守|临|看|论|走|到|逢|入于|落于)?${p}`).test(text)
  );
  if (explicitTarget) {
    condition.targetPalace = explicitTarget;
  }

  // Detect ming-palace star requirement specifically
  const isMingRule =
    /守命|坐命|入命|在命宫|临命|命宫[^。，；]{0,6}(?:有|见|逢|坐|守)/.test(text) ||
    (condition.targetPalace === '命宫' && mentionedStars.length > 0 && matchedPalaces.length === 1);

  if (isMingRule && mentionedStars.length > 0) {
    condition.mingStars = mentionedStars.slice(0, 3);
    condition.targetPalace = '命宫';
  } else if (mentionedStars.length > 0) {
    const nonSha = mentionedStars.filter(s => !SHA_STARS.includes(s));
    if (nonSha.length > 0 && nonSha.length <= 4) {
      condition.anyPalaceStars = nonSha.slice(0, 3);
    } else if (mentionedStars.length <= 3) {
      condition.anyPalaceStars = mentionedStars;
    } else {
      condition.anyPalaceStars = mentionedStars.slice(0, 2);
    }
  }

  // 3. SiHua
  const sihua = SIHUA_LIST.filter(sh => text.includes(sh));
  if (sihua.length > 0) {
    condition.sihua = sihua;
  }

  // 4. Sha presence
  if (/无煞|不见煞|不逢煞|无六煞/.test(text)) {
    condition.shaPresent = false;
  } else if (
    /(?:逢煞|见煞|遇煞|带煞|有六煞|六煞|煞星|杀星|羊陀|火铃|空劫)/.test(text) ||
    SHA_STARS.some(s => textForStars.includes(s))
  ) {
    condition.shaPresent = true;
  }

  // 5. Brightness (only canonical 6 levels)
  const hasMiaoWang = /入庙|庙旺|均庙|皆庙|得庙/.test(text);
  const hasXian = /落陷|陷地|均陷|皆陷|同陷/.test(text);
  if (hasMiaoWang && !hasXian) {
    condition.brightness = /入庙/.test(text) && !/庙旺/.test(text) ? ['庙'] : ['庙', '旺'];
  } else if (hasXian && !hasMiaoWang) {
    condition.brightness = ['陷', '地'];
  }

  // 6. Topics
  const topics = [];
  for (const [topic, re] of TOPIC_MATCHERS) {
    if (re.test(text)) topics.push(topic);
  }
  if (topics.length === 0) topics.push('overview');
  condition.topics = topics;

  return condition;
}

function hasZiweiSignal(rawText) {
  const text = normalizeZiweiText(rawText).replace(/紫微斗[数术]/g, '');
  return (
    ALL_STARS.some(s => text.includes(s)) ||
    CANONICAL_PALACES.some(p => text.includes(p)) ||
    SIHUA_LIST.some(sh => text.includes(sh)) ||
    Object.keys(PATTERN_STAR_MAP).some(pat => text.includes(pat))
  );
}
function hasSpecificTrigger(condition) {
  return Boolean(
    (condition.mingStars && condition.mingStars.length > 0) ||
    (condition.anyPalaceStars && condition.anyPalaceStars.length > 0) ||
    condition.targetPalace ||
    (condition.sihua && condition.sihua.length > 0) ||
    condition.shaPresent !== undefined ||
    (condition.brightness && condition.brightness.length > 0)
  );
}

function buildRuleTitle(verdict, condition, fallbackTitle) {
  const parts = [];
  if (condition.targetPalace) parts.push(condition.targetPalace);
  const stars = condition.mingStars ?? condition.anyPalaceStars ?? [];
  if (stars.length > 0) parts.push(stars.join('·'));
  if (condition.sihua && condition.sihua.length > 0) parts.push(condition.sihua.join('/'));
  if (condition.brightness && condition.brightness.length > 0) {
    parts.push(condition.brightness.includes('陷') ? '落陷' : '庙旺');
  }
  const cleanV = verdict.replace(/[「」『』]/g, '').split(/[。；！？]/)[0]?.trim() ?? '';
  if (parts.length > 0) {
    const prefix = parts.join(' ');
    const tail = fallbackTitle && !fallbackTitle.includes(prefix) ? fallbackTitle : cleanV;
    if (tail && tail !== prefix) {
      return `${prefix}：${tail}`.slice(0, 44);
    }
    return prefix;
  }
  return (cleanV || fallbackTitle || '紫微通则').slice(0, 36);
}

// ── Parser 1: 07_三家合并精读终版 ─────────────────────────
function parseSanjiaFinal() {
  const dir = path.join(DOCS_DIR, '07_三家合并精读终版');
  if (!fs.existsSync(dir)) return [];
  const files = fs.readdirSync(dir)
    .filter(f => /^P\d+-三家终版断法\.md$/i.test(f) && !f.startsWith('P48'))
    .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));

  const rules = [];
  for (const file of files) {
    const ep = file.match(/^(P\d+)/i)[1].toUpperCase();
    const raw = fs.readFileSync(path.join(dir, file), 'utf8');
    const lines = raw.split(/\r?\n/);

    let inSection = false;
    let curSummary = '';
    let curQuote = '';
    let curCat = '';

    const flush = () => {
      if (!curSummary || curCat === '只针对某个命例') {
        curSummary = '';
        curQuote = '';
        curCat = '';
        return;
      }
      if (curCat !== '通用规则' && curCat !== '处世方法') {
        curSummary = '';
        curQuote = '';
        curCat = '';
        return;
      }

      const normSum = normalizeZiweiText(curSummary);
      const quoteClean = curQuote.replace(/^原话：/, '').replace(/[「」]/g, ' ').replace(/\s+/g, ' ').trim();
      const combined = `${normSum} ${quoteClean}`;
      if (!isCleanZiweiRuleText(normSum) || (quoteClean && !isCleanZiweiRuleText(quoteClean))) {
        curSummary = '';
        curQuote = '';
        curCat = '';
        return;
      }

      const condition = extractCondition(combined);
      if (!hasSpecificTrigger(condition)) {
        curSummary = '';
        curQuote = '';
        curCat = '';
        return;
      }

      const tier = curCat === '处世方法' ? 'wisdom' : 'rule';
      rules.push({
        title: buildRuleTitle(normSum, condition, ''),
        condition,
        verdict: normSum.slice(0, 220),
        quote: (quoteClean || normSum).slice(0, 220),
        source: `[${ep}] [三家终版]`,
        tier,
        weight: tier === 'rule' ? 1.4 : 1.05,
      });

      curSummary = '';
      curQuote = '';
      curCat = '';
    };

    for (const line of lines) {
      const t = line.trim();
      if (t === '## 倪师的断法') {
        inSection = true;
        continue;
      }
      if (t.startsWith('## ') && t !== '## 倪师的断法') {
        flush();
        inSection = false;
        continue;
      }
      if (!inSection) continue;

      if (t.startsWith('- ')) {
        flush();
        curSummary = t.slice(2).trim();
      } else if (t.startsWith('原话：')) {
        curQuote = t;
      } else if (t.startsWith('类别：')) {
        curCat = t.slice(3).trim();
      }
    }
    flush();
  }
  return rules;
}

// ── Parser 2: 04_倪海厦天纪视频精读/康奈尔笔记 ──────────────
function parseCornellNotes() {
  const dir = path.join(DOCS_DIR, '04_倪海厦天纪视频精读', '康奈尔笔记');
  if (!fs.existsSync(dir)) return [];
  const epDirs = fs.readdirSync(dir)
    .filter(d => /^P\d+$/i.test(d) && d !== 'P48')
    .sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));

  const rules = [];
  for (const ep of epDirs) {
    const filePath = path.join(dir, ep, `${ep}-康奈尔笔记.md`);
    if (!fs.existsSync(filePath)) continue;
    const raw = fs.readFileSync(filePath, 'utf8');
    const lines = raw.split(/\r?\n/);

    let mode = 'preamble';
    let summarySub = '';
    let skipSection = false;
    let skipSub = false;
    let currentSection = '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (line === '## 全集总结') { mode = 'summary'; summarySub = ''; continue; }
      if (line === '## 目录') { mode = 'toc'; continue; }
      if (line.startsWith('## ')) {
        mode = 'body';
        currentSection = cleanCornellText(line.replace(/^##\s+/, ''));
        skipSection = currentSection.includes('跳过') || currentSection.includes('非紫微');
        skipSub = false;
        continue;
      }
      if (line.startsWith('### ')) {
        mode = 'body';
        currentSection = cleanCornellText(line.replace(/^###\s+\d*\s*/, ''));
        skipSection = currentSection.includes('跳过') || currentSection.includes('非紫微');
        skipSub = false;
        continue;
      }

      if (mode === 'summary') {
        if (line === '**通用规则**') { summarySub = 'rule'; continue; }
        if (line === '**只在本例**') { summarySub = 'case'; continue; }
        if (line === '**不是排盘规则，是处世方法**') { summarySub = 'wisdom'; continue; }
        if ((summarySub === 'rule' || summarySub === 'wisdom') && line.startsWith('- ')) {
          const cleaned = cleanCornellText(line.slice(2));
          if (!isCleanZiweiRuleText(cleaned)) continue;
          const norm = normalizeZiweiText(cleaned);
          const condition = extractCondition(norm);
          if (!hasSpecificTrigger(condition)) continue;

          rules.push({
            title: buildRuleTitle(norm, condition, ''),
            condition,
            verdict: norm.slice(0, 220),
            quote: cleaned.slice(0, 220),
            source: `[${ep}]`,
            tier: summarySub,
            weight: summarySub === 'rule' ? 1.35 : 1.0,
          });
        }
        continue;
      }

      if (mode === 'body') {
        if (line === '**总结区**' || line === '**待核**') { skipSub = true; continue; }
        if (skipSection || skipSub) continue;

        const rowMatch = line.match(/^\|\s*\*\*(.+?)\*\*\s*\|\s*(.+?)\s*\|$/);
        if (!rowMatch) continue;
        const question = cleanCornellText(rowMatch[1]);
        if (!question || question.includes('跳过') || /本例|例[一二三四五]|^\d+岁/.test(question)) continue;
        // Keep only general principle Q&A rows (not specific case chart walkthroughs with pronouns/ages)
        if (!/什么叫|为什么|为何|怎么看|怎么算|如何|代表什么|主什么|在哪|同宫|入命|守命|化[禄权科忌]/.test(question)) {
          continue;
        }

        const oralParts = rowMatch[2]
          .split(/<br\s*\/?>/i)
          .map(s => s.trim())
          .filter(s => s.startsWith('〔口述〕'))
          .map(cleanCornellText)
          .filter(Boolean);
        if (oralParts.length === 0) continue;

        const joined = oralParts.join(' ');
        if (!isCleanZiweiRuleText(joined) || /[他她]/.test(joined)) continue;
        const norm = normalizeZiweiText(`${question} ${joined}`);
        if (!hasZiweiSignal(norm)) continue;
        const condition = extractCondition(norm);
        const hasStrongTrigger =
          (condition.mingStars?.length ?? 0) > 0 ||
          (condition.anyPalaceStars?.length ?? 0) > 0 ||
          (condition.sihua?.length ?? 0) > 0;
        if (!hasStrongTrigger) continue;

        rules.push({
          title: buildRuleTitle(question, condition, question),
          condition,
          verdict: `${question}：${normalizeZiweiText(joined)}`.slice(0, 200),
          quote: joined.slice(0, 200),
          source: `[${ep}]`,
          tier: 'oral',
          weight: 1.12,
        });
      }
    }
  }
  return rules;
}

// ── Parser 3: 01_你提供的教材/倪海厦-天纪-天机道-听课笔记.md ────────
function parseLectureNotes() {
  const filePath = path.join(DOCS_DIR, '01_你提供的教材', '倪海厦-天纪-天机道-听课笔记.md');
  if (!fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, 'utf8');
  const lines = raw.split(/\r?\n/);

  const rules = [];
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed.startsWith('- ')) continue;
    let body = trimmed.slice(2).trim();
    // Strip leading 【天机道xx页命盘】 tags into context if present
    body = body.replace(/^【天机道[^】]+】\s*/, '').trim();
    if (!isCleanZiweiRuleText(body) || /[他她]/.test(body)) continue;

    const norm = normalizeZiweiText(body);
    if (!hasZiweiSignal(norm)) {
      continue;
    }
    const condition = extractCondition(norm);
    if (!hasSpecificTrigger(condition)) continue;

    rules.push({
      title: buildRuleTitle(norm, condition, ''),
      condition,
      verdict: norm.slice(0, 220),
      quote: body.slice(0, 220),
      source: '《听课笔记》',
      tier: 'rule',
      weight: 1.3,
    });
  }
  return rules;
}

// ── Parser 4: 01_你提供的教材/倪海厦-天纪-天机道终稿-简体.md ─────────
function parseTextbookFinal() {
  const filePath = path.join(DOCS_DIR, '01_你提供的教材', '倪海厦-天纪-天机道终稿-简体.md');
  if (!fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, 'utf8');
  const lines = raw.split(/\r?\n/);
  const rules = [];

  // Core explicit textbook canons verified in lines 340-620
  const fixedCanons = [
    {
      title: '定生时诀：发旋偏位校时',
      verdict: '出生时辰按头顶发旋复核：子午卯酉偏左或居中，寅申巳亥偏右，辰戌丑未双旋或以上。',
      quote: '子午卯酉头上发旋偏左或居中；寅申巳亥偏右；辰戌丑未两个或以上。',
      condition: { topics: ['daxian', 'overview'] },
    },
    {
      title: '闰月口径：润月生人作下月论',
      verdict: '斗数排盘遇农历闰月生人，一律按下一农历月份安命宫、身宫及月系诸星。',
      quote: '附注：凡闰月生人，作下月论。',
      condition: { topics: ['daxian', 'overview'] },
    },
    {
      title: '十二宫逆排与大限顺逆铁律',
      verdict: '命宫起十二宫男女俱逆行；大限自命宫起，阳男阴女顺行、阴男阳女逆行。',
      quote: '按命宫，男女俱从逆转，切记莫顺行；从命宫起初行大限，阳男阴女顺行，阴男阳女逆行。',
      condition: { targetPalace: '命宫', topics: ['daxian', 'overview'] },
    },
    {
      title: '天伤永居交友、天使永居疾厄',
      verdict: '天伤星永远固定在交友（仆役）宫，主虚耗；天使星永远固定在疾厄宫，主灾祸。',
      quote: '注：天伤永在仆役宫。天使永在疾厄宫。',
      condition: { targetPalace: '疾厄宫', topics: ['health', 'overview'] },
    },
  ];
  for (const c of fixedCanons) {
    rules.push({
      ...c,
      source: '《天机道终稿》',
      tier: 'rule',
      weight: 1.45,
    });
  }

  // Parse star property rows from 《诸星分属南北斗五行并化吉凶一览表》 (lines ~712-745)
  const cleanCell = (s) => s.replace(/\s*\/\s*/g, '').replace(/\s+/g, '').trim();
  const tableStart = lines.findIndex(l => l.includes('诸星分属南北斗五行并化吉凶一览表'));
  if (tableStart >= 0) {
    const slice = lines.slice(tableStart, tableStart + 40);
    for (let i = 0; i < slice.length; i += 1) {
      if (!slice[i].startsWith('| 星名 |')) continue;
      const names = slice[i].split('|').slice(2, -1).map(cleanCell);
      let elements = [];
      let dous = [];
      let meanings = [];
      for (let j = i + 2; j < Math.min(slice.length, i + 6); j += 1) {
        if (!slice[j].startsWith('|')) break;
        const cells = slice[j].split('|').slice(1, -1).map(cleanCell);
        const label = cells[0];
        if (label.includes('五行')) elements = cells.slice(1);
        else if (label.includes('斗分')) dous = cells.slice(1);
        else if (label.includes('化') || label.includes('所主')) meanings = cells.slice(1);
      }
      for (let col = 0; col < names.length; col += 1) {
        let starName = normalizeZiweiText(names[col] ?? '');
        if (starName === '天问') starName = '天同'; // OCR fix in table header
        if (!ALL_STARS.includes(starName) && !['化禄', '化权', '化科', '化忌', '台辅', '封诰'].includes(starName)) {
          continue;
        }
        const elem = elements[col] || '';
        const dou = dous[col] || '';
        const mean = (meanings[col] || '').replace(/、/g, '、');
        if (!mean) continue;

        const descParts = [
          elem ? `五行属${elem}` : '',
          dou ? `斗分${dou}` : '',
          `主象：${mean}`,
        ].filter(Boolean);
        const verdict = `${starName}星本义（${descParts.join('，')}）。`;
        const condition = SIHUA_LIST.includes(starName)
          ? { sihua: [starName], topics: extractCondition(verdict).topics }
          : {
              anyPalaceStars: [starName],
              ...(SHA_STARS.includes(starName) ? { shaPresent: true } : {}),
              topics: extractCondition(verdict).topics,
            };

        rules.push({
          title: `${starName}星性：${mean}`,
          condition,
          verdict,
          quote: `${starName}｜${descParts.join('｜')}`,
          source: '《天机道终稿》',
          tier: 'rule',
          weight: 1.35,
        });
      }
    }
  }
  return rules;
}

// ── Parser 5: 08_古籍原文与三纪精要 ──────────────────────────
function parseClassicsAndEssentials() {
  const dir = path.join(DOCS_DIR, '08_古籍原文与三纪精要');
  if (!fs.existsSync(dir)) return [];

  const sources = [
    { file: '骨髓赋.md', source: '《骨髓赋》', tier: 'classic', weight: 1.2, maxLine: Infinity },
    { file: '紫微斗数全书精选.md', source: '《紫微斗数全书》', tier: 'classic', weight: 1.15, maxLine: Infinity },
    { file: '紫微斗数全集精选.md', source: '《紫微斗数全集》', tier: 'classic', weight: 1.15, maxLine: Infinity },
    { file: '天纪精要.md', source: '《天纪精要》', tier: 'rule', weight: 1.25, maxLine: 57 },
  ];

  const rules = [];
  for (const spec of sources) {
    const filePath = path.join(dir, spec.file);
    if (!fs.existsSync(filePath)) continue;
    const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/).slice(0, spec.maxLine);

    let heading = '';
    for (const rawLine of lines) {
      const t = rawLine.trim();
      if (t.startsWith('## ')) {
        heading = t.replace(/^##\s+/, '').split('·')[0].trim();
        continue;
      }
      if (t.startsWith('### ')) {
        heading = t.replace(/^###\s+/, '').split('（')[0].trim();
        continue;
      }

      let body = '';
      if (/^\d+\.\s+/.test(t)) {
        body = t.replace(/^\d+\.\s+/, '').trim();
      } else if (t.startsWith('- ') || t.startsWith('> 倪师语录：')) {
        body = t.replace(/^(?:-\s+|>\s*倪师语录：)/, '').trim();
      } else {
        continue;
      }

      // Split numbered items into individual concise sentence rules where possible
      const sentences = body
        .split(/(?<=[。！？])/)
        .map(s => s.trim())
        .filter(Boolean);

      const chunks = sentences.length > 1 ? sentences : [body];
      for (const s of chunks) {
        if (!isCleanZiweiRuleText(s)) continue;
        const norm = normalizeZiweiText(s);
        const condition = extractCondition(norm);
        if (!hasSpecificTrigger(condition)) continue;

        rules.push({
          title: buildRuleTitle(norm, condition, heading),
          condition,
          verdict: norm.slice(0, 220),
          quote: s.slice(0, 220),
          source: spec.source,
          tier: spec.tier,
          weight: spec.weight,
        });
      }
    }
  }
  return rules;
}

function main() {
  const rawRules = [
    ...parseTextbookFinal(),
    ...parseSanjiaFinal(),
    ...parseLectureNotes(),
    ...parseCornellNotes(),
    ...parseClassicsAndEssentials(),
  ];

  // Prioritize higher-weight canonical sources when deduplicating near-identical rules
  rawRules.sort((a, b) => b.weight - a.weight);

  const deduped = [];
  const acceptedBigrams = [];

  for (const r of rawRules) {
    const bg = getBigramsSet(r.verdict);
    if (bg.size < 6) continue;
    let isDup = false;
    for (const prev of acceptedBigrams) {
      if (bigramSimilarity(bg, prev) > 0.72) {
        isDup = true;
        break;
      }
    }
    if (isDup) continue;
    acceptedBigrams.push(bg);
    deduped.push({
      id: `ar-${String(deduped.length + 1).padStart(4, '0')}`,
      title: r.title,
      condition: r.condition,
      verdict: r.verdict,
      quote: r.quote,
      source: r.source,
      tier: r.tier,
      weight: Number(r.weight.toFixed(2)),
    });
  }

  // Final purity audit
  for (const rule of deduped) {
    const combined = `${rule.title} ${rule.verdict} ${rule.quote}`;
    if (FORBIDDEN_NOISE_RE.test(combined)) {
      throw new Error(`Purity error: noise marker in ${rule.id}`);
    }
    if (MEDICAL_REDLINE_RE.test(combined)) {
      throw new Error(`Purity error: medical redline in ${rule.id}`);
    }
  }

  const bySource = {};
  for (const r of deduped) {
    bySource[r.source] = (bySource[r.source] ?? 0) + 1;
  }

  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(deduped, null, 2) + '\n', 'utf8');

  console.log(`Built ${deduped.length} atomic rules -> ${path.relative(ROOT, OUTPUT_PATH)}`);
  console.log('Breakdown by source:', bySource);
}

main();
