# 类型独立管理与 AI 类别识别设计

## 背景

此前分类设置页的“分类映射”直接读写 `user_type_relations`，类型本身没有独立数据，只能从流水里 `distinct` 出来；CSV 导入由前端按映射改分类。分类名称、规则、AI 设置分散，无法稳定管理。

本次把类型、CSV 映射、名称/备注规则拆成独立表，CSV 导入和历史重算统一走服务端解析；AI 类别识别复用现有 AI 服务商配置。

## 目标

- 类型管理页展示全量类型：系统 13 个消费类型、历史类型、流水里出现但未登记的类型。
- 支持新增、改名、设置适用收支范围、删除（有流水时必须迁移）。
- 每个类型可配置两类规则：`CSV/第三方原始分类` 精确映射，`名称/备注` 字符串匹配。
- CSV 导入和历史重算统一按：名称/备注规则 > AI（仅支出）> 原始分类精确映射 > 保留原值。
- 导入/重算遇到类型表里没有的分类时自动补建类型。
- AI 类别识别开关默认关闭，提示词可编辑，默认值由产品给定。
- 不改现有业务表结构；新表在应用启动时用 `CREATE TABLE IF NOT EXISTS` 创建。

## 非目标

- 不自动重算历史流水；仍由用户点击“历史数据重算”。
- 不为收入、不计收支调用 AI。
- 不新增 AI 服务商配置，不把 API Key 下发给前端。
- 不修改 `Flow` 表，不新增 `typeId` 外键；流水仍以 `industryType` 文本保存类型名称。
- 不迁移/删除旧 `user_type_relations` 表，保留作历史数据和管理端备份兼容。

## 数据模型

新表由 `server/utils/db/user-type.ts` 的 `ensureUserTypeTables()` 用原始 DDL 创建，不通过 Prisma migration 维护。`prisma/schema.prisma` 只声明前三张表，供 Prisma Client 类型与查询使用。

### `user_types`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | Int | 主键 |
| `userId` | Int | 用户 ID |
| `name` | String(50) | 类型名称，同一用户唯一 |
| `flowType` | String? | `支出` / `收入` / `null`（通用） |
| `sort` | Int | 排序，系统类型 0-12 |
| `isSystem` | Boolean | 系统 13 个 AI 枚举类型，不允许改名/删除 |
| `createAt` / `updateAt` | DateTime | 时间 |

### `user_type_csv_mappings`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | Int | 主键 |
| `userId` | Int | 用户 ID |
| `typeId` | Int | 指向 `user_types`，级联删除 |
| `source` | String(200) | 原始分类字符串，同一用户唯一 |
| `createAt` | DateTime | 创建时间 |

### `user_type_text_rules`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | Int | 主键 |
| `userId` | Int | 用户 ID |
| `typeId` | Int | 指向 `user_types`，级联删除 |
| `pattern` | String(200) | 名称/备注匹配串，同一用户唯一 |
| `createAt` | DateTime | 创建时间 |

### `user_type_migrations`

内部迁移标记表，只记录某用户是否已完成旧 `TypeRelation` 迁移，避免用户删除规则后下次访问又被补回。

## 初始化与迁移

1. `server/plugins/initdata.ts` 启动时调用 `ensureUserTypeTablesOnce()` 建表；建表失败只记录日志，不阻塞应用启动，首次访问类型接口时会重试。
2. 首次访问某用户类型数据时，`ensureUserTypes(userId)` 幂等执行：
   - 补齐 13 个系统类型；
   - 若该用户没有 `user_type_migrations` 记录，读取旧 `TypeRelation`；旧表为空时使用 `DEFAULT_TYPE_RELATIONS`，把 source 写成 CSV 映射和文本规则，把 target 建成类型；
   - 把该用户流水里已经出现的 `industryType` 补入类型表；
   - 成功后写入迁移标记。
3. 旧表只读不写；类型管理页不再提供旧映射入口。

## 服务端解析

`server/utils/type-resolve.ts` 暴露：

- `resolveIndustryTypeByText(input, relations)`：只匹配名称/备注，名称优先；同一字段取最长匹配串。
- `resolveIndustryTypeExact(value, relations)`：原始分类精确匹配。
- `resolveIndustryType(input, relations)`：先文本后精确，供普通调用使用。

`server/api/entry/flow/imports.ts` 与 `server/api/entry/flow/type/remap.ts` 各自按业务顺序调用拆分函数：

解析前按流水的收支范围过滤规则：收/支流水只使用「通用类型 + 同范围类型」，避免收入类型误匹配支出流水。

1. 名称/备注文本规则；
2. 支出且开启 AI 时调用模型；
3. AI 无有效结果时按原始分类精确映射；
4. 仍未命中则保留原分类；
5. 把最终分类名补入类型表（`ensureUserTypesByName`）。

CSV 解析、Excel 解析、去重、账户匹配仍在前端；真正写库前由服务端统一改 `industryType`。

## AI 调用

- 复用 `server/lib/ai/client.ts` 的 `getAIClient()` / `getAIProviderConfig()`。
- OpenAI 兼容 `chat.completions`，`response_format: json_object`，温度 0.1。
- 用户提示词作为 system message；为空时使用 `DEFAULT_TYPE_AI_PROMPT`。
- 导入按 20 条一批；历史重算逐条调用，避免一次请求过大和单条失败影响整批。
- 输出格式为 `{"results":[{"序号":1,"消费类型":"","消费商家":"","支付渠道":""}]}`，解析器兼容单对象、数组、Markdown 代码块和带空格的 key。
- 只接受 13 个系统消费类型，其他值丢弃；只使用“消费类型”字段，商家/渠道不落库。
- 请求与返回内容写服务端日志，包含用户提示词、用户消息、原始返回、解析结果、finishReason、usage；不打印 API Key。
- 未配置 AI、网络失败、非 JSON、超时都由调用方降级为“不修改分类”。

## 前端

- `/user/types` 类型管理页：
  - 工具栏：新增类型、AI 类别识别、历史数据重算、搜索。
  - 列表：名称、系统标记、适用范围、流水数、CSV 规则数、文本规则数、编辑、删除。
  - 未归类：流水里有、类型表里没有的分类，点击带名称打开新增。
  - 规则弹窗：两个 textarea，按行保存。
  - 删除弹窗：有流水时强制选择迁移目标。
  - AI 设置弹窗：开关、提示词、恢复默认、保存。
- 流水编辑/筛选的类型下拉改为读取 `user_types`，按收支范围返回通用 + 对应范围类型。

## 兼容与限制

- 不需要 Prisma migration；生产库账号需要建表权限。
- 旧 `user_type_relations` 表和旧接口保留，但新逻辑不再写入；管理端备份恢复仍会处理旧表。
- 历史重算串行调用 AI，流水多时耗时和费用较高；当前无并发、超时、重试配置。
- 删除类型时只迁移 `Flow.industryType` 文本，不修改账户、金额等字段。
