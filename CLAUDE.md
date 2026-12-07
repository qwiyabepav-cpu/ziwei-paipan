# CLAUDE.md — 紫微排盘 (Ziwei Paipan) 仓库开发与解盘指南

本文件为 Claude Code 及各类跨端 AI Coding Agent 提供本仓库的快速导航与核心约束。

## 核心规则与唯一真相源

- **解盘与算法最高守则**：请首先阅读 [AGENTS.md](./AGENTS.md) 与 [docs/排盘口径.md](./docs/排盘口径.md)。
  - 严格采用倪海厦《天纪·天机道》正宗三合派体系，星曜亮度仅用六档 `庙/旺/平/闲/陷/地`。
  - 默认 **不做经度 / 真太阳时校正**，按用户报出的时辰直接起盘。
  - 修改任何排盘核心算法后，必须运行 `npm test` 验证全部回归测试通过。
- **跨端宗师解盘技能**：详见 [.agents/skills/ziwei-master/SKILL.md](./.agents/skills/ziwei-master/SKILL.md)。

## 零 API 命令行工具 (`npm run ziwei --`)

无需联网或外部 API Key，直接基于 `scripts/ziwei-cli.ts` 确定性引擎执行：

```bash
npm run ziwei -- chart --birth 1990-05-15 --hour 6 --gender male
npm run ziwei -- transit --birth 1990-05-15 --hour 6 --gender male --view liunian --year 2026
npm run ziwei -- sancai --birth 1990-05-15 --hour 6 --gender male --city 杭州 --facing 南
npm run ziwei -- synastry --birth 1990-05-15 --hour 6 --gender male --b-birth 1992-08-20 --b-hour 8 --b-gender female --relation spouse
npm run ziwei -- infer-hour --birth 1990-05-15 --gender male --facts "近视;父亲温和" --all12
npm run ziwei -- search --q "廉贞化忌" --birth 1990-05-15 --hour 6 --gender male
npm run ziwei -- audit --birth 1990-05-15 --hour 6 --gender male --draft-file /tmp/reading.md
npm run ziwei -- xiaoliuren --nums 1,2,2 --question "今日赴约"
npm run ziwei -- iching --nums 6,4,1 --question "合作前景"
npm run ziwei -- render-ascii --birth 1990-05-15 --hour 6 --gender male
npm run ziwei -- render-html --birth 1990-05-15 --hour 6 --gender male --out /tmp/chart.html
```

## MCP Studio 与交互式命盘 App (`mcp-app/`)

- **Stdio MCP Server**：`mcp-app/server.ts`（构建产物 `mcp-app/dist/server.mjs`）提供 9 个工具：
  - UI 工具：`ziwei_open_chart`（注册 `ui://ziwei/chart.html` 与 `aux_pane` / `global` 入口，支持公历/农历及 `{}` 空参自动恢复侧边栏活跃会话）
  - 面板内部动作：`ziwei_chart_action`（`visibility: ["app"]`，处理重算、本地与 Web 同步库导入、三才保存、双盘合参、快占、宫位探查、定生时）
  - 模型可调工具：`ziwei_sancai`、`ziwei_build_dossier`、`ziwei_infer_hour`、`ziwei_synastry`、`ziwei_divine`、`ziwei_search_library`、`ziwei_audit_draft`
- **交互式前端**：`mcp-app/ui/index.html`、`mcp-app/ui/chart-app.css`、`mcp-app/ui/chart-app.ts`（零外部依赖，CSP `default-src 'none'` 兼容，单文件构建至 `mcp-app/dist/chart.html` `< 500 KB`）。
- **构建与跨平台一键恢复**：
  - `npm run setup`（依次执行 `npm run build:mcp-app && npm run install:mcp-plugin`，新设备 `git clone` 后运行 `npm install && npm run setup` 即可完成全套恢复）
  - 插件 `mcp_config.json` 与根目录 [.mcp.json](./.mcp.json) 均直接使用跨平台 `node` 启动 `dist/server.mjs`，兼容 Windows / macOS / Linux / 云端 Agent，无 `bash` 依赖。

## 常用测试命令

```bash
npm test                                  # 全量回归测试
npx tsc --noEmit                          # TypeScript 严格类型检查
node --import tsx --test tests/mcp-studio.test.ts   # MCP Studio 与插件安装专项测试
```
