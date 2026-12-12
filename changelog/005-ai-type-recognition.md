# 005 - AI 类别识别开关与提示词

## 目的

在分类设置页提供可选的 AI 类别识别：用户开启后，流水导入和历史分类重算在类型映射未命中时调用已启用的 AI 服务识别消费类型；提示词可由用户修改，默认关闭。

## 改动

- `prisma/schema.prisma`
  - 新增独立模型 `UserTypeAISetting`，映射表 `user_type_ai_settings`：`userId` 唯一，`enabled` 默认 `false`，`prompt` 可空。
  - `User` 模型和 `users` 表结构保持不变。
- `server/utils/db/user-type-ai-setting.ts`（新增）
  - `ensureUserTypeAISettingTable()`：应用初始化时用 `CREATE TABLE IF NOT EXISTS` 创建 `user_type_ai_settings`，不改动任何既有表。
- `server/plugins/initdata.ts`
  - 在 `ensureDatabaseMigrations()` 之后调用 `ensureUserTypeAISettingTable()`，启动时自动补表；建表失败只记录错误，不阻断应用启动。
- `server/utils/db/user.ts`
  - `getUserTypeAISetting(userId)` 改为查询独立表；没有记录时返回默认关闭。
  - `updateUserTypeAISetting(userId, { enabled, prompt })` 改为对独立表 upsert。
- `server/api/entry/flow/type/ai-setting.get.ts`（新增）
  - `GET /api/entry/flow/type/ai-setting`：返回当前用户开关、当前生效提示词、系统默认提示词。
- `server/api/entry/flow/type/ai-setting.post.ts`（新增）
  - `POST /api/entry/flow/type/ai-setting`：保存开关与提示词，只从 JWT 取 `userId`。
  - 提示词 trim 后不能为空，最长 8000 字符；与默认提示词完全一致时落库为 `null`，便于默认提示词后续升级自动生效。
- `server/lib/ai/type-recognize-parse.ts`（新增）
  - 标准消费类型枚举、文本清洗、JSON 提取、单条/批量结果解析与枚举校验。
  - 纯函数，不依赖 Prisma/OpenAI，便于单测。
- `server/lib/ai/type-recognize.ts`（新增）
  - `DEFAULT_TYPE_AI_PROMPT`：产品给定的默认提示词。
  - `recognizeFlowTypesWithAI(inputs, prompt?, logContext?)`：复用 `getAIClient()` / `getAIProviderConfig()`，按 20 条一批请求，`response_format: json_object`，温度 0.1；失败只记日志，不抛错。
  - 每次请求打印 `[AI类别识别] 请求内容`（logContext、model、maxTokens、temperature、systemPrompt、userPrompt）和 `[AI类别识别] 返回内容`（logContext、model、原始 content、解析后的 results、finishReason、usage）；不打印 API Key。
- `server/api/entry/flow/imports.ts`
  - 写库前调用 `enrichIndustryTypesWithAI`：只处理支出、类型映射未命中或分类为空/「其他」的待导入流水；已是标准类型的不重复识别。
  - 接口返回值新增 `aiTypeApplied`，表示 AI 实际补充分类条数。
- `server/api/entry/flow/type/remap.ts`
  - 对每条流水依次按「名称/备注映射 > AI > 原始 `industryType` 精确映射 > 原分类」降级：名称/备注命中即终止；未命中的支出流水立即逐条调用 `recognizeFlowTypesWithAI`；AI 无有效枚举结果时再用原始分类精确映射，仍未命中才保留原分类；识别结果与规则更新一起分批落库，`details.matchedBy` 增加 `ai`。
  - 每条流水输出 `[历史重算]` 日志：名称/备注映射命中更新、名称/备注映射无变化、名称/备注未命中调用 AI、跳过 AI 条件、AI 识别更新、AI 无有效结果后继续原始分类映射、原始分类映射更新/无变化、全部未命中；备注在日志中截断到 100 字。
  - 调用 AI 时把 `userId`、`flowId` 等上下文传给识别模块，`[AI类别识别]` 请求/返回日志可直接定位到具体流水，并打印系统提示词、用户提示词、原始返回和解析结果。
- `app/utils/table.ts` / `app/utils/flowConvert.ts`
  - `Flow` 新增 `typeMatchedBy`，四个 CSV 转换器写入映射命中方式，供服务端判断是否交给 AI 兜底。
- `app/components/datas/CsvFlowTable.vue`
  - 导入成功提示追加「AI 识别分类 N 条」。
- `app/pages/user/types.client.vue`
  - 分类设置页新增「AI 类别识别」按钮，打开设置对话框：开关、提示词 textarea、恢复默认、保存，按钮上显示开启/关闭状态。
  - 历史重算确认文案在开关开启时提示会调用 AI。
- `app/utils/apis.ts`
  - 新增 `getTypeAISetting()` / `updateTypeAISetting()`。
- `prisma/generated/**`
  - 执行 `prisma generate` 后同步生成客户端；包含 `UserTypeAISetting` 模型及 Prisma 内部的类型归位差异。

## 影响范围

- 默认关闭，未开启时导入、重算行为与改造前一致。
- 开启后，流水导入与「历史数据重算」会对未命中的支出流水发起模型请求，导入耗时和 token 消耗增加。
- 识别只修改 `Flow.industryType`，不改金额、账户、日期等字段。
- 新增独立设置表，既有 `users` 表结构不变，不需要数据库迁移。
- 应用启动时自动创建 `user_type_ai_settings`；生产库账号需要有建表权限。
- 消费商家、支付渠道目前只要求模型输出，未落库。

## 是否需要开发者生成数据库迁移

不需要。本次没有修改任何既有表结构，也没有新建 `prisma/migrations` 文件；`user_type_ai_settings` 由应用启动时的 `ensureUserTypeAISettingTable()` 创建。

## 验证结果

- 解析器单测：用 Node 24 `--experimental-strip-types` 导入真实 `type-recognize-parse.ts`，覆盖批量全局序号映射、批内 1 起局部序号（含乱序）、带空格 key、非法枚举丢弃、单条对象 fallback、```json 代码块、纯数组、非 JSON、中文引号/trim，全部通过。
- `tsc --noEmit` 过滤本次改动文件：无新增错误；整库仍有既有错误。
- 补充 AI 请求/返回日志后，`tsc --noEmit` 过滤改动文件仍无错误；`node scripts/run-nuxt.mjs build` 再次通过（exit 0）。
- `pnpm build`：通过（exit 0），客户端、Vue SSR、Nitro server 均构建成功；`/api/entry/flow/type/ai-setting` 已进入 `.output`。
- 未测试：真实 AI 服务商调用、开启开关后的完整导入/历史重算 E2E、移动端窄屏人工检查。

## 未做事项

- 未提交 Prisma migration；新表由应用初始化创建，无需迁移。
- 未接入 Jimi 工具、AI 账单解析、固定流水、手动新增/编辑流水；这些入口仍依赖调用方分类。
- 未提供并发、超时、重试、token 配额配置。
- 未落库消费商家/支付渠道。
- 历史重算未做 dry-run；开启 AI 后会逐条串行请求，流水很多时耗时明显增加，可能超时。
