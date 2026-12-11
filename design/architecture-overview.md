# 记米粒 Jimily 架构与实现方案（当前版本 5.1.6）

> 本文基于仓库当前工作区的实际代码阅读整理，用于回答「项目现在是怎么实现的」。
> 不包含未提交修改的推断；提到的风险点均已对照源码确认。文中路径均相对仓库根目录。

## 1. 项目定位与总体形态

记米粒是一个**单仓库、单体部署**的个人记账应用：

- 前端是 Nuxt 4 + Vue 3 的纯客户端 SPA（`ssr: false`），由 Nitro 同进程提供静态资源与 API。
- 后端是 Nitro 的 `server/api` 路由，直接访问 PostgreSQL。
- 唯一外部依赖是 PostgreSQL；AI 能力通过 OpenAI 兼容接口外接。
- 一个 Node 进程 + 一个数据库即可运行，Docker 镜像内只有 `.output`、`prisma/generated`、`prisma/migrations`。

```text
┌──────────────────────────── 浏览器 ─────────────────────────────┐
│ Vue 3 SPA（app/）：Pinia、Tailwind、ECharts、v-calendar          │
│ 请求统一走 app/utils/api.ts 的 doApi（Cookie: Authorization）    │
└───────────────────────────────┬─────────────────────────────────┘
                                │ HTTP（同源，默认 9090）
┌───────────────────────────────▼─────────────────────────────────┐
│ Nitro（Nuxt server，Node 22）                                    │
│  server/middleware/auth.ts      路径前缀级 JWT / 管理员校验       │
│  server/api/{login,register,init,config,check,logout,themes}     │
│  server/api/entry/**            登录用户业务                     │
│  server/api/admin/**            管理员业务                       │
│  server/api/v1/**               对外 AI API（Bearer 可用）        │
│  server/lib/ai/**               Jimi 对话代理 / 工具 / 账单解析   │
│  server/utils/db/**             按领域拆分的数据访问              │
│  server/lib/prisma.ts           Prisma 7 + pg adapter 单例        │
└───────────────────────────────┬─────────────────────────────────┘
                                │ SQL
┌───────────────────────────────▼─────────────────────────────────┐
│ PostgreSQL：19 张表，无外键；启动时自动应用 prisma/migrations     │
└─────────────────────────────────────────────────────────────────┘
```

## 2. 技术栈（package.json 实际版本）

| 层 | 选型 | 说明 |
| --- | --- | --- |
| 框架 | Nuxt `4.4.5`、Vue `3.5.34`、Vue Router `4.6.4` | `ssr: false`，开发/容器端口 `9090` |
| 服务端 | Nitro（随 Nuxt） | 文件路由，`server/api/**` |
| 样式 | Tailwind CSS（`@nuxtjs/tailwindcss 6.14.0`） | 语义色走 CSS 变量，见第 5 节 |
| 状态 | Pinia `3.0.4` + `@pinia/nuxt` | 只有 `user`、`theme` 两个 store；其余用模块级 `ref` |
| ORM | Prisma `7.8.0` + `@prisma/adapter-pg` + Accelerate 扩展 | 客户端生成到 `prisma/generated` |
| 数据库 | PostgreSQL | `provider = "postgresql"` |
| 图表 | ECharts `6.0.0` + `nuxt-echarts` | 按需注册 Bar/Line/Pie |
| 图标 | `@heroicons/vue` | — |
| 提示 | `vue-toastification` | 经 `app/utils/alert.ts` / `toast.ts` 调用 |
| 日历 | `v-calendar` | 日历页 |
| 表格/文件 | `xlsx`、`jszip` | CSV/Excel 导入、发票打包 |
| AI | `openai` SDK（OpenAI 兼容协议） | 服务商配置存 `SystemAIProvider` |
| 认证 | `jsonwebtoken` | JWT，Cookie 或 Bearer |
| 文档 | `swagger-jsdoc` + `@scalar/api-reference` | 构建期生成 `public/openapi.json` |

工程侧没有 ESLint、Prettier、Vitest/Playwright 等测试或静态检查依赖；`package.json` 只有 build/dev/generate/preview 和两个 Node 小脚本。

## 3. 目录结构与职责

```text
app/                         前端（Nuxt 4 srcDir）
  app.vue                    NuxtLayout > NuxtPage
  pages/                     路由页面；业务页多为 *.client.vue
    user/                    日历、分析、账户、流水、应收、预算、类型、API 令牌、Jimi
    admin/                   用户、AI 服务、主题、系统设置（含备份恢复）
    login.vue / init.vue     登录、首次初始化
    api-docs.vue             Scalar 接口文档
  components/
    layout/                  AppHeader / AppSidebar / AppBottomNav
    flows/                   流水统计、工具栏、表格、筛选抽屉、导入抽屉
    charts/                  通用饼图/柱图、归属/类型/月度/日线
    dialog/                  流水编辑、发票、导入、合并、去重、改密、换算
    datas/                   流水表、CSV 预览表、月度分析
    jimi/                    JimiChat（核心对话 UI）、气泡、弹窗
    ui/                      日期选择、组合输入、日历（桌面/移动）
  layouts/                   default / fullscreen / public（登录后主壳）
  middleware/                auth（登录校验）、admin（管理员校验）
  stores/                    user、theme
  plugins/                   system（站点配置）、theme.client、toast.client、v-calendar.client
  utils/                     doApi、apis、model、table、flag、flowConvert、主题预设等
  composables/               useCsvFlowImport、useResponsive、useTheme、useEscapeKey 等
server/                       Nitro 服务端
  middleware/auth.ts          /api/entry、/api/admin、/api/v1 的 JWT 闸门
  api/                       路由（文件路径即 URL）
  lib/ai/                    Jimi：client、chat-agent、tools、user-chat-service、parse-bill/file
  lib/prisma.ts              Prisma 单例
  lib/db-migrations.ts       自研迁移执行器
  lib/admin-backup.ts        数据库 JSON 备份/恢复
  lib/openapi-*.ts           OpenAPI 组件与清洗
  plugins/initdata.ts        进程启动初始化
  utils/db/**                按领域的数据访问 + `*ByAI`
  utils/{jwt,common,model,api-access-token,data}.ts
prisma/
  schema.prisma              19 个模型，全部 @@map 到 snake_case 表
  migrations/                5 个迁移（20260226 ~ 20260330）
  generated/                 生成客户端（提交进仓库）
scripts/                     run-nuxt.mjs（Windows ESM loader）、generate-openapi.ts 等
docker/                      compose 示例、start.sh / update.sh、entrypoint.sh
public/                      静态资源、openapi.json（构建产物）
.github/workflows/           docker-release.yaml：打 tag 后多架构构建 + Release
```

仓库当前**没有** `docs/`、`design/`、`changelog/` 目录（`AGENTS.md` 约定的落点，本次新建 `design/`）。

## 4. 启动、构建与数据库迁移

### 4.1 开发与构建

- `pnpm dev` / `pnpm build` 实际执行 `node scripts/run-nuxt.mjs <cmd>`，通过 `--experimental-loader` 规避 Windows 下 Prisma ESM URL scheme 报错。
- `nuxt.config.ts` 的 `build:before` 钩子调用 `scripts/generate-openapi.ts`：用 `swagger-jsdoc` 扫 `server/api` 的 `@swagger` 注释，经 `openapi-enrich` 清洗后写入 `public/openapi.json`。生产镜像内没有 API 源码，因此 `/api/openapi.json` 优先读这份静态文件。

### 4.2 进程启动（`server/plugins/initdata.ts`）

Nitro 插件在首个请求前执行一次（Promise 去重）：

1. `ensureDatabaseMigrations()`：应用 `prisma/migrations`（可用 `DATABASE_AUTO_MIGRATE=false` 关闭）。
2. `system_configs` 无记录时插入默认站点配置；有记录则把 `version` 更新为 `NUXT_APP_VERSION`。
3. `system_themes` 为空时插入默认浅色/深色主题；否则补齐每个 mode 的默认主题。
4. `user_flows.eliminate IS NULL` 统一刷成 `0`。
5. `initTypeRelation()`：初始化全局（`userId = 0`）的导入分类映射。

### 4.3 迁移执行器（`server/lib/db-migrations.ts`）

不是 `prisma migrate deploy`，而是一个**自研 PG 执行器**：

- 读取 `prisma/migrations/*/migration.sql`，按目录名排序。
- 用 `DATABASE_URL` 直连；库不存在时用 `DATABASE_BOOTSTRAP_URL`（默认同实例 `/postgres`）创建数据库。
- `pg_advisory_lock(20260328, 1)` 防多实例并发迁移。
- 迁移记录写入与 Prisma 同构的 `_prisma_migrations`；checksum 兼容 LF/CRLF 三种历史算法。
- 已存在业务表但没有迁移历史时，只有在**表结构判定为最新**（19 张表齐全、`user_chat_messages.meta` 存在、三个废弃列不存在）才做 baseline，否则拒绝启动，避免重复执行。
- 每个迁移单独事务，失败回滚。

因此 `AGENTS.md` 里「只改 schema.prisma，由开发者本地生成迁移，应用启动时应用已有迁移」的约定与实现一致。

### 4.4 镜像与发布

- `Dockerfile`：`node:22-alpine` 两阶段；构建阶段 `pnpm install --frozen-lockfile && pnpm build`；运行阶段只拷 `.output`、`prisma/generated`、`prisma/migrations`，`CMD node /app/server/index.mjs`。
- 所以镜像内启动也会走 `initdata` 的自动迁移；`docker/entrypoint.sh`（内部 `npx prisma migrate deploy`）**没有被 Dockerfile 引用**，属于遗留脚本。
- `.github/workflows/docker-release.yaml`：推送 `vX.Y.Z` tag → buildx 构建 `linux/amd64,linux/arm64` 推 Docker Hub → 创建 GitHub Release；`docker/start.sh` + `update.sh` 通过 Release 做服务器端轮询升级。

## 5. 前端实现方案

### 5.1 路由、布局与登录态

- 页面基本遵循 `app/pages/<域>/<页>.client.vue`，登录后页面统一声明：

  ```ts
  definePageMeta({ layout: "public", middleware: ["auth"] });
  ```

- `layouts/public.vue` 是登录后主壳：顶栏 + 桌面侧栏 / 移动抽屉侧栏 + 底部导航（`< lg`）+ 路由切换 loading 遮罩 + 全局 Jimi 气泡/弹窗 + 全局确认框。
- `middleware/auth.ts`：Pinia 里没有用户时请求 `GET /api/entry/user/info`（`useFetch`，带 Cookie）；`c=200` 写入 store，否则跳登录并带 `callbackUrl`。
- `middleware/admin.ts`：在 auth 基础上要求 `userStore.isAdmin`（`roles` 逗号分隔，含 `admin`）。
- 根路由 `/` 直接 `navigateTo("/user/jimi")`；未初始化时 `login.vue` / `init.vue` 通过 `/api/check` 判断用户数。

### 5.2 请求封装与统一响应

`app/utils/api.ts` 的 `doApi` 提供 get/post/patch/delete/postform/download：

- 成功（`c === 200`）只把 `d` 返回给页面。
- `c === 400` 跳登录；其他错误弹 `Alert.error` 并 `throw`。
- 页面不再解析 `{ c, d, m }` 整包；少数页面直接用 `$fetch`（登录、auth 中间件、主题 store）。
- `getHeaders()` 会尝试读 `Authorization` Cookie，但登录 Cookie 是 `httpOnly`，浏览器端读到空串；真正生效的是 `credentials: "include"` 自动带 Cookie。API 令牌场景才用 `Authorization: Bearer`。

类型与页面模型集中在 `app/utils/model.ts`（`Result`、`Page`、`FlowQuery`、`CommonChartData` 等）和 `app/utils/table.ts`（与 Prisma 对齐的实体类型）。

### 5.3 状态管理与全局开关

- Pinia：`stores/user.ts`（用户、roles、isAdmin）、`stores/theme.ts`（模式、主题名、颜色应用）。
- 模块级 `ref`：`app/utils/store.ts`（`SystemConfig` 站点配置、`typeRelationStore`）、`app/utils/flag.ts`（各弹窗显隐）。
- `plugins/system.ts` 在 `app:created` 拉 `/api/config` 写入 `SystemConfig`，供标题/SEO/是否开放注册使用。

### 5.4 主题系统（数据库驱动的 CSS 变量）

1. 管理员在 `/admin/themes` 维护 `system_themes`（`code/name/mode/colors(JSON)/isDefault/sortBy`），也可调用 AI 生成配色。
2. `plugins/theme.client.ts` → `stores/theme.ts#initTheme`：从 Cookie/localStorage 读 light/dark 模式与主题名，请求 `GET /api/themes/active`（无需登录）拿当前默认浅色/深色主题。
3. `colors` 被规范化为 `R G B`，写到 `<html>` 的 `--color-background/--color-primary-500/...`；深色时加 `.dark`，并写 `data-theme=<code>`。
4. `tailwind.config.ts` 把 `bg-surface`、`text-foreground`、`border-border`、`primary-*`、`secondary-*`、`accent-*` 映射到这些 CSS 变量，因此主题切换不需要改组件。
5. `app/utils/theme-presets.ts` 提供默认色板，作为后端主题字段缺失时的兜底。

### 5.5 组件分层与复用

- `components/layout`：壳层；`AppSidebar` 的用户/管理/辅助菜单是新增入口的落点，`AppBottomNav` 只有预算/分析/日历/流水四项。
- `components/flows`：流水页专用组合（统计、工具栏、表格、搜索抽屉、导入抽屉）。
- `components/datas`：可嵌入其他页面的流水表与 CSV 预览（日历、Jimi 页复用）。
- `components/charts`：ECharts 封装，统一调用 `/api/entry/analytics/*`；分析页通过 `pie/bar` 切换不同封装。
- `components/dialog`：编辑、发票、导入、自动合并/去重、改密、类型换算等，显隐由 `utils/flag.ts` 控制。
- `components/ui`：日期选择、组合输入、桌面/移动日历。

### 5.6 响应式

- 以 `1024px` 为断点（Tailwind `lg`）：布局层监听 `resize` 设置 `isMobile`，各页面也各自监听一次（重复实现）。
- 移动端底部导航固定 4 项；Jimi 在移动端进入 `/user/jimi` 页面，桌面端打开 `JimiDialog` 弹窗。

### 5.7 图表与统计

- 页面：`/user/analysis` 按收入/支出分别切换饼图与柱图，维度为资金账户、消费/收入类型、归属。
- 后端对应 6 个分析接口：`daily`、`month`、`common`（按 `groupBy`）、`attribution`、`industryType`、`monthAnalysis`；另有 `statistics` 给 Jimi 首页的周/月/年/全部收支卡片。
- 图表组件把分组结果转成 `CommonChartData[]`（`type/inSum/outSum/zeroSum/accountId`），支持从图表下钻到流水列表。

### 5.8 Jimi 前端

`components/jimi/JimiChat.vue` 是唯一对话实现，被 `/user/jimi` 页面和桌面弹窗复用：

- 会话列表：`GET/POST /api/entry/ai/sessions`、`DELETE/PATCH /api/entry/ai/sessions/:id`。
- 消息：`GET /api/entry/ai/sessions/:id/messages`。
- 发送：`POST /api/entry/ai/chat { sessionId, content, providerId, clientRequestId }`；发送后重新拉取消息，保证以数据库为准。
- 每条用户消息生成 UUID 作为 `clientRequestId`；重试用**新** id 再发一轮，配合后端幂等避免重复记账。
- 助手消息的 `meta.flowBookkeeping` 渲染成「查看记账详情」，展示流水与匹配到的资金账户。
- Markdown 用 `markdown-it` 渲染；服务商下拉来自 `GET /api/entry/ai/providers`（只返回 id/name）。

## 6. 后端实现方案

### 6.1 路由与命名约定

- 文件路径即 URL：`server/api/entry/flow/page.ts` → `POST /api/entry/flow/page`。
- 方法多数由文件名决定（`add.ts`、`page.ts`、`list.ts`、`del.ts`），少量显式后缀（`chat.post.ts`、`show.get.ts`、`[id]/index.patch.ts`）。
- 业务几乎全部用 POST（包括查询），少量 GET 用于公开配置、文件流、会话列表。
- 接口按域分三组：`/api/entry/**`（当前用户）、`/api/admin/**`（管理员）、`/api/v1/**`（对外 AI）。公开接口在 `server/api` 根下。

### 6.2 鉴权中间件

`server/middleware/auth.ts`：

- 只拦截 `/api/entry`、`/api/admin`、`/api/v1` 及其子路径（按路径段匹配，避免 `/api/v10` 误判）。
- `getAuthPayload(event)` 依次读 `Authorization` header（支持 `Bearer `）和 Cookie，`jwt.verify` 用 `NUXT_AUTH_SECRET`。
- 失败返回 `noPermissions()`（响应体 `c = 400`，HTTP 仍是 200）。
- `/api/admin/**` 额外要求 JWT 的 `roles` 含 `admin`。

`server/utils/jwt.ts` 还提供 `getUserId(event)`；业务处理函数都从 JWT 取用户，**不信任请求体里的 userId**（个别接口会显式拒绝不一致的 userId）。

### 6.3 统一响应与错误语义

- `success(data)` → `{ c: 200, d, m: "" }`
- `error(message, data?)` → `{ c: 500, m, d? }`
- `noPermissions(message?)` → `{ c: 400, m }`
- 业务失败不会设置 HTTP 状态码，前端按 `c` 判断；这与 REST 习惯不同，但项目内一致。

### 6.4 数据访问层

`server/utils/db/index.ts` 统一导出 19 个模块，模式高度一致：

- 每个领域导出 `*QueryWhere`、`get*ById`、`get*Page`（分页）、`create*`、`update*`、`delete*`。
- 分页工具在 `db/types.ts`：`buildPagination`、`calcTotalPages`、`PaginationResult`。
- AI 专用函数统一以 `ByAI` 结尾（如 `createFlowByAI`、`queryFlowsByAI`、`setBudgetByAI`），入参是工具 JSON 的 `Record<string, unknown>`，出参是可直接 `JSON.stringify` 的对象。

需要注意：**并非所有接口都经过 db 层**。流水分页、分析、资金账户、应收等不少 handler 直接 `prisma.*`，db 层更多承担「公共查询 + AI 工具」职责。

### 6.5 数据模型（19 张表）

| 分组 | 表 / 模型 | 关键语义 |
| --- | --- | --- |
| 账户 | `users` | `roles` 逗号分隔；`lightTheme/darkTheme` 记录用户主题 |
| | `user_fund_accounts` | 资金账户；余额/累计收支由流水重算；`status` 1/0/-1 |
| 流水 | `user_flows` | `flowType` 收入/支出/不计收支；单条写入时收入支出金额存**绝对值**（批量导入见 6.6）；`flowNo` 唯一；`eliminate` 0/1/-1 |
| 预算 | `user_budgets` | 按 `YYYY-MM`；`used` 由 `reloadUsedAmount` 重算 |
| 负债 | `user_liabilities` + `user_liability_repay_plans` + `user_liability_repay_records` | 借款、还款计划、还款记录；目前只供 Jimi 工具，无独立页面 |
| 应收 | `user_receivables` + `user_receivable_collect_plans` + `user_receivable_collect_records` | 借出、收款计划、收款记录；`/user/receivable` 页面 |
| 投资 | `user_investment_products` + `user_investment_details` | 产品汇总 + 交易明细；只供 Jimi 工具 |
| 模板 | `user_fixed_flows` | 周期性流水模板 |
| 映射 | `user_type_relations` | 导入分类 → 系统分类 |
| 系统 | `system_ai_providers` | 服务商（`apiKey` 明文存储） |
| | `system_themes` | 主题（`colors` 为 JSON 文本） |
| | `system_configs` | 站点配置，固定 `id = 1` |
| 会话 | `user_chat_sessions` / `user_chat_messages` | Jimi 会话与消息，消息可带 `meta` 与幂等键 |

**Prisma schema 没有定义任何关系字段（无 `@relation`、无外键）**。所有关联（流水→资金账户、计划→主表）都靠 `userId`/`accountId` 等约定字段，在应用层手动查询与拼装；例如流水分页会先查 `accountId` 集合，再查账户名回填 `account`。

### 6.6 三条核心一致性规则

1. **金额方向**：`flowType` 表达收支方向。单条写入路径（`flow/add`、`flow/update`、`createFlow`、`createFlowByAI`）会用 `normalizeFlowTypeLabel` + `Math.abs` 把收入/支出金额存成绝对值，避免统计时二次变号；`不计收支` 保留原值。**批量导入路径（`flow/imports` 直接 `createMany`）没有这层归一化**，依赖导入文件本身金额为正。
2. **账户余额**：不在流水上维护余额，也不做增量更新。流水增删改后调用 `recalcFundAccountFromFlows(accountId)`，从该账户全部流水重算 `currentBalance = initialBalance + Σdelta`、`totalIncome`、`totalExpense`、`totalProfit`、`totalLiability`、`lastFlowAt`。事务一致性分两种：`flow/update`、`flow/add`、`flow/updates`、`createFlowByAI` 在事务内重算；`createFlow`/`deleteFlow`/`flow/imports` 是写完后调用。跨账户改流水时旧、新账户各重算一次。
3. **导入去重**：`/api/entry/flow/imports` 优先用第三方订单号作 `flowNo`，没有则用 `sha256(userId|day|money|accountId|name)` 生成稳定编号；同批内先去重，再与库内已有 `flowNo` 比对；`mode = overwrite` 会先清空当前用户流水。导入完成后按涉及账户批量重算。

### 6.7 文件与备份

- 小票图片存 `NUXT_DATA_PATH/images`（默认工作目录），文件名为 `<flowId>-<timestamp>-<n><ext>`；流水的 `invoice` 字段是逗号分隔的文件名列表。
- `GET /api/entry/flow/invoice/show` 返回文件流，`POST /upload` 上传，`POST /del` 删除。
- 管理端备份（`/api/admin/backup/*`）：
  - 数据库导出为 JSON（`format: jimily-db-backup`, `version: 1`），覆盖全部 19 个模型（18 个数组 + `systemConfig` 对象）。
  - 导入在一个事务里清空业务数据 → 按旧 id 建映射重新插入（用户、流水、计划、会话等），`systemConfig` 用 upsert 保留。
  - 发票支持 zip 导出/导入。

### 6.8 OpenAPI 与接口文档

- 处理函数上方的 `@swagger` 注释 + `swagger.config.ts` + `server/lib/openapi-component-schemas.ts` 提供组件定义。
- 构建期生成静态 `public/openapi.json`；运行时 `/api/openapi.json` 优先读静态文件，开发期实时生成。
- `/api-docs` 用 Scalar 渲染。新增或修改对外接口时要补注释，否则文档缺项。

## 7. Jimi：AI 助手实现方案

### 7.1 入口与共用服务

| 入口 | 用途 | 特点 |
| --- | --- | --- |
| `POST /api/entry/ai/chat` | 网页 Jimi | 支持 `content + sessionId` 落库；兼容旧 `messages` 数组（不落库） |
| `POST /api/v1/ai/chat` | 对外 API | 只接受 `content`，返回 `content/conversationId/conversation`；失败时 `c=500` 但仍带会话信息 |
| `GET/POST /api/entry/ai/sessions` 等 | 网页会话管理 | 与 v1 的 `/api/v1/ai/conversations` 同源，只是字段名不同（`sessions` vs `conversations`） |

两个 chat 入口最终都调用 `server/lib/ai/user-chat-service.ts#runPersistedUserChat`，保证「会话落库 + 同一套代理」。

### 7.2 会话持久化与幂等

`user-chat-service.ts` 负责：

1. `sessionId` 有效且属于当前用户则复用，否则新建「新对话」。
2. 首条消息用前 30 字生成标题。
3. 写入 user 消息，记录当次使用的服务商快照（`usedProviderId/Name/apiModel`）。
4. 取该会话**全部历史消息**调用 `runChatAgent`，写入 assistant 消息与 `meta`。
5. 异常时写入以 `对话失败：` 开头的 assistant 消息，读取时再还原成 `kind: "error"`。

幂等实现分三层，但**没有数据库唯一约束兜底**：

- 进程内 `idemInflight`：同一 `userId + clientRequestId` 的并发请求共享同一个 Promise。
- 进程内 `idemCompleted`：完成后缓存 24h，重复请求直接返回同一结果。
- 数据库重放：请求进入时先查同会话同 `clientRequestId` 的 user 消息，存在则取其后第一条 assistant 回复返回（没有回复则基于历史补生成），用于进程重启/缓存失效后的重试。
- 代码里保留了「插入撞 P2002 唯一约束 → 回查已有轮次」的分支，但 `user_chat_messages` 只有 `sessionId` 普通索引，**没有 `(sessionId, clientRequestId)` 唯一索引**，因此该分支当前不会触发；多进程并发写同一 id 时仍可能产生重复用户消息。

注意：前两层是**单进程内存**，多副本部署时不共享。

### 7.3 服务商解析

`server/lib/ai/client.ts`：

- 指定 `providerId` 且启用 → 用它；否则取第一个 `isActive` 的服务商。
- 有 `apiKey` 就用 `new OpenAI({ apiKey, baseURL: apiEndpoint })`；没有则回退环境变量 `OPENAI_API_KEY` / `OPENAI_MODEL`。
- 只走 **OpenAI 兼容协议**。`apiProtocol`、`apiVersion`、`timeout`、`extraConfig` 字段会被管理端保存，但当前 AI 客户端**没有使用**，因此配 Gemini/Claude 原生协议不会生效，必须由服务商提供 OpenAI 兼容端点。
- 温度有三档上限：对话 `0.35`、JSON 路由 `0.1`、结果摘要 `0.25`，防止分类/金额漂移。

### 7.4 双策略对话代理（`chat-agent.ts`）

`runChatAgent` 先试 **JSON 意图路由**，失败再试 **OpenAI Function Calling**：

```text
用户消息
  │
  ├─ 策略 A：JSON Router（首选）
  │   单次调用，要求模型只输出 { action:{name,args}, reply, confidence }
  │   → 命中 24 个受支持工具之一 → executeTool → 二次调用生成自然语言摘要
  │   → 未命中且非工具意图 → 直接返回 reply
  │
  └─ 策略 B：tool_calls（兜底）
      带 24 个 function 定义循环调用（最多 maxToolRounds=3 轮）
      每轮执行工具、把结果作为 role=tool 回填
      有工具执行后再请求一次生成最终回复
      若服务商不支持 tool_calls，按 providerId 记入进程内黑名单，后续直接跳过策略 B
```

设计动因是兼容「不支持 tool calling 的 OpenAI 兼容服务」：JSON 方案只要求模型输出 JSON，适用面更广；tool_calls 方案支持一轮多工具。

### 7.5 提示词与参数后处理

- 系统提示（`SYSTEM_PROMPT`）定义人设、分类规则（交通/餐饮/购物/居住/娱乐/医疗/教育等）、金额合并规则、「支付方式必须映射到资金账户」、纠正上一笔用 `update_flow` 等。
- 每次调用注入：
  - 服务器当前时间（避免模型猜年份）；
  - 当前用户可用资金账户列表 `id: 名称`。
- `applyTemporalHints` 用正则对模型参数做**确定性纠偏**：
  - 今天/昨天 → `day`；
  - 本月/上月/本周/上周/今年/近 7 天/近 30 天/`YYYY年M月` → `month` 或 `startDay/endDay`；
  - 批量建账户时从原文提取「微信、支付宝、银行卡、现金」等名称。
- JSON 方案还做了两处自愈：
  - `add_fund_account` 缺少名称时，从原文提取，多个则自动改走 `batch_add_fund_accounts`；
  - `query_flows` 结果条数超过单页且原文含「偏好/结构/画像/趋势」等词时，改走 `analyze_consumption_preferences`。

### 7.6 工具清单（24 个）

- 流水：`add_flow`、`update_flow`、`query_flows`、`query_flow_extremes`、`get_statistics`、`analyze_consumption_preferences`
- 资金账户：`add_fund_account`、`batch_add_fund_accounts`、`query_fund_accounts`、`update_fund_account_balance`
- 预算：`set_budget`、`query_budgets`
- 负债：`add_liability`、`query_liabilities`、`query_liability_repay_plans`
- 应收：`add_receivable`、`query_receivables`、`query_receivable_collect_plans`
- 投资：`add_investment_product`、`query_investment_products`、`add_investment_detail`、`query_investment_details`
- 固定流水：`add_fixed_flow`、`query_fixed_flows`

`executeTool` 是一个大 `switch`，逐个转调 `server/utils/db` 的 `*ByAI`，统一返回 JSON 字符串。记账类工具会：

- 按 `accountId` → `accountName` → `channelHint` → 默认「现金」账户的顺序匹配资金账户（`resolveFundAccountByChannelText` 支持「微信/支付宝/信用卡/银行卡/现金/投资」等简称，先精确后模糊）；
- 在同一事务里写流水并重算账户余额；
- 返回 `flow` 与 `matchedFundAccount`，后者被 `buildAssistantMetaFromToolOutput` 转成前端「查看记账详情」。

### 7.7 结果摘要

- 首选再调一次模型，把工具 JSON 改写成简短口语回复（提示词要求「严格依据工具结果，不编造」）。
- 模型调用失败时走**确定性模板**：按工具名拼「已记好：名称 金额，分类，账户」「统计完成：总支出…」等，保证至少有可用回复。
- 最终 `ChatAgentResult` 带 `content / toolCalls / strategy / assistantMeta`。

### 7.8 账单解析与导入链路

项目里存在两条不同链路，当前前端只用第二条：

1. **AI 解析**：`server/lib/ai/parse-bill.ts` + `parseBill` / `parseBillFile` / `importFlows` 接口，用模型把任意列名的行数据解析成流水并可直接落库。这三个接口目前**没有前端调用方**（`app` 内无引用），属于预留/未接线能力。
2. **确定性导入**：`app/utils/flowConvert.ts` 针对支付宝、微信、京东金融的固定表头做列映射（表头行可自动探测；CSV 先按 UTF-8 严格解码，失败回退 GB18030），`useCsvFlowImport.ts` 负责读文件、把 Excel 日期转成 `YYYY-MM-DD`、保留订单号，预览后由 `CsvFlowTable` 调 `/api/entry/flow/imports` 批量导入。另有模板导入、JSON 导入、自定义导入。
3. **导入链路的健壮性处理（2026-12-07 修复）**：
   - 前端解析前校验必需表头（支付宝/微信/京东/模板各自一组），缺失时直接提示「未识别到必要表头」并中止，不再生成全 `undefined` 的流水。
   - `flowConvert.ts` 的取单元格逻辑统一收敛空值，兼容 `金额(元)`/`金额（元）`、`交易对方`/`商品`/`交易说明`、`支付/付款方式`/`收/付款方式` 等列名差异；`typeConvert` 对空分类不再产出 `undefined`。
   - 前端逐行校验 `day/money/flowType`，无效行计数并忽略，只把有效行送入预览；有效行为 0 时提示错误。
   - 后端 `/api/entry/flow/imports` 逐行校验并归一化：日期支持 `Date`/Excel 序列号/字符串，金额支持千分位与货币后缀，收支类型用 `normalizeFlowTypeLabel`；无效行跳过并在响应返回 `invalidCount` / `invalidRows`。
   - `overwrite` 的「清空 + 写入 + 账户重算」放入同一个 Prisma 事务，且没有有效行时拒绝清空，避免坏文件先删数据。
   - 流水页原先复制了一套 CSV 解析逻辑，现已统一改用 `useCsvFlowImport`，与日历页、Jimi 页共用同一实现。
   - 类型映射补充名称/备注匹配：`resolveIndustryType` 先按名称、再按备注做包含匹配（同字段取最长 `source`），未命中再按 `industryType` 精确匹配；`useCsvFlowImport` 导入前会加载 `TypeRelation`；`POST /api/entry/flow/type/remap` 按同一规则重算历史流水。

## 8. 认证、安全与数据隔离现状

### 8.1 认证

- 登录：`POST /api/login`，密码 `SHA-256(username + password)`（`encryptBySHA256`），签发 30 天 JWT，写 `Authorization` Cookie（`httpOnly`、`sameSite=lax`、`env === "production"` 时 `secure`）。
- 退出：`POST /api/logout` 只删 Cookie，JWT 本身仍有效到过期（无黑名单/会话表）。
- API 令牌：`POST /api/entry/user/api-token/issue` 用同一密钥、同一 payload 签发，额外带 `typ: "api_access"`，可选 30d/360d/forever；不会写 Cookie。
- **`typ` 没有被校验**：`getAuthPayload` 只验证签名与过期，因此登录 JWT 与 API 令牌可互换使用，API 令牌也无法单独吊销。

### 8.2 已确认的风险点（按影响排序）

> 以下均为当前代码的现状，不是推断；修复前建议先与维护者确认预期。

| # | 位置 | 问题 | 影响 |
| --- | --- | --- | --- |
| 1 | `server/api/entry/test.ts` | 任意登录用户可调用，`prisma.user.findMany()` 返回全部用户（含 `password` 哈希） | 全站账号密码哈希泄露 |
| 2 | `server/api/entry/flow/invoice/show.get.ts` | `invoice` 查询参数直接 `path.join(dataPath, "images", invoiceStr)`，只用 `id` 前缀校验该流水归属，未做路径规范化 | 拥有任意一条流水的登录用户可读进程有权限的任意文件（路径穿越） |
| 3 | `server/api/entry/flow/invoice/del.ts` | 先 `unlink` 用户传入的 `invoice` 路径，再校验流水归属 | 可删除 `data/images` 下任意文件（含穿越） |
| 4 | `server/api/entry/flow/invoice/upload.ts` | 先写文件，再查流水归属；写文件前不校验 flowId 属于当前用户 | 可向图片目录写文件；非法 flowId 也会留下孤儿文件 |
| 5 | `server/api/entry/receivable/toflow.ts` | 查 `receivable` 只按 `id + status`，没有 `userId` 约束 | 可把他人应收标记为已收，并在自己账户生成收入流水（IDOR） |
| 6 | `server/api/register.ts` | 不检查 `system_configs.openRegister`，只由登录页 UI 控制是否显示注册入口 | 关闭注册后仍可直接调接口注册 |
| 7 | `server/api/admin/ais/{list,page,all}.post.ts` | 原样返回 `apiKey`；管理页编辑弹窗也依赖该字段回填 | 与 `AGENTS.md`「apiKey 不要回传」冲突；密钥在浏览器/日志中暴露面扩大 |
| 8 | `Dockerfile` / `docker-compose-demo.yaml` | 默认 `NUXT_AUTH_SECRET=auth123` / `demo2026`，`NUXT_ENV=development` | 不改默认值即公开部署时，JWT 可被伪造、Cookie 不走 secure |
| 9 | `server/lib/admin-backup.ts` | 数据库备份 JSON 包含用户密码哈希与 AI `apiKey` | 备份文件泄露即凭据泄露（仅管理员可导出） |
| 10 | `server/utils/jwt.ts` | 不校验 `typ`；无 `jti`/吊销机制 | API 令牌无法单独失效，登出不能使已签发令牌失效 |
| 11 | 登录/注册/AI 接口 | 无频率限制、无验证码、无失败锁定 | 可被撞库/刷 AI 费用 |
| 12 | `chat-agent.ts` 日志 | `console.info` 输出用户原话、工具参数、工具结果摘要 | 财务数据进入容器日志，注意日志留存与脱敏 |

其余接口大多采用「先按 `id + userId` 查一次再操作」的模式，隔离是正确的；但这类校验是**逐个 handler 手写的**，没有统一的数据访问强制层，新增接口容易漏。

### 8.3 其他实现约束

- `users.password` 为无盐 SHA-256，抗彩虹表能力弱；`AGENTS.md` 明确要求不要轻易更换算法（需存量迁移）。
- 业务接口通常返回 HTTP 200，业务错误靠 `c` 区分，网关/监控无法按状态码统计失败；只有文件流、`createError({ statusCode: 403 })` 等少数位置使用真实 HTTP 状态码。
- 没有 CSRF token；依赖 `SameSite=Lax` Cookie。跨站顶层表单 POST 不会带 Cookie，风险有限，但若未来放开 `SameSite=None` 需要补 CSRF。

## 9. 工程化与交付现状

| 项 | 现状 |
| --- | --- |
| 类型检查 | 依赖 `nuxt prepare` 生成的 `.nuxt/tsconfig.*`，无独立 `typecheck` 脚本 |
| 测试 | 无单元/集成/E2E 测试，无 CI 测试任务 |
| Lint/格式化 | 无 ESLint/Prettier 配置 |
| CI/CD | 仅 tag 触发的镜像构建与 Release，无测试门禁 |
| 版本同步 | `package.json`、`Dockerfile` 的 `NUXT_APP_VERSION`、`README`、compose 镜像 tag 需一起改；`.env.example` 仍写 `5.0.0`，已滞后 |
| 运行配置 | `DATABASE_URL`、`NUXT_AUTH_SECRET`、`NUXT_ENV`、`NUXT_DATA_PATH`、`NUXT_APP_VERSION`（见 `.env.example`） |
| 首次使用 | 无用户时访问会引导 `/init`：填站点信息 + 超管账号，`POST /api/init` 建 `admin` 用户 |
| Prisma CLI | `prisma.config.ts` 直接 `import "dotenv/config"`，但 `dotenv` 未在 `package.json` 声明；pnpm 隔离布局下根目录解析不到它，`pnpm prisma generate/migrate` 可能失败（应用启动迁移走自研 runner，不经过该 CLI） |
| 文档落点 | `AGENTS.md` 约定 `docs/`、`design/`、`changelog/`，仓库当前均不存在 |

## 10. 架构评价

### 优点

- **部署简单**：一个 Node 进程 + PostgreSQL，迁移随启动自动执行，适合自托管。
- **AI 能力抽象清晰**：工具定义、执行、数据访问三层分离，新增能力有固定落点（`tools.ts` + `db/*ByAI` + 系统提示）。
- **AI 容错做得实**：JSON/Function Calling 双策略、参数时间纠偏、结果校验与降级模板，能适配能力较弱的兼容服务。
- **主题系统彻底**：颜色全部走数据库 + CSS 变量，没有散落的硬编码配色。
- **数据一致性有明确规则**：金额绝对值 + 账户全量重算 + 导入稳定编号去重，避免了几类常见账目错乱。

### 约束与技术债

- **安全边界靠人工纪律**：鉴权只在路径级，数据归属靠每个 handler 自己写 `userId` 条件；已存在若干遗漏（见 8.2）。
- **无关系约束**：没有外键导致孤儿数据只能靠应用保证；备份/删除/迁移时要自己维护引用。
- **接口风格不统一**：大量查询用 POST；`entry` 与 `v1` 的会话接口字段名不同（`sessions` / `conversations`）；部分接口绕过 db 层直接写 Prisma。
- **前端重复代码**：`isMobile` 断点判断、弹窗壳、流水查询参数在多个页面重复；`utils/flag.ts` 是全局可变状态，页面间耦合。
- **单进程假设**：AI 幂等缓存、tool_calls 不支持名单都在进程内存，多副本部署行为会退化。
- **AI 上下文无裁剪**：tool_calls 路径把整段会话历史全量发给模型，长会话会推高 token 成本并可能超限。
- **遗留代码/坏页面**：`/api/entry/test`（见 8.2）；`parseBill` / `parseBillFile` / `importFlows` 三个 AI 解析接口没有前端调用方；`server/lib/ai/index.ts` re-export 了 `tools.ts` 中并不存在的 `execAddFlow` / `execQueryFlows` / `execGetStatistics`（本次构建被 tree-shake，未报错，但属于无效导出）；`app/pages/user/typeRelations` 页面使用不存在的 `admin` 布局、`middleware: ["admin"]`，且 `api.ts` 前缀写成不存在的 `api/admin/entry/typeRelations`，侧栏也没有入口，实际不可用；`docker/entrypoint.sh` 未被 Dockerfile 使用。
- **可观测性弱**：只有 `console` 日志，没有结构化日志、指标、追踪；AI 调用成本与失败率无法统计。

## 11. 建议的演进优先级

1. **P0 安全**：删除或加管理员限制 `/api/entry/test`；修复发票接口的路径穿越与归属校验顺序；`receivable/toflow` 补 `userId`；注册接口校验 `openRegister`；强制修改默认 `NUXT_AUTH_SECRET`；管理端 AI 接口对 `apiKey` 做掩码并支持「留空表示不修改」。
2. **P1 一致性/隔离**：把「按 userId 取记录」收敛为统一 helper（如 `findOwnedOrThrow`），新接口默认走它；给 `invoices` 文件访问加 `path.resolve` 前缀校验。
3. **P1 可运维**：加结构化日志（对金额、姓名脱敏）、AI 调用耗时/失败/费用指标；给登录与 AI 接口加限流。
4. **P2 质量**：补 `typecheck` + 最小 Vitest（账户重算、导入去重、时间纠偏、幂等）+ CI 门禁；统一移动端断点为 composable。
5. **P3 重构**：会话接口统一字段；`entry` / `v1` 共用 DTO；清理未接线接口与死代码；把 `flag.ts` 改为按页面的局部状态。

---

### 阅读索引（想改某块时先看这里）

| 关注点 | 入口文件 |
| --- | --- |
| 站点配置/首次初始化 | `server/plugins/initdata.ts`、`server/api/init.post.ts`、`app/pages/init.vue` |
| 登录/鉴权 | `server/api/login.ts`、`server/utils/jwt.ts`、`server/middleware/auth.ts`、`app/middleware/auth.ts` |
| 流水与账户余额 | `server/utils/db/flow.ts`、`server/utils/db/flow-account-balance.ts`、`app/pages/user/flows.client.vue` |
| 导入 | `app/composables/useCsvFlowImport.ts`、`app/utils/flowConvert.ts`、`server/api/entry/flow/imports.ts` |
| Jimi | `server/lib/ai/chat-agent.ts`、`server/lib/ai/tools.ts`、`server/lib/ai/user-chat-service.ts`、`app/components/jimi/JimiChat.vue` |
| 统计数据 | `server/api/entry/analytics/*`、`app/components/charts/*` |
| 主题 | `app/stores/theme.ts`、`server/api/themes/active.get.ts`、`tailwind.config.ts` |
| 备份恢复 | `server/lib/admin-backup.ts`、`server/api/admin/backup/*`、`app/pages/admin/config/BackupRestoreTab.vue` |
| 部署 | `Dockerfile`、`docker/*`、`.github/workflows/docker-release.yaml`、`server/lib/db-migrations.ts` |

## 12. 构建验证记录（2026-12-06 / 修复后 2026-12-07）

环境：Windows、Node `v24.18.1`、pnpm `10.30.3`（经 corepack）、仓库版本 `5.1.6`。

| 检查 | 结果 |
| --- | --- |
| `pnpm install --frozen-lockfile` | 通过；lockfile 与 `package.json` 一致，1186 个包解析成功 |
| `pnpm build`（修复前） | **通过（exit 0）**；客户端 7220 模块、Vue SSR 333 模块、Nitro server 构建完成 |
| `pnpm build`（导入修复后） | **通过（exit 0）**，产物覆盖更新；导入链路改动无构建错误 |
| 产物 | `.output/server/index.mjs` 存在；`.output` 约 48.6 MB（Nitro 统计 39.8 MB / gzip 12.1 MB） |
| 构建期副作用 | `build:before` 重写 `public/openapi.json`（验证后已还原，避免无关 diff） |
| 构建警告 | 单个 chunk > 500 kB、caniuse-lite 过期、Node `DEP0155`、`nuxt:module-preload-polyfill` sourcemap 提示；无错误 |
| 类型检查 | 对 `.nuxt/tsconfig.server.json`、`.nuxt/tsconfig.app.json` 跑 `tsc --noEmit`：本次改动文件无新增错误；全量仍有约 120/126 个既有错误（项目无 `typecheck` 脚本、未装 vue-tsc） |
| 测试 | **未执行**（项目没有测试套件）；导入行为未连接真实 PostgreSQL 做端到端验证 |
| Docker 镜像 | **未验证**（本机未安装 Docker） |
| 运行时启动 | **未验证**（仓库无 `.env`，未连接 PostgreSQL） |

环境备注：

- 本机 DSH 沙箱会拒绝 esbuild 启动子进程与系统临时目录内的文件删除；需在工作区临时目录 + 放开沙箱后才可完整构建。这属于执行环境限制，不是项目缺陷。
- 本机默认 pnpm isolated 布局出现 junction 解析异常（`@nuxt/cli` 不可达），改用 `pnpm install --node-linker=hoisted` 后正常；Linux/Docker 的默认布局不受该 Windows 沙箱问题影响。
- pnpm 10 默认跳过了 `prisma`、`@prisma/engines`、`esbuild`、`@parcel/watcher`、`vue-demi` 的构建脚本；本次构建仍成功，但 `prisma` CLI 相关能力未验证。
- 完整构建只证明「能打包」；能否运行还取决于 `DATABASE_URL`、`NUXT_AUTH_SECRET` 与可用的 PostgreSQL。
