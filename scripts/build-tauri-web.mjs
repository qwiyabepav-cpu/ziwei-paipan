#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const stageDir = path.join(rootDir, '.tauri-web-stage');
const outDir = path.join(rootDir, 'out');

const REQUIRED_ITEMS = [
  'app',
  'components',
  'lib',
  'public',
  'package.json',
  'tsconfig.json',
  'next.config.js',
];

const OPTIONAL_ITEMS = [
  'tailwind.config.ts',
  'postcss.config.js',
  'next-env.d.ts',
];

function copyIntoStage(relPath, required) {
  const src = path.join(rootDir, relPath);
  if (!fs.existsSync(src)) {
    if (required) {
      throw new Error(`Missing required source path for Tauri web build: ${src}`);
    }
    return;
  }
  const dest = path.join(stageDir, relPath);
  fs.cpSync(src, dest, { recursive: true, dereference: true });
}

function main() {
  const srcNodeModules = path.join(rootDir, 'node_modules');
  if (!fs.existsSync(srcNodeModules)) {
    throw new Error(`node_modules not found at ${srcNodeModules}. Run npm install first.`);
  }
  const resolvedNodeModules = fs.realpathSync(srcNodeModules);

  console.log('[tauri-web] Preparing isolated staging directory...');
  fs.rmSync(stageDir, { recursive: true, force: true });
  fs.mkdirSync(stageDir, { recursive: true });

  try {
    for (const item of REQUIRED_ITEMS) {
      copyIntoStage(item, true);
    }
    for (const item of OPTIONAL_ITEMS) {
      copyIntoStage(item, false);
    }

    const stageNodeModules = path.join(stageDir, 'node_modules');
    const symlinkType = process.platform === 'win32' ? 'junction' : 'dir';
    fs.symlinkSync(resolvedNodeModules, stageNodeModules, symlinkType);

    // Strip server-only routes/modules inside the staging copy only.
    for (const serverOnly of ['app/api', 'middleware.ts', 'lib/server']) {
      fs.rmSync(path.join(stageDir, serverOnly), { recursive: true, force: true });
    }

    console.log('[tauri-web] Running static Next.js export (BUILD_TARGET=tauri)...');
    const buildEnv = {
      ...process.env,
      BUILD_TARGET: 'tauri',
      NEXT_TELEMETRY_DISABLED: process.env.NEXT_TELEMETRY_DISABLED ?? '1',
    };
    if (buildEnv.NODE_ENV && buildEnv.NODE_ENV !== 'production') {
      delete buildEnv.NODE_ENV;
    }

    const result = spawnSync('npx', ['next', 'build'], {
      cwd: stageDir,
      env: buildEnv,
      stdio: 'inherit',
      shell: process.platform === 'win32',
    });

    if (result.error) {
      throw result.error;
    }
    if (result.status !== 0) {
      throw new Error(`next build exited with status ${result.status ?? 'unknown'}`);
    }

    const stagedOut = path.join(stageDir, 'out');
    const stagedIndex = path.join(stagedOut, 'index.html');
    if (!fs.existsSync(stagedIndex)) {
      throw new Error(`Static export did not produce ${stagedIndex}`);
    }

    console.log('[tauri-web] Copying exported bundle to ./out/...');
    fs.rmSync(outDir, { recursive: true, force: true });
    fs.cpSync(stagedOut, outDir, { recursive: true });

    const finalIndex = path.join(outDir, 'index.html');
    if (!fs.existsSync(finalIndex)) {
      throw new Error(`Build verification failed: ${finalIndex} is missing`);
    }

    console.log(`[tauri-web] Static export ready at ${outDir}`);
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}

try {
  main();
} catch (err) {
  console.error('[tauri-web] Build failed:', err instanceof Error ? err.message : err);
  process.exit(1);
}
