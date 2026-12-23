# 给 AI 编程助手的规则

开工前必读 [docs/handoff.md](docs/handoff.md)，它是唯一依据，重点是第 4 章（分层与读写约定）、第 5 章（配置）、第 12 章（权限）、第 18 章（协作与禁止事项），以及第 19 章中正在进行的那一轮。再读 `docs/progress/` 里最近一份交接记录。

- 不跨轮开发，不更换技术选型，不改需求。发现文档有问题先提出，不自行决定。
- 依赖方向：`app → components / modules → server → db → config`，由 `eslint.config.mjs` 强制执行。不要用禁用注释绕过。
- 环境变量只能在 `src/config/env.ts` 读取。新增变量时同步更新 `.env.example` 和 handoff 5.5。
- 业务常量放 `src/config` 对应主题文件；业主会改的内容放 `src/config/site-settings.ts`。
- `src/server`、`src/modules` 会被 Worker 引用，不要在其中导入 `server-only` 或 `next/*`；这类标记放在 `src/app/_data`。
- 已执行过的迁移文件不得修改，只能追加。
- 日志一律用 `getLogger()`，它负责脱敏；不要用 `console.log` 输出业务数据。
- 密钥、`.env`、客户资料不得提交。提交前运行 `npm run check` 和 `npm test`。
- 安装新的运行时依赖，要在合并请求中说明用途、体积、维护状况和不用它的代价。

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
