# 紫微宗师排盘（ziwei-paipan）

基于倪海厦《天纪·天机道》三合派校准的 **Agent-First 紫微斗数宗师工作室**。

不打包手机 APK、不维护桌面壳——只要电脑、Windows、macOS、Linux 或云端安卓设备上装有任何支持 MCP / CLI / Skill 的 AI Agent，拉取本仓库执行一行命令即可 100% 恢复全套排盘、知识检索、红队审计与交互式方盘能力。

---

## 一分钟任意设备恢复（Quickstart）

前置仅需 **Node.js 22+** 与 **Git**，零外部 API 密钥即可运行全部排盘与 MCP 工具：

```bash
git clone https://github.com/qwiyabepav-cpu/ziwei-paipan.git
cd ziwei-paipan
npm install && npm run setup
```

`npm run setup` 会跨平台编译 `mcp-app/dist/` 交互式方盘与 stdio MCP Server，并将插件安装到 `~/.gemini/config/plugins/ziwei-master/`（支持 Antigravity、Claude Code、Codex、Cursor 及各类 MCP 客户端自动发现，无需 `bash`）。

- **支持内置 MCP UI 的 Agent（如 Antigravity）**：打开左侧「紫微命盘」侧边栏即可直接交互排盘、切流年大限、合盘与三才录入；切到 **`普通 | 🔥 极限`** 后直接和右侧 AI 对话。
- **任意命令行 / 云端 Agent（Claude Code / Codex / SSH / 云端环境）**：通过仓库根目录 [.mcp.json](./.mcp.json) 自动挂载 MCP，或直接调用零 API CLI：

```bash
npm run ziwei -- chart --birth 1990-05-15 --hour 6 --gender male
npm run ziwei -- transit --birth 1990-05-15 --hour 6 --gender male --view liunian --year 2026
npm run ziwei -- render-ascii --birth 1990-05-15 --hour 6 --gender male
```

---

## 核心架构（一套确定性核心，三端复用）

| 模块 | 职责与能力 |
| :--- | :--- |
| `lib/ziwei/` | 正宗《天机道》三合派六档口径（`庙/旺/平/闲/陷/地`、默认不做经度/真太阳时校正）核心排盘、三层叠化、100 星系专条、832 条零幻觉原子规则、6 门禁红队审计与双盘合参 / 三才八卦诊断 |
| `mcp-app/` | 零外部依赖的单文件 4×4 交互式方盘（CSP `default-src 'none'`）+ 跨平台 `node` Stdio MCP Server（9 个工具，含快占），支持本地 + SQLite 档案库、三才、双盘合参、小六壬/《易经》金钱卦与极简 `普通 / 🔥 极限` 发送控制 |
| `scripts/ziwei-cli.ts` | 11 合 1 零 API 命令行工具（`chart` / `transit` / `sancai` / `synastry` / `infer-hour` / `xiaoliuren` / `iching` / `search` / `audit` / `render-ascii` / `render-html`） |
| `AGENTS.md` & `CLAUDE.md` | 跨 Agent 通用解盘规程与极限模式三路并行 + 独立红队审计协议（详见 [.agents/skills/ziwei-master/SKILL.md](./.agents/skills/ziwei-master/SKILL.md)） |
| `app/` & `components/` | 可选本地 Next.js 15 + SQLite Web 控制台（`npm run build && npm run start`），复制 `.env.example` 为 `.env.local` 即可启用 Web API 解读 |

---

## 常用开发与校验命令

```bash
npm run setup      # 编译 MCP 交互面板 + 安装本地 Agent 插件
npm test           # 全量回归测试（含《天机道》教材 39 案例盘校准）
npx tsc --noEmit   # TypeScript 严格类型检查
npm run build      # 可选：构建本地 Next.js Web 服务
```
