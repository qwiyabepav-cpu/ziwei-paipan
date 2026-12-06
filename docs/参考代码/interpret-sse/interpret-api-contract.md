# `/api/interpret` 接口契约

> 本文件由主导者（main）在拆分 worktree **之前**写好，两个工作树都必须遵守。
> 契约不改，两边实现自由。

## 背景

`components/InsightPanel.tsx:279` 与 `components/ChatPanel.tsx:44` 已存在对 `/api/interpret` 的调用，
但仓库中**没有任何 route 实现**（`app/` 下无一个 `route.ts`）。当前用户点「AI 解读」只会收到兜底错误：
「开源版不含 AI 解读接口（/api/interpret）…」。

本任务：补最小可用实现，让这两个组件端到端跑通。

## 已有事实（不可改，前端已绑定）

从 `InsightPanel.tsx:277-310` 反推出的事实：

1. 请求方法 `POST`，`Content-Type: application/json`
2. 请求体：`{ chart: ZiweiChart, messages: { role: 'user'|'assistant', content: string }[] }`
3. 响应必须是 **SSE 风格流**，前端逐行解析，规则见下
4. 前端把 `404` 单独识别为「接口缺失」，其它非 2xx 一律显示「解读失败」

前端解析逻辑（原样，不可要求前端改）：

```ts
const reader = res.body.getReader();
const decoder = new TextDecoder();
let assistantText = '';
while (true) {
  const { done, value } = await reader.read();
  if (done) break;
  const chunk = decoder.decode(value, { stream: true });
  for (const line of chunk.split('\n')) {
    if (!line.startsWith('data: ')) continue;
    const data = line.slice(6);
    if (data === '[DONE]') break;
    try {
      const delta = JSON.parse(data).delta?.text ?? '';
      assistantText += delta;
    } catch { /* skip */ }
  }
}
```

## 契约

### 请求

```
POST /api/interpret
Content-Type: application/json

{
  "chart": <ZiweiChart>,          // lib/ziwei/types.ts 的完整结构
  "messages": [
    { "role": "user", "content": "..." },
    { "role": "assistant", "content": "..." }
  ]
}
```

校验要求：
- `messages` 非空数组；每项 `role ∈ {'user','assistant'}`，`content` 为非空字符串
- `chart` 必须存在且 `palaces` 长度为 12
- 校验失败 → `400`，body 为 `{ "error": string }`

### 响应（成功）

```
200
Content-Type: text/event-stream
Cache-Control: no-cache
Connection: keep-alive
```

每一行是一个 SSE data 帧，格式严格为：

```
data: {"delta":{"text":"片段"}}\n\n
```

流结束后必须发送终止帧：

```
data: [DONE]\n\n
```

**约束：**
- 每帧只含增量文本（`delta.text`），不是累积全文
- 文本片段不得包含裸换行，换行须以 `\\n` 转义在 JSON 内（即 JSON 编码天然处理）
- 中文按 UTF-8 分块可能截断多字节字符，服务端必须用 `TextEncoder` + 完整字符串再写，**不要按字节切**

### 响应（失败）

| 场景 | 状态码 | body |
|---|---|---|
| 请求体非法 | 400 | `{ "error": "..." }` |
| 未配置 API Key | 503 | `{ "error": "AI provider not configured" }` |
| 上游模型报错 | 502 | `{ "error": "..." }` |
| 方法不是 POST | 405 | `{ "error": "Method not allowed" }` |

**注意**：503/502 不能被前端当成 404，否则会误显示「开源版不含接口」。
这要求后端在**任何**配置缺失时返回明确的非 404 状态。

## 环境变量（沿用现有 `.env.example`，不新增命名风格）

```
AI_PROVIDER=deepseek          # 或 mimo
DEEPSEEK_API_KEY=...
# 或
MIMO_API_KEY=...
MIMO_BASE_URL=https://.../v1
MIMO_MODEL=...
```

解析优先级：`AI_PROVIDER` → 对应 provider 的 key/baseURL/model，缺省回落默认值。

## 系统提示词要求

请求体不含 system prompt，**由服务端构造**。要求：

- 输入含 `chart`，需要序列化成紧凑可读的文本（十二宫 / 星曜 / 亮度 / 四化 / 大限），
  不能直接把整个 JSON 塞进去
- 立场遵循本仓库既定口径（见 `lib/ziwei/algorithm.ts:13` 注释与 `docs/tianji-ziwei/3上.md`）：
  倪师体系，生年四化固定，不用宫干自化 / 来因宫 / 大限四化
- 六亲判断须带免责说明（见 `README.md` 六亲注）

## 分工边界

| worktree | 负责 | 不碰 |
|---|---|---|
| `feat/interpret-api` | `app/api/interpret/route.ts`、`lib/interpret/*`、`.env.example` 补充说明、后端测试 | 任何 `components/*.tsx` |
| `feat/interpret-ui` | `components/InsightPanel.tsx`、`components/ChatPanel.tsx` 的容错与降级、UI 侧测试 | 任何 `app/api/**`、`lib/interpret/**` |

两边唯一共享的只有本契约文件。**冲突风险 = 0**。

## 验收

1. `npm run typecheck` 通过
2. 后端：`curl -X POST` 能拿到 `data: {...}` 帧与 `[DONE]`
3. 无 Key 时返回 503 而非 404（前端显示「未配置」而不是「开源版不含接口」）
4. 前端：key 缺失时有明确提示，不崩溃，可重试
5. 交叉审查：各自读对方的 diff，按本契约逐条打勾
