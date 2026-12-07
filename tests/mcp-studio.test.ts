import assert from 'node:assert/strict';
import { spawn, execFileSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import test from 'node:test';
import * as sqliteDb from '../lib/server/db';

const REPO_ROOT = path.resolve(__dirname, '..');
const BUILD_SCRIPT = path.join(REPO_ROOT, 'mcp-app', 'build.mjs');
const DIST_HTML = path.join(REPO_ROOT, 'mcp-app', 'dist', 'chart.html');
const DIST_SERVER = path.join(REPO_ROOT, 'mcp-app', 'dist', 'server.mjs');
const INSTALL_SCRIPT = path.join(REPO_ROOT, 'scripts', 'install-mcp-plugin.mjs');

interface JsonRpcResponse {
  jsonrpc: '2.0';
  id?: number;
  result?: Record<string, unknown>;
  error?: { code: number; message: string; data?: unknown };
}

class StdioMcpClient {
  private proc: ChildProcessWithoutNullStreams;
  private nextId = 1;
  private pending = new Map<
    number,
    { resolve: (res: JsonRpcResponse) => void; reject: (err: Error) => void }
  >();
  private stderrChunks: string[] = [];

  constructor(
    command: string,
    args: string[],
    cwd = '/tmp',
    envOverrides: Record<string, string> = {},
  ) {
    this.proc = spawn(command, args, {
      cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, ZIWEI_DB_PATH: '', ...envOverrides },
    });

    const rl = readline.createInterface({ input: this.proc.stdout });
    rl.on('line', line => {
      const trimmed = line.trim();
      if (!trimmed) return;
      try {
        const msg = JSON.parse(trimmed) as JsonRpcResponse;
        if (typeof msg.id === 'number' && this.pending.has(msg.id)) {
          const handler = this.pending.get(msg.id)!;
          this.pending.delete(msg.id);
          handler.resolve(msg);
        }
      } catch {
        // Ignore non-JSON lines if any
      }
    });

    this.proc.stderr.on('data', chunk => {
      this.stderrChunks.push(String(chunk));
    });

    this.proc.on('exit', code => {
      for (const [, handler] of this.pending) {
        handler.reject(
          new Error(`MCP server exited prematurely (code=${code}): ${this.stderrChunks.join('')}`),
        );
      }
      this.pending.clear();
    });
  }

  request(method: string, params?: Record<string, unknown>): Promise<JsonRpcResponse> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`Timeout waiting for ${method} (stderr: ${this.stderrChunks.join('')})`));
        }
      }, 15000);

      this.pending.set(id, {
        resolve: res => {
          clearTimeout(timer);
          resolve(res);
        },
        reject: err => {
          clearTimeout(timer);
          reject(err);
        },
      });

      const payload = JSON.stringify({
        jsonrpc: '2.0',
        id,
        method,
        ...(params !== undefined ? { params } : {}),
      });
      this.proc.stdin.write(`${payload}\n`);
    });
  }

  notify(method: string, params?: Record<string, unknown>): void {
    const payload = JSON.stringify({
      jsonrpc: '2.0',
      method,
      ...(params !== undefined ? { params } : {}),
    });
    this.proc.stdin.write(`${payload}\n`);
  }

  async close(): Promise<void> {
    this.proc.stdin.end();
    await new Promise<void>(resolve => {
      const timer = setTimeout(() => {
        this.proc.kill('SIGKILL');
        resolve();
      }, 2000);
      this.proc.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
}

test('mcp-app build produces CSP-compliant single-file chart.html < 500 KB and standalone server.mjs', () => {
  execFileSync(process.execPath, [BUILD_SCRIPT], { cwd: REPO_ROOT, stdio: 'pipe' });

  assert.ok(fs.existsSync(DIST_HTML), 'chart.html should be generated');
  assert.ok(fs.existsSync(DIST_SERVER), 'server.mjs should be generated');

  const html = fs.readFileSync(DIST_HTML, 'utf8');
  const htmlBytes = Buffer.byteLength(html, 'utf8');
  assert.ok(htmlBytes > 10 * 1024, 'chart.html should not be empty');
  assert.ok(htmlBytes < 500 * 1024, `chart.html (${htmlBytes} B) must be < 500 KB`);
  assert.match(html, /<!doctype html>/i);
  assert.match(html, /<style>[\s\S]+<\/style>/);
  assert.match(html, /<script>[\s\S]+<\/script>/);

  // Strict CSP: no external http(s) <script> or <link> tags
  assert.equal(/<script[^>]+src\s*=\s*["']https?:/i.test(html), false, 'no external <script src>');
  assert.equal(/<link[^>]+href\s*=\s*["']https?:/i.test(html), false, 'no external <link href>');
  assert.equal(html.includes('极限会诊'), false, 'chart.html should not contain 极限会诊');
  assert.match(html, /普通/);
  assert.match(html, /🔥 极限/);
  const decodedHtml = html.replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) =>
    String.fromCodePoint(Number.parseInt(hex, 16)),
  );
  assert.match(decodedHtml, /拍板宜早婚或晚婚/);
  assert.match(decodedHtml, /紫微斗数命盘/);
});

test('stdio MCP server works from /tmp cwd across initialize, resources, tools, and persistence', async () => {
  const tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ziwei-mcp-data-'));
  const client = new StdioMcpClient(
    process.execPath,
    [DIST_SERVER, `--data_dir=${tmpDataDir}`],
    '/tmp',
  );

  try {
    // 1. initialize
    const initRes = await client.request('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'mcp-studio-test', version: '1.0.0' },
    });
    assert.equal(initRes.error, undefined);
    const serverInfo = initRes.result?.serverInfo as { name: string } | undefined;
    assert.equal(serverInfo?.name, 'ziwei-studio');
    client.notify('notifications/initialized');

    // 2. tools/list
    const toolsRes = await client.request('tools/list');
    assert.equal(toolsRes.error, undefined);
    const tools = (toolsRes.result?.tools ?? []) as Array<{
      name: string;
      _meta?: Record<string, unknown>;
    }>;
    const toolNames = tools.map(t => t.name);
    for (const expected of [
      'ziwei_open_chart',
      'ziwei_chart_action',
      'ziwei_infer_hour',
      'ziwei_synastry',
      'ziwei_search_library',
      'ziwei_audit_draft',
      'ziwei_sancai',
      'ziwei_build_dossier',
      'ziwei_divine',
    ]) {
      assert.ok(toolNames.includes(expected), `missing tool ${expected}`);
    }

    const openChartTool = tools.find(t => t.name === 'ziwei_open_chart')!;
    assert.equal(
      (openChartTool._meta?.ui as { resourceUri?: string } | undefined)?.resourceUri,
      'ui://ziwei/chart.html',
    );
    const agUi = openChartTool._meta?.['com.google.antigravity/ui'] as
      | { entrypoints?: Array<{ type: string; title: string }> }
      | undefined;
    assert.deepEqual(agUi?.entrypoints, [
      { type: 'aux_pane', title: '紫微命盘' },
      { type: 'global', title: '紫微命盘' },
    ]);

    const actionTool = tools.find(t => t.name === 'ziwei_chart_action')!;
    assert.deepEqual(
      (actionTool._meta?.ui as { visibility?: string[] } | undefined)?.visibility,
      ['app'],
    );

    // 3. resources/list & resources/read
    const resList = await client.request('resources/list');
    const resources = (resList.result?.resources ?? []) as Array<{
      uri: string;
      mimeType?: string;
    }>;
    const chartResource = resources.find(r => r.uri === 'ui://ziwei/chart.html');
    assert.ok(chartResource, 'ui://ziwei/chart.html should be listed');
    assert.equal(chartResource.mimeType, 'text/html;profile=mcp-app');

    const resRead = await client.request('resources/read', { uri: 'ui://ziwei/chart.html' });
    const contents = (resRead.result?.contents ?? []) as Array<{
      uri: string;
      mimeType?: string;
      text?: string;
      _meta?: { ui?: { prefersBorder?: boolean } };
    }>;
    assert.equal(contents.length, 1);
    assert.equal(contents[0].mimeType, 'text/html;profile=mcp-app');
    assert.equal(contents[0]._meta?.ui?.prefersBorder, false);
    assert.ok((contents[0].text?.length ?? 0) > 10000);

    // 4. ziwei_open_chart with empty {}
    const emptyCall = await client.request('tools/call', {
      name: 'ziwei_open_chart',
      arguments: {},
    });
    assert.equal(emptyCall.error, undefined);
    assert.notEqual(emptyCall.result?.isError, true);
    const emptySc = emptyCall.result?.structuredContent as Record<string, unknown>;
    assert.equal(emptySc.isDefaultSample, true);
    assert.equal(typeof emptySc.fullChartContext, 'string');
    assert.match(String(emptySc.fullChartContext), /【十二宫完整星曜档案】/);
    const fullCtxStr = String(emptySc.fullChartContext);
    const leanCtxStr = String(emptySc.sidebarContext ?? '');
    assert.ok(leanCtxStr.length > 0, 'sidebarContext should be populated');
    for (const keyPalace of ['命宫', '夫妻宫', '官禄宫', '财帛宫']) {
      assert.ok(leanCtxStr.includes(keyPalace), `sidebarContext missing ${keyPalace}`);
    }
    assert.equal(leanCtxStr.includes('【程序预检格局'), false, 'sidebarContext omits duplicate pattern block');
    assert.ok(
      leanCtxStr.length < fullCtxStr.length * 0.75,
      `sidebarContext (${leanCtxStr.length}) should be < 75% of fullChartContext (${fullCtxStr.length})`,
    );
    const emptyScBytes = Buffer.byteLength(JSON.stringify(emptySc), 'utf8');
    assert.ok(emptyScBytes < 250 * 1024, `structuredContent (${emptyScBytes} B) must be < 250 KB`);
    const emptyText = ((emptyCall.result?.content as Array<{ text?: string }>) ?? [])[0]?.text ?? '';
    assert.match(emptyText, /【命主基本信息】/);

    // 5. ziwei_open_chart with explicit birth chart
    const explicitCall = await client.request('tools/call', {
      name: 'ziwei_open_chart',
      arguments: {
        year: 1990,
        month: 5,
        day: 15,
        hour: 6,
        gender: 'male',
        view: 'liunian',
        liunianYear: 2026,
      },
    });
    assert.notEqual(explicitCall.result?.isError, true);
    const explicitSc = explicitCall.result?.structuredContent as {
      isDefaultSample: boolean;
      viewState: { view: string; liunianYear: number };
      diagnosisSummary: { daXianTimeline: unknown[] };
    };
    assert.equal(explicitSc.isDefaultSample, false);
    assert.equal(explicitSc.viewState.view, 'liunian');
    assert.equal(explicitSc.viewState.liunianYear, 2026);
    assert.equal(explicitSc.diagnosisSummary.daXianTimeline.length, 12);
    assert.ok(Buffer.byteLength(JSON.stringify(explicitSc), 'utf8') < 200 * 1024);

    // 6. ziwei_chart_action saveProfile + inspectPalace + reload via {}
    const saveCall = await client.request('tools/call', {
      name: 'ziwei_chart_action',
      arguments: {
        action: 'saveProfile',
        profileName: '测试命主',
        birth: { year: 1995, month: 8, day: 20, hour: 8, gender: 'female', name: '测试命主' },
      },
    });
    assert.notEqual(saveCall.result?.isError, true);
    assert.ok(fs.existsSync(path.join(tmpDataDir, 'profiles.json')));

    const reopenedEmpty = await client.request('tools/call', {
      name: 'ziwei_open_chart',
      arguments: {},
    });
    const reopenedSc = reopenedEmpty.result?.structuredContent as {
      isDefaultSample: boolean;
      chart: { birthInfo: { year: number; name?: string } };
      savedProfiles: Array<{ name: string }>;
    };
    assert.equal(reopenedSc.isDefaultSample, false);
    assert.equal(reopenedSc.chart.birthInfo.year, 1995);
    assert.equal(reopenedSc.savedProfiles.length, 1);

    const inspectCall = await client.request('tools/call', {
      name: 'ziwei_chart_action',
      arguments: {
        action: 'inspectPalace',
        birth: { year: 1990, month: 5, day: 15, hour: 6, gender: 'male' },
        branch: 6,
      },
    });
    assert.notEqual(inspectCall.result?.isError, true);
    const inspectSc = inspectCall.result?.structuredContent as {
      inspection: { sanFangBranches: number[]; palace: { branch: number } };
    };
    assert.equal(inspectSc.inspection.palace.branch, 6);
    assert.equal(inspectSc.inspection.sanFangBranches.length, 4);

    // 7. ziwei_infer_hour
    const inferCall = await client.request('tools/call', {
      name: 'ziwei_infer_hour',
      arguments: {
        year: 1990,
        month: 5,
        day: 15,
        gender: 'male',
        facts: '近视;父亲温和',
        all12: true,
      },
    });
    assert.notEqual(inferCall.result?.isError, true);
    const inferSc = inferCall.result?.structuredContent as {
      top3: unknown[];
      all12: unknown[];
    };
    assert.equal(inferSc.top3.length, 3);
    assert.equal(inferSc.all12.length, 12);

    // 8. ziwei_synastry
    const synCall = await client.request('tools/call', {
      name: 'ziwei_synastry',
      arguments: {
        yearA: 1990, monthA: 5, dayA: 15, hourA: 6, genderA: 'male', nameA: '甲',
        yearB: 1992, monthB: 8, dayB: 20, hourB: 8, genderB: 'female', nameB: '乙',
        relation: 'spouse',
      },
    });
    assert.notEqual(synCall.result?.isError, true);
    const synText = ((synCall.result?.content as Array<{ text?: string }>) ?? [])[0]?.text ?? '';
    assert.match(synText, /双盘合参确定性诊断底稿/);

    // 9. ziwei_search_library (with no data/ziwei.db)
    const searchCall = await client.request('tools/call', {
      name: 'ziwei_search_library',
      arguments: { query: '廉贞化忌' },
    });
    assert.notEqual(searchCall.result?.isError, true);
    const searchSc = searchCall.result?.structuredContent as {
      atomicRules: unknown[];
      knowledgeCitations: unknown[];
    };
    assert.ok(searchSc.atomicRules.length > 0);
    assert.ok(searchSc.knowledgeCitations.length > 0);

    // 10. ziwei_audit_draft (both explicit birth and omitted birth resolved via activeSession)
    const badAudit = await client.request('tools/call', {
      name: 'ziwei_audit_draft',
      arguments: {
        year: 1990,
        month: 5,
        day: 15,
        hour: 6,
        gender: 'male',
        draftText: '此盘整体好坏参半，机遇与挑战并存，只要努力把握机会注意饮食作息多运动就好。',
      },
    });
    assert.notEqual(badAudit.result?.isError, true);
    const badSc = badAudit.result?.structuredContent as {
      passed: boolean;
      errors: Array<{ gate: string }>;
    };
    assert.equal(badSc.passed, false);
    assert.ok(badSc.errors.some(e => e.gate === 'barnum_blacklist'));

    // 11. compute with lunar calendarType + activeSession persistence across ziwei_open_chart {}
    const lunarCompute = await client.request('tools/call', {
      name: 'ziwei_chart_action',
      arguments: {
        action: 'compute',
        birth: {
          year: 1990,
          month: 4,
          day: 21,
          hour: 6,
          gender: 'male',
          name: '农历活跃盘',
          calendarType: 'lunar',
          isLeapMonth: false,
        },
      },
    });
    assert.notEqual(lunarCompute.result?.isError, true);
    const lunarSc = lunarCompute.result?.structuredContent as {
      chart: { birthInfo: { year: number; month: number; day: number; name?: string } };
      fullChartContext: string;
    };
    assert.equal(lunarSc.chart.birthInfo.year, 1990);
    assert.equal(lunarSc.chart.birthInfo.month, 5);
    assert.equal(lunarSc.chart.birthInfo.day, 15);
    assert.match(lunarSc.fullChartContext, /【十二宫完整星曜档案】/);

    const activeReopened = await client.request('tools/call', {
      name: 'ziwei_open_chart',
      arguments: {},
    });
    const activeSc = activeReopened.result?.structuredContent as {
      chart: { birthInfo: { year: number; month: number; day: number; name?: string } };
      isDefaultSample: boolean;
    };
    assert.equal(activeSc.isDefaultSample, false);
    assert.equal(activeSc.chart.birthInfo.year, 1990);
    assert.equal(activeSc.chart.birthInfo.month, 5);
    assert.equal(activeSc.chart.birthInfo.day, 15);
    assert.equal(activeSc.chart.birthInfo.name, '农历活跃盘');

    // 12. saveSancai + synastry action + ziwei_sancai + ziwei_build_dossier + activeSession audit
    const saveScRes = await client.request('tools/call', {
      name: 'ziwei_chart_action',
      arguments: {
        action: 'saveSancai',
        sancai: {
          human: { hairWhorl: 'center_left', occupation: '程序员' },
          geo: { currentCity: '杭州', doorDir: 'S', kitchenDir: 'E' },
          notes: '父亲开农机具，近两年考虑事业转型',
        },
      },
    });
    assert.notEqual(saveScRes.result?.isError, true);
    const saveScBody = saveScRes.result?.structuredContent as { sancaiSummary?: string };
    assert.ok((saveScBody.sancaiSummary ?? '').length > 20);

    const synActionRes = await client.request('tools/call', {
      name: 'ziwei_chart_action',
      arguments: {
        action: 'synastry',
        partnerBirth: { year: 1992, month: 8, day: 20, hour: 8, gender: 'female', name: '合盘测试' },
        relation: 'love',
      },
    });
    assert.notEqual(synActionRes.result?.isError, true);
    const synActionSc = synActionRes.result?.structuredContent as { synastry?: { diagnosisText: string } };
    assert.match(synActionSc.synastry?.diagnosisText ?? '', /双盘合参确定性诊断底稿/);

    const sancaiToolRes = await client.request('tools/call', {
      name: 'ziwei_sancai',
      arguments: { query: '阳宅厨房' },
    });
    assert.notEqual(sancaiToolRes.result?.isError, true);
    const sancaiToolSc = sancaiToolRes.result?.structuredContent as { resolvedFrom: string };
    assert.equal(sancaiToolSc.resolvedFrom, 'activeSession');

    const dossierRes = await client.request('tools/call', {
      name: 'ziwei_build_dossier',
      arguments: { query: '事业官禄 转型', userFacts: '2022换工作' },
    });
    assert.notEqual(dossierRes.result?.isError, true);

    const xlrRes = await client.request('tools/call', {
      name: 'ziwei_divine',
      arguments: { method: 'xiaoliuren', mode: 'numbers', numbers: [1, 2, 2], question: '面试' },
    });
    assert.notEqual(xlrRes.result?.isError, true);
    assert.match(String(((xlrRes.result?.content as Array<{ text?: string }>) ?? [])[0]?.text ?? ''), /速喜/);

    const ycRes = await client.request('tools/call', {
      name: 'ziwei_chart_action',
      arguments: {
        action: 'divine',
        divineInput: { method: 'iching', mode: 'six_coins', sixCoins: [1, 1, 1, 1, 1, 1], movingLine: 6 },
      },
    });
    assert.notEqual(ycRes.result?.isError, true);
    const ycSc = ycRes.result?.structuredContent as { divination?: { summary: string } };
    assert.match(ycSc.divination?.summary ?? '', /乾为天/);
    assert.match(ycSc.divination?.summary ?? '', /泽天夬/);
    const dossierText = ((dossierRes.result?.content as Array<{ text?: string }>) ?? [])[0]?.text ?? '';
    assert.match(dossierText, /【多流年时间轴与历史事件确定性回溯】/);
    assert.match(dossierText, /【三才人·地确定性档案】/);

    const activeAuditRes = await client.request('tools/call', {
      name: 'ziwei_audit_draft',
      arguments: {
        draftText: '天梁陷坐命亥宫，财帛日月同宫有禄科照会但见火星，事业首选专业幕僚。',
      },
    });
    assert.notEqual(activeAuditRes.result?.isError, true);
    const activeAuditSc = activeAuditRes.result?.structuredContent as { resolvedFrom: string; passed: boolean };
    assert.equal(activeAuditSc.resolvedFrom, 'activeSession');
    assert.equal(activeAuditSc.passed, true);
  } finally {
    await client.close();
    fs.rmSync(tmpDataDir, { recursive: true, force: true });
  }
});

test('install-mcp-plugin.mjs installs complete plugin bundle and runnable bin launcher', async () => {
  const tmpPluginDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ziwei-plugin-test-'));
  const tmpPluginData = fs.mkdtempSync(path.join(os.tmpdir(), 'ziwei-plugin-data-'));

  try {
    execFileSync(
      process.execPath,
      [INSTALL_SCRIPT, '--target', tmpPluginDir, '--data-dir', tmpPluginData],
      {
        cwd: REPO_ROOT,
        stdio: 'pipe',
      },
    );

    const expectedFiles = [
      'plugin.json',
      'mcp_config.json',
      'bin/ziwei-mcp-server',
      'dist/server.mjs',
      'dist/chart.html',
      'skills/ziwei-master/SKILL.md',
      'assets/logo.svg',
    ];
    for (const rel of expectedFiles) {
      assert.ok(fs.existsSync(path.join(tmpPluginDir, rel)), `missing ${rel}`);
    }

    const pluginJson = JSON.parse(fs.readFileSync(path.join(tmpPluginDir, 'plugin.json'), 'utf8'));
    assert.equal(pluginJson.name, 'ziwei-master');
    assert.equal(pluginJson.displayName, '紫微宗师排盘');
    assert.equal(pluginJson.suggestedPrompts.length, 3);

    const mcpConfig = JSON.parse(fs.readFileSync(path.join(tmpPluginDir, 'mcp_config.json'), 'utf8'));
    const srvCfg = mcpConfig.mcpServers['ziwei-studio'];
    assert.equal(srvCfg.command, 'node');
    assert.deepEqual(srvCfg.args, [
      '${PLUGIN_ROOT}/dist/server.mjs',
      `--data_dir=${tmpPluginData}`,
    ]);
    assert.equal(srvCfg.tools.ziwei_open_chart.eager, true);
    assert.equal(srvCfg.tools.ziwei_sancai.eager, true);
    assert.equal(srvCfg.tools.ziwei_build_dossier.eager, true);
    assert.equal(srvCfg.tools.ziwei_divine.eager, true);

    const binPath = path.join(tmpPluginDir, 'bin', 'ziwei-mcp-server');
    const stat = fs.statSync(binPath);
    assert.ok((stat.mode & 0o111) !== 0, 'bin/ziwei-mcp-server must be executable');

    // Launch the installed plugin via cross-platform node entrypoint from /tmp!
    const distServerPath = path.join(tmpPluginDir, 'dist', 'server.mjs');
    const client = new StdioMcpClient(
      process.execPath,
      [distServerPath, `--data_dir=${tmpPluginData}`],
      '/tmp',
    );
    try {
      const initRes = await client.request('initialize', {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'plugin-bin-test', version: '1.0.0' },
      });
      assert.equal(initRes.error, undefined);
      assert.equal((initRes.result?.serverInfo as { name: string })?.name, 'ziwei-studio');
    } finally {
      await client.close();
    }
  } finally {
    fs.rmSync(tmpPluginDir, { recursive: true, force: true });
    fs.rmSync(tmpPluginData, { recursive: true, force: true });
  }
});

test('deleteWebProfile soft-deletes Web SQLite profile and drops it from webProfiles', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ziwei-web-del-'));
  const tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ziwei-web-del-data-'));
  const dbPath = path.join(tmpDir, 'ziwei-test.db');
  const prevDbEnv = process.env.ZIWEI_DB_PATH;

  process.env.ZIWEI_DB_PATH = dbPath;
  sqliteDb.closeDbForTesting();
  sqliteDb.getDb(dbPath);
  const now = Date.now();
  const chartKey = 'test-web-2003-06-08';
  sqliteDb.pushChanges({
    charts: [
      {
        chartKey,
        id: chartKey,
        label: '2003年6月8日·测试',
        form: {
          name: '2003测试',
          year: '2003',
          month: '6',
          day: '8',
          clockHour: '10',
          clockMinute: '0',
          unknownTime: false,
          province: '安徽',
          city: '合肥',
          longitude: 117.28,
          gender: 'male',
        },
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    ],
  });
  sqliteDb.closeDbForTesting();

  const client = new StdioMcpClient(
    process.execPath,
    [DIST_SERVER, `--data_dir=${tmpDataDir}`],
    '/tmp',
    { ZIWEI_DB_PATH: dbPath },
  );

  try {
    const initRes = await client.request('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'web-delete-test', version: '1.0.0' },
    });
    assert.equal(initRes.error, undefined);
    client.notify('notifications/initialized');

    const openRes = await client.request('tools/call', {
      name: 'ziwei_open_chart',
      arguments: {},
    });
    assert.notEqual(openRes.result?.isError, true);
    const openSc = openRes.result?.structuredContent as {
      webProfiles?: Array<{ id: string }>;
    };
    assert.ok(openSc.webProfiles?.some(p => p.id === `web::${chartKey}`));

    const loadRes = await client.request('tools/call', {
      name: 'ziwei_chart_action',
      arguments: { action: 'loadWebProfile', profileId: `web::${chartKey}` },
    });
    assert.notEqual(loadRes.result?.isError, true);
    const loadSc = loadRes.result?.structuredContent as { activeProfileId?: string | null };
    assert.equal(loadSc.activeProfileId, `web::${chartKey}`);

    const delRes = await client.request('tools/call', {
      name: 'ziwei_chart_action',
      arguments: { action: 'deleteWebProfile', profileId: `web::${chartKey}` },
    });
    assert.notEqual(delRes.result?.isError, true);
    const delSc = delRes.result?.structuredContent as {
      webProfiles?: Array<{ id: string }>;
      activeProfileId?: string | null;
    };
    assert.equal(delSc.webProfiles?.some(p => p.id === `web::${chartKey}`), false);
    assert.notEqual(delSc.activeProfileId, `web::${chartKey}`);

    process.env.ZIWEI_DB_PATH = dbPath;
    sqliteDb.closeDbForTesting();
    const pulled = sqliteDb.pullChanges(0);
    const row = pulled.charts.find(c => c.chartKey === chartKey);
    assert.ok(row && row.deletedAt !== null, 'chart row should be soft-deleted in SQLite');
  } finally {
    await client.close();
    sqliteDb.closeDbForTesting();
    if (prevDbEnv === undefined) {
      delete process.env.ZIWEI_DB_PATH;
    } else {
      process.env.ZIWEI_DB_PATH = prevDbEnv;
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.rmSync(tmpDataDir, { recursive: true, force: true });
  }
});
