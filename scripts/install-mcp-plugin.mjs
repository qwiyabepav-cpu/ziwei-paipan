import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildMcpApp } from '../mcp-app/build.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');

function parseArg(argv, key) {
  const prefix = `--${key}=`;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === `--${key}` && i + 1 < argv.length) {
      return argv[i + 1];
    }
    if (arg.startsWith(prefix)) {
      return arg.slice(prefix.length);
    }
  }
  return undefined;
}

function hasFlag(argv, key) {
  return argv.includes(`--${key}`);
}

const LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128" fill="none">
  <rect x="10" y="10" width="108" height="108" rx="24" fill="#191816" stroke="#C9A14E" stroke-width="3.5"/>
  <circle cx="64" cy="64" r="38" stroke="#C9A14E" stroke-width="2.5" stroke-dasharray="5 3"/>
  <circle cx="64" cy="64" r="28" fill="#F5F3EE" stroke="#C9A14E" stroke-width="2.2"/>
  <path d="M64 36A28 28 0 0 1 64 92a14 14 0 0 1 0-28 14 14 0 0 0 0-28Z" fill="#191816"/>
  <circle cx="64" cy="50" r="4.2" fill="#F5F3EE"/>
  <circle cx="64" cy="78" r="4.2" fill="#191816"/>
  <circle cx="64" cy="18" r="2.8" fill="#D45B4F"/>
  <circle cx="64" cy="110" r="2.8" fill="#C9A14E"/>
  <circle cx="18" cy="64" r="2.8" fill="#C9A14E"/>
  <circle cx="110" cy="64" r="2.8" fill="#C9A14E"/>
</svg>
`;

export async function installMcpPlugin(argv = process.argv.slice(2)) {
  const targetArg = parseArg(argv, 'target');
  const dataDirArg = parseArg(argv, 'data-dir');
  const rebuild = hasFlag(argv, 'rebuild');
  const targetDir = targetArg
    ? path.resolve(targetArg)
    : path.join(os.homedir(), '.gemini', 'config', 'plugins', 'ziwei-master');
  const persistentDataDir = dataDirArg
    ? path.resolve(dataDirArg)
    : path.join(os.homedir(), '.config', 'ziwei-paipan', 'mcp-data');

  fs.mkdirSync(persistentDataDir, { recursive: true });
  if (!targetArg && !dataDirArg) {
    const newProfilesPath = path.join(persistentDataDir, 'profiles.json');
    const legacyProfilesPath = path.join(
      os.homedir(),
      '.gemini',
      'antigravity',
      'plugin_data',
      'ziwei-master',
      'profiles.json',
    );
    if (!fs.existsSync(newProfilesPath) && fs.existsSync(legacyProfilesPath)) {
      fs.copyFileSync(legacyProfilesPath, newProfilesPath);
    }
  }

  const distDir = path.join(repoRoot, 'mcp-app', 'dist');
  const distServer = path.join(distDir, 'server.mjs');
  const distHtml = path.join(distDir, 'chart.html');

  if (rebuild || !fs.existsSync(distServer) || !fs.existsSync(distHtml)) {
    await buildMcpApp();
  }

  const binDir = path.join(targetDir, 'bin');
  const outDistDir = path.join(targetDir, 'dist');
  const skillDir = path.join(targetDir, 'skills', 'ziwei-master');
  const assetsDir = path.join(targetDir, 'assets');

  fs.mkdirSync(binDir, { recursive: true });
  fs.mkdirSync(outDistDir, { recursive: true });
  fs.mkdirSync(skillDir, { recursive: true });
  fs.mkdirSync(assetsDir, { recursive: true });

  // 1. Copy compiled MCP server & single-file chart UI
  fs.copyFileSync(distServer, path.join(outDistDir, 'server.mjs'));
  fs.copyFileSync(distHtml, path.join(outDistDir, 'chart.html'));

  // 2. Copy cross-harness skill
  const srcSkill = path.join(repoRoot, '.agents', 'skills', 'ziwei-master', 'SKILL.md');
  if (!fs.existsSync(srcSkill)) {
    throw new Error(`Missing skill file: ${srcSkill}`);
  }
  fs.copyFileSync(srcSkill, path.join(skillDir, 'SKILL.md'));

  // 3. Write executable launcher script
  const binScriptPath = path.join(binDir, 'ziwei-mcp-server');
  const binScript = [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    'SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"',
    'exec node "${SCRIPT_DIR}/../dist/server.mjs" "$@"',
    '',
  ].join('\n');
  fs.writeFileSync(binScriptPath, binScript, 'utf8');
  fs.chmodSync(binScriptPath, 0o755);

  // 4. Write logo asset
  fs.writeFileSync(path.join(assetsDir, 'logo.svg'), LOGO_SVG, 'utf8');

  // 5. Write plugin.json
  const pluginJson = {
    name: 'ziwei-master',
    displayName: '紫微宗师排盘',
    version: '1.0.0',
    description:
      '依倪海厦《天纪·天机道》三合派六档口径的紫微斗数交互排盘、盲推定生时、双盘合参与零Token红队审计工作室。',
    logo: 'assets/logo.svg',
    keywords: ['ziwei', '紫微斗数', '天纪', '天机道', 'mcp-app'],
    suggestedPrompts: [
      '打开紫微命盘侧边栏，帮我排 1990-05-15 午时男盘并精批大限流年',
      '我不知道具体出生时辰，请帮我根据特征盲推定生时',
      '检索《天机道》中关于廉贞化忌与空宫借星的原典断语',
    ],
  };
  fs.writeFileSync(
    path.join(targetDir, 'plugin.json'),
    JSON.stringify(pluginJson, null, 2) + '\n',
    'utf8',
  );

  // 6. Write mcp_config.json (dynamically detect data/ziwei.db)
  const localDbPath = path.resolve(repoRoot, 'data', 'ziwei.db');
  const envConfig = fs.existsSync(localDbPath) ? { ZIWEI_DB_PATH: localDbPath } : {};

  const mcpConfig = {
    mcpServers: {
      'ziwei-studio': {
        command: 'node',
        args: ['${PLUGIN_ROOT}/dist/server.mjs', `--data_dir=${persistentDataDir}`],
        ...(Object.keys(envConfig).length > 0 ? { env: envConfig } : {}),
        tools: {
          ziwei_open_chart: { eager: true },
          ziwei_infer_hour: { eager: true },
          ziwei_synastry: { eager: true },
          ziwei_search_library: { eager: true },
          ziwei_audit_draft: { eager: true },
          ziwei_sancai: { eager: true },
          ziwei_build_dossier: { eager: true },
          ziwei_divine: { eager: true },
        },
      },
    },
  };
  fs.writeFileSync(
    path.join(targetDir, 'mcp_config.json'),
    JSON.stringify(mcpConfig, null, 2) + '\n',
    'utf8',
  );

  return { targetDir, binScriptPath, dataDir: persistentDataDir };
}

const isMain =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === __filename;

if (isMain) {
  installMcpPlugin(process.argv.slice(2))
    .then(({ targetDir }) => {
      console.log(`[install-mcp-plugin] Installed ziwei-master plugin to ${targetDir}`);
    })
    .catch(err => {
      console.error('[install-mcp-plugin error]', err);
      process.exit(1);
    });
}
