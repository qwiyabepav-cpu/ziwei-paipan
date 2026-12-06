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
- `ziwei_open_chart`：排盘并在侧边栏/内嵌视图渲染交互式 4×4 古典方盘与三方四正连线；传 `{}` 可自动加载上次存档或默认示例盘。
- `ziwei_infer_hour`：缺生时时遍历 12 时辰盲推定盘（支持 `all12: true` 输出全天 12 盘骨架）。
- `ziwei_synastry`：双盘合参（感情/合伙/亲子/上下级），扫描命身轴线互扣与近四年同步流年。
- `ziwei_search_library`：离线检索 834 条原典原子规则、视频精读康奈尔笔记与本地 SQLite 典籍片段（无 `data/ziwei.db` 时自动降级）。
- `ziwei_audit_draft`：零 Token 6 门禁红队审计，校验星曜庙陷四化幻觉、下一大限防线、巴纳姆黑名单、派系混流与引用出处。

### B. 零 API CLI（Claude Code / Codex / Cursor / 终端通用）
```bash
npm run ziwei -- chart --birth YYYY-MM-DD --hour <0..11|子..亥> --gender male|female [--late-zi] [--view mingpan|daxian|liunian|liuyue|liuri|liushi] [--year YYYY]
npm run ziwei -- transit --birth YYYY-MM-DD --hour H --gender male|female --view liunian --year YYYY
npm run ziwei -- sancai --birth YYYY-MM-DD --hour H --gender male|female [--hair center_left|right|double] [--city 杭州] [--facing 南]
npm run ziwei -- synastry --birth YYYY-MM-DD --hour H --gender male|female --b-birth YYYY-MM-DD --b-hour H --b-gender male|female --relation spouse|partner|parent_child|boss_subordinate
npm run ziwei -- infer-hour --birth YYYY-MM-DD --gender male|female [--facts "近视;父亲温和;2018年恋爱"] [--all12]
npm run ziwei -- search --q "廉贞化忌" --birth YYYY-MM-DD --hour H --gender male|female
npm run ziwei -- audit --birth YYYY-MM-DD --hour H --gender male|female --draft-file /tmp/draft.md
npm run ziwei -- render-ascii --birth YYYY-MM-DD --hour H --gender male|female
npm run ziwei -- render-html --birth YYYY-MM-DD --hour H --gender male|female --out /tmp/chart.html
```

---

## 2. 视觉排盘渲染规范

1. **有 MCP UI 能力（Antigravity / 支持 MCP Apps 的客户端）**：优先调用 `ziwei_open_chart` 打开交互式 4×4 方盘（支持点选宫位连线三方四正、切换本命/大限/流年/流月及存档管理）。
2. **纯终端 / 无 MCP UI 宿主（Claude Code / Codex / SSH CLI）**：必须运行 `npm run ziwei -- render-ascii` 将完整 4×4 古典方盘贴入回复或终端；若用户需要浏览器单文件交互盘，执行 `npm run ziwei -- render-html --out <path>` 生成自包含 HTML。

---

## 3. 缺生时（未知出生时辰）标准工作流

当用户未提供准确时辰时，严禁直接拍板定盘：
1. 调用 `ziwei_infer_hour`（`all12: true`）或运行 `npm run ziwei -- infer-hour --birth YYYY-MM-DD --gender ... --all12`。
2. 结合用户已给线索（发旋方向、外貌体质、父母双亲、性格特征、关键恋爱/变故年份）筛出 Top 3 候选时辰。
3. 给出 **2–3 条可直接核验的区分问题**（重点对照发旋、父母宫、命身面具反差及旧大限大事），待命主确认时辰后再做全盘精批。

---

## 4. 深度解盘：多智能体宗师会诊流 (Multi-Subagent Council)

对完整全盘总览或复杂专题追问，按以下 4 步协同（单点轻量追问可单代理直断，但仍须过审计门禁）：

1. **确定性底稿前置（0-Token）**：先运行 `ziwei_open_chart` / `npm run ziwei -- chart` 与 `ziwei_search_library` / `npm run ziwei -- search` 生成统一事实底稿。
2. **三路并行专家分析（Parallel Analysts）**：
   - **格局与星系组**：专攻命身三方四正、空宫借对宫、邻宫夹拱（辅弼/魁钺/日月/羊陀/火铃/空劫）、星系专条及「命迁面具 vs 福疾骨子执念」反差。
   - **四化与大限时间轴组**：专攻「本命 + 当前大限 + 流年」三层叠化、12 大限攻守评级、`紧接下一大限` 风险红线及多流年滚扫。
   - **原典与三才破局组**：核对原子规则与康奈尔视频笔记真实出处（严禁捏造集数），结合天人地三才/合参给出「首选 > 次选 > 绝对排除」排序与可落地止损防线。
3. **宗师统合拍板（Coordinator Synthesis）**：按 `AGENTS.md` 第 5 节分栏结构整合去重，开头先拍板选边，严禁使用「好坏参半」「机遇与挑战并存」「注意作息多运动」等巴纳姆废话。
4. **双层质量门禁（0-Token Audit + 独立红队核验）**：
   - 必须通过 `ziwei_audit_draft` 或 `npm run ziwei -- audit` 全部 6 道门禁（`passed === true`、`errors.length === 0`）；
   - 若发现星曜宫位/四化/亮度写错、漏掉下一大限警报或触发巴纳姆黑名单，立即定向重写并复审通过后再输出给用户。
