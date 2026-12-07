---
name: ziwei-master
description: >-
  Deterministic Ziwei Doushu (紫微斗数) chart calculation, interactive MCP App
  visualization, offline TianJiDao library search, multi-subagent council reading,
  and 0-token Red-Team quality audit across Antigravity, Claude Code, Codex,
  Cursor, and CLI harnesses.
---

# 紫微宗师排盘与解盘规程 (Cross-Harness Skill)

本技能遵循仓库根目录 [`AGENTS.md`](../../../AGENTS.md) 的最高规范：**严格依倪海厦《天纪·天机道》正宗三合派六档口径（`庙/旺/平/闲/陷/地`），默认不做经度/真太阳时校正，严禁凭记忆心算排盘。**

---

## 1. 零 API 确定性工具链

### A. MCP 工具（支持 MCP 的宿主优先调用）
- `ziwei_open_chart`：排盘并在侧边栏/内嵌视图渲染交互式 4×4 古典方盘与三方四正连线；支持公历/农历（`calendarType: "lunar"`）及空参数 `{}` 启动（自动恢复侧边栏最近激活会话 `activeSession`、本地存档或默认示例盘）。
- `ziwei_sancai`：结合命盘（天）、发旋/婚恋/职业/体征（人）与现居城市/阳宅坐向/厨厕方位（地），输出确定性八卦九宫诊断、发旋生时核验与《地脉道》《人间道》方位指南。
- `ziwei_build_dossier`：**极限模式全量底稿打包器**（0-Token），一次聚齐完整十二宫与宗师推理、多流年与过往事件精确回溯时间轴、三才「人·地」档案、Top 10 原典原子规则、Top 12 康奈尔笔记与 SQLite 全量典籍片段（省略生辰时自动对齐侧边栏当前激活命盘）。
- `ziwei_infer_hour`：缺生时时遍历 12 时辰盲推定盘（支持 `all12: true` 输出全天 12 盘骨架）。
- `ziwei_synastry`：双盘合参（感情/合伙/亲子/上下级），扫描命身轴线互扣与近四年同步流年。
- `ziwei_divine`：确定性快占引擎，支持《小六壬》按时/报数起卦与《天纪·易经》金钱卦（自动摇卦 / 铜钱 6,7,8,9 / 倪师六枚铜钱 0,1 + 动爻 / 先天数字起卦），关联 64 卦全量《人间道》辞条。
- `ziwei_search_library`：离线检索 832 条原典原子规则、视频精读康奈尔笔记与本地 SQLite 典籍片段（无 `data/ziwei.db` 时自动降级；生辰可省略）。
- `ziwei_audit_draft`：零 Token 6 门禁红队审计，校验星曜庙陷四化幻觉、下一大限防线、巴纳姆黑名单、派系混流、引用出处与医药红线（生辰可省略，自动对齐当前激活命盘）。

### B. 零 API CLI（Claude Code / Codex / Cursor / 终端通用）
```bash
npm run ziwei -- chart --birth YYYY-MM-DD --hour <0..11|子..亥> --gender male|female [--late-zi] [--view mingpan|daxian|liunian|liuyue|liuri|liushi] [--year YYYY]
npm run ziwei -- transit --birth YYYY-MM-DD --hour H --gender male|female --view liunian --year YYYY
npm run ziwei -- sancai --birth YYYY-MM-DD --hour H --gender male|female [--hair center_left|right|double] [--city 杭州] [--facing 南]
npm run ziwei -- synastry --birth YYYY-MM-DD --hour H --gender male|female --b-birth YYYY-MM-DD --b-hour H --b-gender male|female --relation spouse|partner|parent_child|boss_subordinate
npm run ziwei -- infer-hour --birth YYYY-MM-DD --gender male|female [--facts "近视;父亲温和;2018年恋爱"] [--all12]
npm run ziwei -- search --q "廉贞化忌" --birth YYYY-MM-DD --hour H --gender male|female
npm run ziwei -- audit --birth YYYY-MM-DD --hour H --gender male|female --draft-file /tmp/draft.md
npm run ziwei -- xiaoliuren --nums 1,2,2 --question "今日赴约"
npm run ziwei -- iching --nums 6,4,1 --question "合作前景"
npm run ziwei -- render-ascii --birth YYYY-MM-DD --hour H --gender male|female
npm run ziwei -- render-html --birth YYYY-MM-DD --hour H --gender male|female --out /tmp/chart.html
```

---

## 2. 视觉排盘与全盘上下文对齐规范

1. **有 MCP UI 能力（Antigravity / 支持 MCP Apps 的客户端）**：优先调用 `ziwei_open_chart` 打开交互式 4×4 方盘；侧边栏切换生辰、三才、视图或点击宫位时会自动刷新完整十二宫上下文；若会话中需核验最新底稿，直接调用无参 `ziwei_open_chart {}` 或 `ziwei_build_dossier`。
2. **纯终端 / 无 MCP UI 宿主（Claude Code / Codex / SSH CLI）**：必须运行 `npm run ziwei -- render-ascii` 将完整 4×4 古典方盘贴入回复或终端；若用户需要浏览器单文件交互盘，执行 `npm run ziwei -- render-html --out <path>` 生成自包含 HTML。

---

## 3. 缺生时（未知出生时辰）标准工作流

当用户未提供准确时辰时，严禁直接拍板定盘：
1. 调用 `ziwei_infer_hour`（`all12: true`）或运行 `npm run ziwei -- infer-hour --birth YYYY-MM-DD --gender ... --all12`。
2. 结合用户已给线索（发旋方向、外貌体质、父母双亲、性格特征、关键恋爱/变故年份）筛出 Top 3 候选时辰。
3. 给出 **2–3 条可直接核验的区分问题**（重点对照发旋、父母宫、命身面具反差及旧大限大事），待命主确认时辰后再做全盘精批。

---

## 4. 极限模式 (Extreme Deep Reading Protocol)

当用户切到侧边栏 **`🔥 极限`** 模式发送、或提出「极限模式 / 🔥 极限 / 深度精批 / 全盘总览」时，严格按以下 4 步拉满执行（单点轻量追问可单代理直断，仍须过 0-Token 红队审计）：

1. **全量底稿一键聚齐（0-Token）**：
   - 优先调用 `ziwei_build_dossier`（传入当前关注问题与用户已提供的现实经历 `userFacts`），或结合 `npm run ziwei -- chart` + `search` 一次性拿齐完整十二宫、多年时间轴回溯、三才人地与多源原典原文。
2. **三路并行子智能体深挖（Parallel Research Subagents）**：
   - 在支持子智能体的宿主（如 Antigravity）中并行启动 3 个 `research` 子智能体（不支持并发子智能体的 CLI 环境则顺序拆成 3 轮独立分析）：
     - **Track 1（格局星系与骨子组）**：精读 `docs/命理资料/01_你提供的教材/` 原文，深拆命身三方四正、空宫借星、邻宫夹拱（辅弼/魁钺/日月/羊陀/火铃/空劫）、100 星系专断、人设外在面具 vs 福疾骨子执念及前事体质验盘线索；
     - **Track 2（四化叠宫与大限流年组）**：精读 `docs/命理资料/04_倪海厦天纪视频精读/` 与 `05_安斗君诀与流月流日流时校勘.md`，严核「本命 + 大限 + 流年」三层叠化冲突、12 大限全周期评分、`紧接下一大限` 风险红线（严禁跳过高危限承诺一帆风顺）及过往年份/流月锚点回溯；
     - **Track 3（原典真源与三才破局组）**：交叉核验 `docs/命理资料/07_三家合并精读终版/` 与 `08_古籍原文与三纪精要/` 逐条出处（严禁把大模型记忆套成倪师原话），结合三才「人·地」诊断给出「首选 > 次选 > 绝对排除」路线排序与可落地的止损红线。
3. **主脑宗师统合拍板（Coordinator Synthesis）**：
   - 严格按 `AGENTS.md` 7 段结构输出，开头直接定性选边；绝对禁用「好坏参半」「机遇与挑战并存」「注意饮食作息多运动」等巴纳姆废话，医疗仅限体检排查与作息建议。
4. **双层死锁红队门禁（Dual Red-Team Gate）**：
   - **Gate A（0-Token 机械门禁）**：必须调用 `ziwei_audit_draft`（或 `npm run ziwei -- audit`），强制要求 `passed === true`（`errors.length === 0`），命中任何错误立即修改草稿并重跑审计至通过；
   - **Gate B（独立红队子智能体复核）**：派 1 名独立 `research` 红队审查员，专门挑刺草稿中的盘面矛盾、过度乐观承诺（尤其漏掉下一大限风险）、与命主已知现实背景的冲突及虚假出处引用；修正所有有效指正后再交付最终定稿。
