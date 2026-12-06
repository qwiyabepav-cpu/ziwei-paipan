import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');
const distDir = path.join(__dirname, 'dist');

const require = createRequire(import.meta.url);
const esbuild = require(path.join(repoRoot, 'node_modules', 'esbuild'));

const MAX_HTML_BYTES = 500 * 1024;

/** Keep only `en` and `zh-CN` from zod/v4/locales so browser bundle stays well under 500 KB. */
const trimZodLocalesPlugin = {
  name: 'trim-zod-locales',
  setup(build) {
    build.onLoad({ filter: /zod[/\\]v4[/\\]locales[/\\]index\.(js|cjs)$/ }, args => {
      const dir = path.dirname(args.path);
      return {
        contents: `export { default as en } from "./en.js";\nexport { default as zhCN } from "./zh-CN.js";\n`,
        loader: 'js',
        resolveDir: dir,
      };
    });
  },
};

export async function buildMcpApp() {
  fs.mkdirSync(distDir, { recursive: true });

  // 1. Bundle browser UI JS
  const uiJsResult = await esbuild.build({
    entryPoints: [path.join(__dirname, 'ui', 'chart-app.ts')],
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    target: ['es2020'],
    minify: true,
    charset: 'utf8',
    legalComments: 'none',
    plugins: [trimZodLocalesPlugin],
  });
  const bundledJs = uiJsResult.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');

  // 2. Minify UI CSS
  const rawCss = fs.readFileSync(path.join(__dirname, 'ui', 'chart-app.css'), 'utf8');
  const cssResult = await esbuild.transform(rawCss, {
    loader: 'css',
    minify: true,
  });
  const bundledCss = cssResult.code.replace(/<\/style/gi, '<\\/style');

  // 3. Assemble single-file CSP-clean HTML
  const templateHtml = fs.readFileSync(path.join(__dirname, 'ui', 'index.html'), 'utf8');
  const finalHtml = templateHtml
    .replace('<!-- __INLINE_CSS__ -->', () => `<style>${bundledCss}</style>`)
    .replace('<!-- __INLINE_JS__ -->', () => `<script>${bundledJs}</script>`);

  const htmlBytes = Buffer.byteLength(finalHtml, 'utf8');
  if (htmlBytes >= MAX_HTML_BYTES) {
    throw new Error(
      `mcp-app/dist/chart.html size ${htmlBytes} bytes exceeds 500 KB limit (${MAX_HTML_BYTES} bytes)`,
    );
  }

  const chartHtmlPath = path.join(distDir, 'chart.html');
  fs.writeFileSync(chartHtmlPath, finalHtml, 'utf8');

  // 4. Bundle stdio MCP server into standalone Node ESM bundle
  const serverBanner = [
    "import { createRequire as __ziweiCreateRequire } from 'node:module';",
    "import { fileURLToPath as __ziweiFileURLToPath } from 'node:url';",
    "import { dirname as __ziweiDirname } from 'node:path';",
    'const require = __ziweiCreateRequire(import.meta.url);',
    'const __filename = __ziweiFileURLToPath(import.meta.url);',
    'const __dirname = __ziweiDirname(__filename);',
  ].join('\n');

  const serverOutPath = path.join(distDir, 'server.mjs');
  await esbuild.build({
    entryPoints: [path.join(__dirname, 'server.ts')],
    outfile: serverOutPath,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: ['node20'],
    minify: false,
    external: ['node:*'],
    alias: {
      '@': repoRoot,
    },
    banner: {
      js: serverBanner,
    },
  });

  const serverBytes = fs.statSync(serverOutPath).size;
  return {
    chartHtmlPath,
    htmlBytes,
    htmlKb: Number((htmlBytes / 1024).toFixed(1)),
    serverOutPath,
    serverBytes,
    serverKb: Number((serverBytes / 1024).toFixed(1)),
  };
}

const isMain =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === __filename;

if (isMain) {
  buildMcpApp()
    .then(stats => {
      console.log(
        `[mcp-app/build] chart.html=${stats.htmlKb} KB (${stats.htmlBytes} B), server.mjs=${stats.serverKb} KB`,
      );
    })
    .catch(err => {
      console.error('[mcp-app/build error]', err);
      process.exit(1);
    });
}
