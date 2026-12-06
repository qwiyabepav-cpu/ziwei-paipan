# interpret-sse 参考代码归档

本目录归档自 2026-11-19 的 `ziwei-doushu` 两个工作区分支（`feat/interpret-api` 与 `feat/interpret-ui`），保留了一套兼容 OpenAI `/chat/completions` 接口格式的 SSE 流式解读实现方案与接口契约。

- 仅作后续功能扩展参考，**不参与当前主程序构建与类型检查**（`tsconfig.json` 已排除 `docs/`）。

## 目录内容

- `interpret-api-contract.md`：`/api/interpret` 接口契约文档。
- `api/`：服务端路由 (`route.ts`)、核心实现 (`lib-interpret/`) 及回归测试 (`interpret-api.test.ts`)。
- `ui/`：前端流式读取客户端 (`client-stream.ts`)、客户端测试 (`interpret-client.test.ts`) 及 UI 接入差异补丁 (`ui-integration.patch`)。
