#!/usr/bin/env node
/**
 * 从上游 Renhuai123/ziwei-doushu 拉取并精炼高质量纯文本资料至 docs/命理资料/：
 * - 06_天纪逐讲原话/      （16 讲完整带时间码原话，CC BY-NC-SA 4.0）
 * - 07_三家合并精读终版/   （P01-P37 三家合并最终版提炼的「倪师断法 / 呼应 / 摘要」，过滤评审噪音与缺失图链）
 * - 08_古籍原文与三纪精要/ （公版古籍《骨髓赋》《全集》《全书》及天纪/地纪/人纪结构化精要）
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const REPO_URL = 'https://github.com/Renhuai123/ziwei-doushu.git';
const RAW_BASE = 'https://raw.githubusercontent.com/Renhuai123/ziwei-doushu/main';

const TIANJI_FILES = [
  '2上.md',
  '3上.md',
  '4上.md',
  '5上.md',
  '6上.md',
  '7上.md',
  '8上.md',
  '9上.md',
  '10上.md',
  '11上.md',
  '12上.md',
  '13上.md',
  '14上.md',
  '15上.md',
  '19上_补充1.md',
  '24下_补充2.md',
  'LICENSE.md',
];

const FINAL_EPISODES = [
  'P01',
  'P03',
  'P05',
  'P07',
  'P09',
  'P11',
  'P13',
  'P15',
  'P17',
  'P19',
  'P21',
  'P23',
  'P25',
  'P27',
  'P29',
  'P37',
];

let sourceCloneDir = null;

function ensureSourceCloneDir() {
  if (sourceCloneDir) return sourceCloneDir;
  const argIdx = process.argv.indexOf('--source-dir');
  if (argIdx !== -1 && process.argv[argIdx + 1]) {
    sourceCloneDir = path.resolve(process.argv[argIdx + 1]);
    return sourceCloneDir;
  }
  const tmpClone = fs.mkdtempSync(path.join(os.tmpdir(), 'ziwei-upstream-git-'));
  console.log('[import-upstream] 正在稀疏克隆上游目标目录...');
  execFileSync(
    'git',
    ['clone', '--depth=1', '--filter=blob:none', '--sparse', REPO_URL, tmpClone],
    { stdio: 'inherit' }
  );
  execFileSync(
    'git',
    [
      '-C',
      tmpClone,
      'sparse-checkout',
      'set',
      'docs/tianji-ziwei',
      'research/nishi-video-reading-final/最终版',
      'lib/classics',
      'lib/nihai',
    ],
    { stdio: 'inherit' }
  );
  sourceCloneDir = tmpClone;
  return sourceCloneDir;
}

async function fetchText(relPath) {
  const cloneDir = ensureSourceCloneDir();
  const localFile = path.join(cloneDir, relPath);
  if (fs.existsSync(localFile)) {
    return fs.readFileSync(localFile, 'utf8');
  }
  const encoded = relPath.split('/').map(encodeURIComponent).join('/');
  const url = `${RAW_BASE}/${encoded}`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'ziwei-paipan-importer/1.0' },
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} for ${relPath}`);
  }
  return await res.text();
}

function writeFile(targetPath, content) {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, content.endsWith('\n') ? content : `${content}\n`, 'utf8');
}

function cleanTianjiLectureMd(raw, filename) {
  if (filename === 'LICENSE.md') return raw.trim();
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\u3000*<sub>([^<]+)<\/sub>/g, '（主题：$1）')
    .trim();
}

function distillFinalEpisodeMd(raw, ep) {
  const normalized = raw.replace(/\r\n/g, '\n');
  const titleMatch = normalized.match(/^#\s+(.+)$/m);
  const title = titleMatch ? titleMatch[1].trim() : `${ep} · 天纪紫微斗数三家合并最终版`;

  const summaryIdx = normalized.lastIndexOf('## 全集总结');
  if (summaryIdx === -1) {
    throw new Error(`${ep}: 未找到「## 全集总结」段落`);
  }
  const summarySection = normalized.slice(summaryIdx);

  const lines = summarySection.split('\n');
  const subsections = [];
  let curHeading = null;
  let curLines = [];

  for (const line of lines.slice(1)) {
    const h3 = line.match(/^###\s+(.+)$/);
    if (h3) {
      if (curHeading !== null) {
        subsections.push({ heading: curHeading, body: curLines.join('\n').trim() });
      }
      curHeading = h3[1].trim();
      curLines = [];
    } else if (curHeading !== null) {
      curLines.push(line);
    }
  }
  if (curHeading !== null) {
    subsections.push({ heading: curHeading, body: curLines.join('\n').trim() });
  }

  const KEEP_HEADINGS = new Set(['倪师的断法', '与前面几集的呼应', '留给下一集的摘要']);

  const parts = [
    `# ${title}（断法精炼版）`,
    '',
    `> 来源：上游 \`Renhuai123/ziwei-doushu\` \`research/nishi-video-reading-final/最终版/${ep}.md\`（三家合并核对最终版）。`,
    '> 本精炼档仅保留核对后的「倪师的断法（区分通用规则与个案命例）」「与前集呼应」与「本集核心摘要」，已剔除评审过程噪音及 AI 推测段落，供个人学习与 AI 原典检索。',
    '',
  ];

  let keptCount = 0;
  for (const sub of subsections) {
    if (!KEEP_HEADINGS.has(sub.heading)) continue;
    if (!sub.body) continue;

    const cleaned = sub.body
      .replace(/!\[[^\]]*\]\([^)]+\)/g, '')
      .replace(/^\s*-\s+\*\*(?:Astra|Kimi|DeepSeek|合并|综合|三家)\*\*\s*/gm, '\n- ')
      .replace(/\n\s*<br>\s*/g, '\n  ')
      .replace(/<br\s*\/?>/g, '\n  ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    if (!cleaned) continue;
    parts.push(`## ${sub.heading}`);
    parts.push('');
    parts.push(cleaned);
    parts.push('');
    keptCount += 1;
  }

  if (keptCount === 0) {
    throw new Error(`${ep}: 未提取到有效断法段落`);
  }

  return parts.join('\n').trim();
}

function renderClassicBookToMd(book, slug) {
  const out = [
    `# 《${book.title}》`,
    '',
    `> 朝代：${book.dynasty}｜作者：${book.author}｜来源：公版古籍（整理自 \`Renhuai123/ziwei-doushu/lib/classics/data/${slug}.ts\`）`,
    '',
    book.intro,
    '',
  ];

  for (const ch of book.chapters ?? []) {
    out.push(`## ${ch.title}`);
    if (ch.subtitle) {
      out.push('');
      out.push(`*${ch.subtitle}*`);
    }
    out.push('');
    for (const p of ch.paragraphs ?? []) {
      out.push(`${p.idx}. ${p.text}`);
      if (p.translation) out.push(`   - 白话：${p.translation}`);
      if (p.niNote) out.push(`   - 倪师注：${p.niNote}`);
    }
    out.push('');
  }
  return out.join('\n').trim();
}

function renderModulesToMd(title, intro, modules, extras = []) {
  const out = [`# ${title}`, '', intro, ''];

  for (const mod of modules ?? []) {
    out.push(`## ${mod.name}${mod.subtitle ? ` · ${mod.subtitle}` : ''}`);
    out.push('');
    if (mod.school || mod.lessons) {
      const meta = [mod.school ? `学派：${mod.school}` : '', mod.lessons ? `课时：${mod.lessons}` : '']
        .filter(Boolean)
        .join('｜');
      out.push(`> ${meta}`);
      out.push('');
    }
    if (mod.description) {
      out.push(mod.description);
      out.push('');
    }
    for (const d of mod.details ?? []) {
      out.push(`- ${d}`);
    }
    if (mod.details?.length) out.push('');
    if (mod.references?.length) {
      out.push(`参考典籍：${mod.references.join('、')}`);
      out.push('');
    }
    for (const ch of mod.chapters ?? []) {
      out.push(`### ${ch.title}${ch.subtitle ? `（${ch.subtitle}）` : ''}`);
      out.push('');
      if (ch.description) {
        out.push(ch.description);
        out.push('');
      }
      for (const kp of ch.keyPoints ?? []) {
        out.push(`- ${kp}`);
      }
      for (const q of ch.quotes ?? []) {
        out.push(`> 倪师语录：${q}`);
      }
      out.push('');
    }
  }

  for (const extra of extras) {
    out.push(extra);
    out.push('');
  }

  return out.join('\n').trim();
}

async function importTianjiLectures() {
  const outDir = path.join(ROOT, 'docs/命理资料/06_天纪逐讲原话');
  let totalBytes = 0;
  for (const file of TIANJI_FILES) {
    const raw = await fetchText(`docs/tianji-ziwei/${file}`);
    const cleaned = cleanTianjiLectureMd(raw, file);
    const target = path.join(outDir, file);
    writeFile(target, cleaned);
    totalBytes += Buffer.byteLength(cleaned, 'utf8');
  }
  console.log(`[06_天纪逐讲原话] 已导入 ${TIANJI_FILES.length} 个文件 (${(totalBytes / 1024).toFixed(1)} KB)`);
}

async function importFinalSummaries() {
  const outDir = path.join(ROOT, 'docs/命理资料/07_三家合并精读终版');
  let totalBytes = 0;
  const skipped = [];
  for (const ep of FINAL_EPISODES) {
    const raw = await fetchText(`research/nishi-video-reading-final/最终版/${ep}.md`);
    try {
      const distilled = distillFinalEpisodeMd(raw, ep);
      const target = path.join(outDir, `${ep}-三家终版断法.md`);
      writeFile(target, distilled);
      totalBytes += Buffer.byteLength(distilled, 'utf8');
    } catch (err) {
      skipped.push(err instanceof Error ? err.message : String(err));
    }
  }
  console.log(
    `[07_三家合并精读终版] 已精炼导入 ${FINAL_EPISODES.length - skipped.length}/${FINAL_EPISODES.length} 集 (${(totalBytes / 1024).toFixed(1)} KB)`
  );
  if (skipped.length > 0) {
    console.warn('[07_三家合并精读终版] 跳过:', skipped);
    if (skipped.length > 2) {
      throw new Error(`超过 2 集缺少全集总结: ${skipped.join('; ')}`);
    }
  }
}

async function importClassicsAndNihai() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ziwei-upstream-'));
  const outDir = path.join(ROOT, 'docs/命理资料/08_古籍原文与三纪精要');
  try {
    const tsFiles = [
      'lib/classics/types.ts',
      'lib/classics/data/gusuifu.ts',
      'lib/classics/data/quanji.ts',
      'lib/classics/data/quanshu.ts',
      'lib/nihai/types.ts',
      'lib/nihai/tianji.ts',
      'lib/nihai/diji.ts',
      'lib/nihai/renji.ts',
    ];
    for (const f of tsFiles) {
      const content = await fetchText(f);
      const localPath = path.join(tmpDir, f);
      writeFile(localPath, content);
    }

    const gsfMod = await import(pathToFileURL(path.join(tmpDir, 'lib/classics/data/gusuifu.ts')).href);
    const qjMod = await import(pathToFileURL(path.join(tmpDir, 'lib/classics/data/quanji.ts')).href);
    const qsMod = await import(pathToFileURL(path.join(tmpDir, 'lib/classics/data/quanshu.ts')).href);

    writeFile(path.join(outDir, '骨髓赋.md'), renderClassicBookToMd(gsfMod.guSuiFu, 'gusuifu'));
    writeFile(path.join(outDir, '紫微斗数全集精选.md'), renderClassicBookToMd(qjMod.ziWeiQuanJi, 'quanji'));
    writeFile(path.join(outDir, '紫微斗数全书精选.md'), renderClassicBookToMd(qsMod.ziWeiQuanShu, 'quanshu'));

    const tjMod = await import(pathToFileURL(path.join(tmpDir, 'lib/nihai/tianji.ts')).href);
    const djMod = await import(pathToFileURL(path.join(tmpDir, 'lib/nihai/diji.ts')).href);
    const rjMod = await import(pathToFileURL(path.join(tmpDir, 'lib/nihai/renji.ts')).href);

    const tjExtras = [];
    if (Array.isArray(tjMod.HEXAGRAMS) && tjMod.HEXAGRAMS.length > 0) {
      const lines = ['## 易经六十四卦精要', ''];
      for (const h of tjMod.HEXAGRAMS) {
        lines.push(`### 第 ${h.number} 卦 · ${h.name}（${h.composition}，上${h.upper}下${h.lower}）`);
        lines.push(`- 卦辞要点：${h.meaning}`);
        lines.push(`- 倪师讲解：${h.niInterpretation}`);
        lines.push(`- 断事要诀：${h.divination}`);
        lines.push('');
      }
      tjExtras.push(lines.join('\n').trim());
    }
    if (Array.isArray(tjMod.FENGSHUI_ENTRIES) && tjMod.FENGSHUI_ENTRIES.length > 0) {
      const lines = ['## 阳宅与堪舆精要', ''];
      for (const f of tjMod.FENGSHUI_ENTRIES) {
        lines.push(`### ${f.title}`);
        lines.push(f.description);
        for (const kp of f.keyPoints ?? []) lines.push(`- ${kp}`);
        lines.push('');
      }
      tjExtras.push(lines.join('\n').trim());
    }
    if (Array.isArray(tjMod.TIANJI_EPISODES) && tjMod.TIANJI_EPISODES.length > 0) {
      const lines = ['## 《天纪》课程集数总览', ''];
      for (const ep of tjMod.TIANJI_EPISODES) {
        lines.push(`- DVD ${ep.dvd}：前半「${ep.firstHalf}」／后半「${ep.secondHalf}」—— ${(ep.highlights ?? []).join('；')}`);
      }
      tjExtras.push(lines.join('\n').trim());
    }
    writeFile(
      path.join(outDir, '天纪精要.md'),
      renderModulesToMd(
        '倪海厦《天纪》体系精要',
        '> 整理自 `Renhuai123/ziwei-doushu/lib/nihai/tianji.ts`（MIT），涵盖三合紫微、易经象数与阳宅堪舆核心提纲。',
        tjMod.TIANJI_MODULES,
        tjExtras
      ).replace(
        '亮度系统（庙/旺/得/利/平/不/陷）影响星力发挥',
        '亮度系统（本工作台严格依《天机道》终稿六档：庙/旺/平/闲/陷/地）影响星力发挥'
      )
    );

    const djModules = djMod.DIJI_MODULES ?? Object.values(djMod).find(v => Array.isArray(v) && v[0]?.category === 'diji') ?? [];
    writeFile(
      path.join(outDir, '地纪精要.md'),
      renderModulesToMd(
        '倪海厦《地纪》堪舆精要',
        '> 整理自 `Renhuai123/ziwei-doushu/lib/nihai/diji.ts`（MIT），供地脉与阳宅方位参考。',
        djModules
      )
    );

    const rjModules = rjMod.RENJI_MODULES ?? Object.values(rjMod).find(v => Array.isArray(v) && v[0]?.category === 'renji') ?? [];
    const rjExtras = [];
    if (Array.isArray(rjMod.MEDICAL_ENTRIES) && rjMod.MEDICAL_ENTRIES.length > 0) {
      const lines = ['## 中医基础理论与健康条目（仅供个人阅读学习）', ''];
      for (const m of rjMod.MEDICAL_ENTRIES) {
        lines.push(`### ${m.title}`);
        if (m.description) lines.push(m.description);
        for (const kp of m.keyPoints ?? []) lines.push(`- ${kp}`);
        lines.push('');
      }
      rjExtras.push(lines.join('\n').trim());
    }
    writeFile(
      path.join(outDir, '人纪精要.md'),
      renderModulesToMd(
        '倪海厦《人纪》学习提纲',
        '> 整理自 `Renhuai123/ziwei-doushu/lib/nihai/renji.ts`（MIT）。**说明**：仅作个人典籍阅读学习，已按医疗安全规范排除在 AI 命理解盘自动召回之外。',
        rjModules,
        rjExtras
      )
    );

    const files = fs.readdirSync(outDir);
    const totalBytes = files.reduce((acc, f) => acc + fs.statSync(path.join(outDir, f)).size, 0);
    console.log(`[08_古籍原文与三纪精要] 已生成 ${files.length} 个文件 (${(totalBytes / 1024).toFixed(1)} KB): ${files.join(', ')}`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function main() {
  const hadCustomDir = process.argv.includes('--source-dir');
  try {
    await importTianjiLectures();
    await importFinalSummaries();
    await importClassicsAndNihai();
  } finally {
    if (!hadCustomDir && sourceCloneDir && fs.existsSync(sourceCloneDir)) {
      fs.rmSync(sourceCloneDir, { recursive: true, force: true });
    }
  }
}

main().catch(err => {
  console.error('[import-upstream] 失败:', err);
  process.exit(1);
});
