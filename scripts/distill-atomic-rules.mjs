#!/usr/bin/env node
/**
 * 可断点续跑的离线 Claude 原子规则提炼脚本（仅人工显式执行时调用 Anthropic API）。
 * 支持 --help / --limit / --resume / --dry-run / --out / --model。
 * 测试与构建阶段绝不触发网络请求。
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DEFAULT_OUT = path.join(ROOT, 'lib', 'ziwei', 'atomic-rules.distilled.json');
const DEFAULT_CHECKPOINT = path.join(ROOT, 'lib', 'ziwei', '.atomic-distill-checkpoint.json');

const MEDICAL_REDLINE_RE = /(?:\d+\s*[克钱两]|煎服|水煎|开[^。，；]{0,6}(?:药方|中药方|处方|方剂)|药方|汤方|处方|剂量|针灸[^。，；]{0,6}穴|艾灸[^。，；]{0,6}穴)/;
const EXTERNAL_SCHOOL_RE = /(?:北派飞星|飞星自化|自化[禄权科忌]|离心自化|向心自化|钦天四化|来因宫)/;

function printHelp() {
  console.log(`Usage: node scripts/distill-atomic-rules.mjs [options]

Options:
  --limit <N>       Maximum number of source chunks to distill in this run (default: 20)
  --resume          Resume from checkpoint file and skip already distilled chunks
  --dry-run         Parse source chunks and print pending count without calling Claude API
  --out <path>      Output JSON path (default: lib/ziwei/atomic-rules.distilled.json)
  --checkpoint <p>  Checkpoint JSON path (default: lib/ziwei/.atomic-distill-checkpoint.json)
  --model <name>    Claude model override (default: process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-20250514')
  -h, --help        Show this help message and exit
`);
}

function parseArgs(argv) {
  const opts = {
    limit: 20,
    resume: false,
    dryRun: false,
    help: false,
    outPath: DEFAULT_OUT,
    checkpointPath: DEFAULT_CHECKPOINT,
    model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-20250514',
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      opts.help = true;
    } else if (arg === '--resume') {
      opts.resume = true;
    } else if (arg === '--dry-run') {
      opts.dryRun = true;
    } else if (arg === '--limit' && argv[i + 1]) {
      const n = Number.parseInt(argv[++i], 10);
      if (Number.isFinite(n) && n > 0) opts.limit = n;
    } else if (arg === '--out' && argv[i + 1]) {
      opts.outPath = path.resolve(argv[++i]);
    } else if (arg === '--checkpoint' && argv[i + 1]) {
      opts.checkpointPath = path.resolve(argv[++i]);
    } else if (arg === '--model' && argv[i + 1]) {
      opts.model = argv[++i];
    }
  }
  return opts;
}

function collectCandidateChunks() {
  const docsDir = path.join(ROOT, 'docs', '命理资料');
  const sources = [
    { rel: '01_你提供的教材/倪海厦-天纪-天机道终稿-简体.md', tag: '《天机道终稿》' },
    { rel: '01_你提供的教材/倪海厦-天纪-天机道-听课笔记.md', tag: '《听课笔记》' },
    { rel: '08_古籍原文与三纪精要/骨髓赋.md', tag: '《骨髓赋》' },
    { rel: '08_古籍原文与三纪精要/紫微斗数全书精选.md', tag: '《紫微斗数全书》' },
    { rel: '08_古籍原文与三纪精要/紫微斗数全集精选.md', tag: '《紫微斗数全集》' },
  ];

  const mergedDir = path.join(docsDir, '07_三家合并精读终版');
  if (fs.existsSync(mergedDir)) {
    for (const f of fs.readdirSync(mergedDir).sort()) {
      if (/^P\d+-三家终版断法\.md$/i.test(f) && !f.startsWith('P48')) {
        const ep = f.match(/^(P\d+)/i)[1].toUpperCase();
        sources.push({ rel: `07_三家合并精读终版/${f}`, tag: `[${ep}] [三家终版]` });
      }
    }
  }

  const chunks = [];
  for (const src of sources) {
    const abs = path.join(docsDir, src.rel);
    if (!fs.existsSync(abs)) continue;
    const content = fs.readFileSync(abs, 'utf8');
    const paras = content.split(/\n{2,}/).map(p => p.trim()).filter(p => p.length >= 40 && p.length <= 1600);
    for (let i = 0; i < paras.length; i += 1) {
      const text = paras[i];
      if (/\|[\s:-]+\|/.test(text)) continue; // skip markdown tables
      if (MEDICAL_REDLINE_RE.test(text) || EXTERNAL_SCHOOL_RE.test(text)) continue;
      if (!/(?:紫微|天机|太阳|武曲|天同|廉贞|天府|太阴|贪狼|巨门|天相|天梁|七杀|破军|命宫|夫妻宫|财帛宫|官禄宫|化[禄权科忌])/.test(text)) {
        continue;
      }
      const id = crypto.createHash('sha256').update(`${src.rel}#${i}:${text.slice(0, 80)}`).digest('hex').slice(0, 12);
      chunks.push({ id, relPath: src.rel, sourceTag: src.tag, text });
    }
  }
  return chunks;
}

function loadCheckpoint(checkpointPath) {
  if (!fs.existsSync(checkpointPath)) {
    return { processedIds: [], rules: [] };
  }
  try {
    const data = JSON.parse(fs.readFileSync(checkpointPath, 'utf8'));
    return {
      processedIds: Array.isArray(data.processedIds) ? data.processedIds : [],
      rules: Array.isArray(data.rules) ? data.rules : [],
    };
  } catch {
    return { processedIds: [], rules: [] };
  }
}

function saveCheckpoint(checkpointPath, state) {
  fs.mkdirSync(path.dirname(checkpointPath), { recursive: true });
  fs.writeFileSync(checkpointPath, JSON.stringify(state, null, 2) + '\n', 'utf8');
}

function validateDistilledRule(raw, fallbackSource) {
  if (!raw || typeof raw !== 'object') return null;
  const verdict = String(raw.verdict ?? '').trim();
  const quote = String(raw.quote ?? '').trim();
  const title = String(raw.title ?? '').trim();
  if (!verdict || !quote || !title) return null;
  const combined = `${title} ${verdict} ${quote}`;
  if (MEDICAL_REDLINE_RE.test(combined) || EXTERNAL_SCHOOL_RE.test(combined)) return null;

  return {
    title,
    condition: raw.condition && typeof raw.condition === 'object' ? raw.condition : { topics: ['overview'] },
    verdict,
    quote,
    source: String(raw.source || fallbackSource),
    tier: ['rule', 'oral', 'wisdom', 'classic'].includes(raw.tier) ? raw.tier : 'rule',
    weight: Number.isFinite(Number(raw.weight)) ? Number(raw.weight) : 1.25,
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    process.exit(0);
  }

  const allChunks = collectCandidateChunks();
  const state = opts.resume ? loadCheckpoint(opts.checkpointPath) : { processedIds: [], rules: [] };
  const processedSet = new Set(state.processedIds);
  const pending = allChunks.filter(c => !processedSet.has(c.id)).slice(0, opts.limit);

  if (opts.dryRun) {
    console.log(
      JSON.stringify({
        mode: 'dry-run',
        totalCandidateChunks: allChunks.length,
        alreadyProcessed: processedSet.size,
        pendingInLimit: pending.length,
        existingRules: state.rules.length,
        outPath: opts.outPath,
      }, null, 2),
    );
    process.exit(0);
  }

  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) {
    console.error('Error: ANTHROPIC_API_KEY is required when running without --help or --dry-run.');
    process.exit(1);
  }

  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const client = new Anthropic({
    apiKey,
    ...(process.env.ANTHROPIC_BASE_URL ? { baseURL: process.env.ANTHROPIC_BASE_URL } : {}),
  });

  for (const chunk of pending) {
    const prompt = `你是精通倪海厦《天纪·天机道》的三合派紫微斗数整理专家。请从以下原文段落中提炼 0–3 条纯正的通用原子断语（禁止个案流水账、禁止北派飞星自化、禁止中药剂量/针灸处方、亮度只用庙/旺/平/闲/陷/地六档）。
严格输出 JSON 数组，每项格式：
{"title":"标题","condition":{"mingStars":[],"anyPalaceStars":[],"targetPalace":"","sihua":[],"shaPresent":false,"brightness":[],"topics":["overview"]},"verdict":"简明铁口断语","quote":"原文核心原句","source":"${chunk.sourceTag}","tier":"rule","weight":1.3}

原文（来源 ${chunk.sourceTag}）：
${chunk.text}`;

    const resp = await client.messages.create({
      model: opts.model,
      max_tokens: 1500,
      messages: [{ role: 'user', content: prompt }],
    });

    const textOut = resp.content
      .filter(b => b.type === 'text')
      .map(b => b.text)
      .join('\n');
    const jsonMatch = textOut.match(/\[[\s\S]*\]/);
    if (jsonMatch) {
      try {
        const parsed = JSON.parse(jsonMatch[0]);
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            const valid = validateDistilledRule(item, chunk.sourceTag);
            if (valid) state.rules.push(valid);
          }
        }
      } catch {
        // Skip malformed chunk response and still checkpoint progress
      }
    }

    state.processedIds.push(chunk.id);
    saveCheckpoint(opts.checkpointPath, state);
  }

  const finalRules = state.rules.map((r, i) => ({
    id: `distilled-${String(i + 1).padStart(4, '0')}`,
    ...r,
  }));
  fs.mkdirSync(path.dirname(opts.outPath), { recursive: true });
  fs.writeFileSync(opts.outPath, JSON.stringify(finalRules, null, 2) + '\n', 'utf8');
  console.log(`Distilled ${finalRules.length} rules (${pending.length} chunks processed) -> ${opts.outPath}`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
