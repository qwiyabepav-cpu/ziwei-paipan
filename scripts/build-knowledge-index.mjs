#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const NOTES_DIR = path.join(ROOT, 'docs', '命理资料', '04_倪海厦天纪视频精读', '康奈尔笔记');
const OUTPUT_PATH = path.join(ROOT, 'lib', 'ziwei', 'knowledge-index.json');

const BRANCHES = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];

const STAR_VOCAB = [
  '紫微', '天机', '太阳', '武曲', '天同', '廉贞',
  '天府', '太阴', '贪狼', '巨门', '天相', '天梁', '七杀', '破军',
  '左辅', '右弼', '文昌', '文曲', '天魁', '天钺',
  '擎羊', '陀罗', '火星', '铃星', '地空', '地劫',
  '禄存', '天马', '红鸾', '天喜', '天刑', '天姚', '孤辰', '寡宿', '天哭', '天虚',
];

const PALACE_ALIASES = [
  ['命宫', /命宫/],
  ['身宫', /身宫/],
  ['兄弟宫', /兄弟宫?/],
  ['夫妻宫', /夫妻宫?/],
  ['子女宫', /子女宫?/],
  ['财帛宫', /财帛宫?/],
  ['疾厄宫', /疾厄宫?/],
  ['迁移宫', /迁移宫?/],
  ['交友宫', /(?:交友|仆役|朋友)宫?/],
  ['官禄宫', /(?:官禄|事业)宫?/],
  ['田宅宫', /田宅宫?/],
  ['福德宫', /福德宫?/],
  ['父母宫', /父母宫?/],
];

const SIHUA_VOCAB = ['化禄', '化权', '化科', '化忌', '科权禄', '权禄', '双忌', '忌冲'];

const PATTERN_VOCAB = [
  '半空折翅', '杀破狼', '日月反背', '日月并明', '紫府同宫', '紫府朝垣',
  '紫府作垣', '紫府坐垣', '七杀朝斗', '机月同梁', '巨日', '火贪', '铃贪',
  '禄马交驰', '空宫', '武曲七杀', '武杀', '廉贪', '孤鸾', '英星入庙',
  '偏房', '月朗天门', '日照雷门', '明珠出海', '雄宿朝元', '日丽中天',
  '水澄桂萼', '魁钺夹命', '辅弼夹命', '科忌',
];

const TOPIC_RULES = [
  ['love', /夫妻|婚姻|结婚|配偶|桃花|红鸾|天喜|离婚|二婚|死别|生离|克夫|克妻|孤鸾|偏房|感情|合八字|丧偶|丧夫|丧妻/],
  ['career', /官禄|事业|工作|做官|公职|武职|文职|创业|老板|行业|仕途|当官/],
  ['wealth', /财帛|财运|赚钱|发财|钱财|禄存|禄马|化禄|破财|田宅|置产|合伙|经商|做生意/],
  ['health', /疾厄|健康|生病|手术|脏腑|经络|癌|中风|眼|大肠|肝|心|肺|肾|寿限|夭折|气色/],
  ['personality', /性格|个性|相貌|长相|面相|脾气|心性|眼袋|眉毛|鼻子|人中/],
  ['daxian', /大限|大运|十年|流年|小限|斗君|流月|流日/],
  ['overview', /命宫|总格|格局|三方四正|空宫|三合|庙旺|落陷/],
];

const BILI_LINK_RE = /\[(\d{2}:\d{2}:\d{2}(?:[–-]\d{2}:\d{2}:\d{2})?)\]\((https:\/\/www\.bilibili\.com\/video\/[^)\s]+)\)/g;

function extractFirstBilibili(text) {
  BILI_LINK_RE.lastIndex = 0;
  const m = BILI_LINK_RE.exec(text);
  return m ? { timestamp: m[1], bilibiliUrl: m[2] } : {};
}

function cleanText(raw) {
  let s = raw
    .replace(/<img\b[^>]*>/gi, '')
    .replace(/（叠图[^（）]*）/g, '')
    .replace(/（[^（）]*?(?:待核|两路对不上|两路不一致|两路识别|语音作|字幕作|语音一栏|记入待核|按大意转述)[^（）]*）/g, '')
    .replace(/[^。；]*?(?:待核|两路对不上|两路不一致|两路识别对不上|记入待核|说不清)[^。；]*[。；]?/g, '')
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
    .trim();

  // 去掉末尾多余连接标点或空格
  s = s.replace(/[，、\s]+$/, '').trim();
  return s;
}

function extractTags(fullText) {
  const ziweiBranches = [];
  const zwMatches = fullText.matchAll(/紫微(?:星)?[在居落守]?([子丑寅卯辰巳午未申酉戌亥])/g);
  for (const m of zwMatches) {
    if (BRANCHES.includes(m[1]) && !ziweiBranches.includes(m[1])) {
      ziweiBranches.push(m[1]);
    }
  }
  // 标题或小节名中的「紫微在卯 / 辰 / 巳」连写形式
  const seriesMatch = fullText.match(/紫微在([子丑寅卯辰巳午未申酉戌亥](?:\s*[\/、,，]\s*[子丑寅卯辰巳午未申酉戌亥])+)/);
  if (seriesMatch) {
    for (const ch of seriesMatch[1]) {
      if (BRANCHES.includes(ch) && !ziweiBranches.includes(ch)) ziweiBranches.push(ch);
    }
  }

  const stars = STAR_VOCAB.filter(st => fullText.includes(st));
  const palaces = PALACE_ALIASES.filter(([, re]) => re.test(fullText)).map(([name]) => name);
  const sihua = SIHUA_VOCAB.filter(sh => fullText.includes(sh));
  const patterns = PATTERN_VOCAB.filter(pat => fullText.includes(pat));
  const topics = TOPIC_RULES.filter(([, re]) => re.test(fullText)).map(([topic]) => topic);
  if (topics.includes('daxian')) {
    if (!topics.includes('liunian')) topics.push('liunian');
  }
  if (topics.length === 0) topics.push('overview');

  return { ziweiBranches, stars, palaces, sihua, patterns, topics };
}

function parseEpisodeFile(filePath) {
  const episode = path.basename(path.dirname(filePath));
  if (episode === 'P48') return null;

  const raw = fs.readFileSync(filePath, 'utf8');
  const lines = raw.split(/\r?\n/);

  const h1Line = lines.find(l => l.startsWith('# ')) ?? '';
  if (h1Line.includes('易经推命')) return null;

  const episodeTitle = h1Line
    .replace(/^#\s*P\d+\s*·\s*/, '')
    .replace(/（\d{2}:\d{2}:\d{2}.*$/, '')
    .trim();

  const entries = [];
  let seq = { rule: 0, oral: 0, wisdom: 0, case: 0 };

  let mode = 'preamble'; // preamble | summary | toc | body
  let summarySub = '';   // rule | wisdom | case
  let currentH2 = '';
  let currentH3 = '';
  let skipSection = false;
  let skipSubBlock = false; // 总结区 / 待核

  for (const rawLine of lines) {
    const line = rawLine.trim();

    if (line === '## 全集总结') {
      mode = 'summary';
      summarySub = '';
      continue;
    }
    if (line === '## 目录') {
      mode = 'toc';
      continue;
    }

    if (line.startsWith('## ')) {
      mode = 'body';
      currentH2 = cleanText(line.replace(/^##\s+/, ''));
      currentH3 = '';
      skipSection = currentH2.includes('跳过') || currentH2.includes('非紫微');
      skipSubBlock = false;
      continue;
    }

    if (line.startsWith('### ')) {
      mode = 'body';
      const headingText = cleanText(line.replace(/^###\s+\d+\s*/, ''));
      currentH3 = headingText;
      skipSection =
        currentH2.includes('跳过') ||
        currentH2.includes('非紫微') ||
        headingText.startsWith('跳过') ||
        headingText.includes('非紫微');
      skipSubBlock = false;
      continue;
    }

    if (mode === 'summary') {
      if (line === '**通用规则**') { summarySub = 'rule'; continue; }
      if (line === '**只在本例**') { summarySub = 'case'; continue; }
      if (line === '**不是排盘规则，是处世方法**') { summarySub = 'wisdom'; continue; }

      if (summarySub && line.startsWith('- ')) {
        const bulletRaw = line.slice(2).trim();
        // 过滤非紫微的六神/小六壬纯占断条目（避免 P01/P25/P37 非紫微片段混入）
        if (/^(?:小六壬|六神|青龙|朱雀|白虎|玄武|勾陈|螣蛇)/.test(bulletRaw) && !/紫微|命宫|四化|化忌|大限|流年/.test(bulletRaw)) {
          continue;
        }
        const { timestamp, bilibiliUrl } = extractFirstBilibili(bulletRaw);
        const content = cleanText(bulletRaw);
        if (content.length < 18) continue;

        seq[summarySub] += 1;
        entries.push({
          id: `${episode}-${summarySub}-${String(seq[summarySub]).padStart(2, '0')}`,
          episode,
          episodeTitle,
          section: '全集总结',
          tier: summarySub,
          content,
          ...(timestamp ? { timestamp } : {}),
          ...(bilibiliUrl ? { bilibiliUrl } : {}),
          tags: extractTags(content),
        });
      }
      continue;
    }

    if (mode === 'body') {
      if (line === '**总结区**' || line === '**待核**') {
        skipSubBlock = true;
        continue;
      }
      if (skipSection || skipSubBlock) continue;

      const rowMatch = line.match(/^\|\s*\*\*(.+?)\*\*\s*\|\s*(.+?)\s*\|$/);
      if (!rowMatch) continue;

      const question = cleanText(rowMatch[1]);
      if (question.includes('跳过') || question.includes('为什么不做笔记')) continue;

      const rawCell = rowMatch[2];
      const segments = rawCell.split(/<br\s*\/?>/i);
      const oralSegments = segments
        .map(seg => seg.trim())
        .filter(seg => seg.startsWith('〔口述〕'));

      if (oralSegments.length === 0) continue;

      const firstLink = extractFirstBilibili(oralSegments.join(' '));
      const cleanedClauses = oralSegments
        .map(cleanText)
        .filter(c => c.length > 0);
      const content = cleanedClauses.join(' ').replace(/\s+/g, ' ').trim();
      if (content.length < 18) continue;

      const sectionLabel = currentH3 || currentH2 || '正文';
      seq.oral += 1;
      entries.push({
        id: `${episode}-oral-${String(seq.oral).padStart(3, '0')}`,
        episode,
        episodeTitle,
        section: sectionLabel,
        tier: 'oral',
        question,
        content,
        ...(firstLink.timestamp ? { timestamp: firstLink.timestamp } : {}),
        ...(firstLink.bilibiliUrl ? { bilibiliUrl: firstLink.bilibiliUrl } : {}),
        tags: extractTags(`${sectionLabel} ${question} ${content}`),
      });
    }
  }

  return { episode, episodeTitle, entries };
}

function main() {
  if (!fs.existsSync(NOTES_DIR)) {
    throw new Error(`找不到康奈尔笔记目录: ${NOTES_DIR}`);
  }

  const dirs = fs
    .readdirSync(NOTES_DIR)
    .filter(name => /^P\d+$/i.test(name) && name !== 'P48')
    .sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));

  const allEntries = [];
  const sourceEpisodes = [];

  for (const dir of dirs) {
    const filePath = path.join(NOTES_DIR, dir, `${dir}-康奈尔笔记.md`);
    if (!fs.existsSync(filePath)) continue;
    const parsed = parseEpisodeFile(filePath);
    if (!parsed) continue;
    sourceEpisodes.push({ episode: parsed.episode, title: parsed.episodeTitle, count: parsed.entries.length });
    allEntries.push(...parsed.entries);
  }

  // 纯度硬校验
  const forbiddenMarkers = ['〔叠图〕', '〔推断〕', '〔板书〕', '〔指代〕', '待核'];
  for (const entry of allEntries) {
    const combined = `${entry.question ?? ''} ${entry.content}`;
    for (const marker of forbiddenMarkers) {
      if (combined.includes(marker)) {
        throw new Error(`纯度校验失败：条目 ${entry.id} 包含禁止标记 ${marker}`);
      }
    }
  }

  const counts = {
    total: allEntries.length,
    rule: allEntries.filter(e => e.tier === 'rule').length,
    oral: allEntries.filter(e => e.tier === 'oral').length,
    wisdom: allEntries.filter(e => e.tier === 'wisdom').length,
    case: allEntries.filter(e => e.tier === 'case').length,
  };

  const payload = {
    generatedAt: new Date().toISOString(),
    sourceEpisodes,
    counts,
    entries: allEntries,
  };

  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  console.log('Built knowledge index:', path.relative(ROOT, OUTPUT_PATH));
  console.log('Episodes:', sourceEpisodes.length, 'Counts:', counts);
}

main();
