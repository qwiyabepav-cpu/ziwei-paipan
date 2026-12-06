# 紫微排盘（ziwei-paipan）

基于倪海厦《天纪·天机道》教材校准的紫微斗数排盘与 AI 解读应用（Next.js 15 + React 19 + `lunar-javascript`）。

## 常用命令

```bash
npm install        # 安装依赖
npm run dev        # 启动本地开发服务器
npm test           # 运行全部单元测试与教材 39 案例盘回归
npm run build      # 生产构建
```

## 环境变量

复制 `.env.example` 为 `.env.local` 并填入你的密钥（`.env.local` 已被 `.gitignore` 忽略，不会提交进 Git）：

- `ANTHROPIC_API_KEY`：AI 命盘解读接口密钥
- `ANTHROPIC_BASE_URL`：可选，自定义接口代理地址

## 目录结构

```text
紫微排盘/
├── app/                     # Next.js 页面与 API 路由（/api/generate、/api/interpret）
├── components/              # 首页、起盘表单、命盘面板与解读界面组件
├── lib/ziwei/               # 排盘核心算法、常量表、格局判定、分享与历史记录
├── tests/                   # 单元测试与《天机道》39 案例盘回归测试
└── docs/
    ├── 排盘口径.md          # 当前排盘口径说明
    ├── 命理资料/            # 教材、电子书、古籍、视频笔记与校准案例资料
    └── 参考代码/interpret-sse/  # 归档的 OpenAI 兼容 SSE 流式解读参考代码
```
