# AGENTS.md

本项目是 AI 学习应用 Monorepo。所有编码 Agent（含人）默认遵守本文件；它与具体工具无关，优先级高于个人习惯。

## 项目结构

```
apps/server      Express BFF + PostgreSQL，端口 3001，TypeScript ESM
apps/generator   Nuxt 3 前端，端口 3003
apps/desktop     Electron 桌面端
packages/shared  跨 app 共享的类型与工具（唯一允许被跨 app 引用的包）
```

分层边界（server）：`routes → services → db`。

- `routes/**` 只做 HTTP 出入参与校验，**禁止直接 import `db/`**，数据访问必须经 `services/`。
- `services/**` 不依赖 Express 的 `req/res`，保持可单测。
- 跨层或共享逻辑放 `packages/shared`，不允许 app 之间互相 import。

## 常用命令

```bash
pnpm dev              # 同时起 server + generator
pnpm dev:server       # 仅 server（tsx watch）
pnpm dev:generator    # 仅 generator
pnpm build            # 构建 shared + server
pnpm typecheck        # 全仓库类型检查
pnpm lint             # ESLint
pnpm format           # Prettier 写入
pnpm verify           # 提交前门禁：typecheck + lint + format:check
pnpm --filter @ai-study/server test   # 单测（需要本地 PostgreSQL）
```

## 完成定义

一次改动只有满足以下条件才算完成：

1. `pnpm verify` 通过（无 error；不要用 `--max-warnings` 之类的开关绕过）。
2. 改了 `apps/server` 的业务逻辑，额外跑 `pnpm --filter @ai-study/server test`。
3. 涉及接口、鉴权、上传、数据库时，明确说明你实际验证过的路径与结果，而不是“应该没问题”。

禁止在未验证的情况下声称完成。验证失败时先读第一条错误，不要连续重试同一操作。

## 代码红线

- **ESM 后缀**：`apps/server` 的相对 import 必须带 `.js` 后缀（`import { x } from './foo.js'`）。漏后缀会导致容器启动 `ERR_MODULE_NOT_FOUND`；`packages/shared` 由 tsup 打包，不强制。
- **校验**：所有外部输入（body / query / params）用 zod 校验，不要信任前端。
- **日志**：统一用 `logger`，禁止 `console.log`（`console.warn/error` 仅限必要场景）。
- **语言**：注释、日志、错误文案用中文；标识符与 API 字段保持英文。
- **图标**：禁止用 emoji 当 UI 图标，用 `lucide-vue-next`；确有必要时在同一行加注释 `/* emoji 允许 */`。
- **页面文案**：只保留完成操作必需的文案，不写产品介绍、教程、宣传语（详见 `.trae/rule/project_rules.md`）。
- **数据隔离**：涉及资料/会话的查询必须以登录用户的 `libraryId` 或 `userId` 为条件，不接受前端传入的归属参数。
- **结构约束已自动校验**：ESM 后缀、`routes` 不直连 `db`、`services` 不用 `console.log` 已由 ESLint 规则拦截，新增违规会让 `pnpm lint` 失败。

## 数据库变更

- 表结构以 `apps/server/scripts/init-pg.sql` 为准，必须写成幂等语句（`CREATE TABLE IF NOT EXISTS` / `ADD COLUMN IF NOT EXISTS`）。
- 同步更新 `apps/server/drizzle/schema.ts`。
- 本地执行：`pnpm --filter @ai-study/server db:init`。

## 安全

- `.env`、`.env.prod`、密钥、服务器凭据**一律不入库**；提交前 `scripts/security/check-staged.mjs` 会自动检查。
- 不要把项目外目录（`.trae`、`.kiro`、辅助脚本）的内容提交进仓库。
- 新增依赖或修改部署配置时，先确认没有引入明文密钥或公网暴露面。

## 交付约定

- 不主动 `git commit` / 部署，除非用户明确要求。
- 不主动新建文档；需要方案时优先写成一份可评审的 Markdown，而不是散落在对话里。
