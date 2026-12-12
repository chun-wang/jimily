# 006 - 类型独立管理与服务端统一解析

## 目的

把消费类型从“流水去重 + 旧映射表”中独立出来，支持类型新增、改名、适用范围、规则维护和删除；CSV 导入与历史重算统一由服务端解析，导入/重算遇到未知分类时自动补建类型。

## 改动

- `prisma/schema.prisma`
  - 新增 `UserType`（`user_types`）、`UserTypeCsvMapping`（`user_type_csv_mappings`）、`UserTypeTextRule`（`user_type_text_rules`）。
  - 不修改 `User`、`Flow`、`TypeRelation` 等既有模型和表结构。
- `server/utils/db/user-type.ts`（新增）
  - `ensureUserTypeTables()`：原始 DDL 创建三张类型表，并创建内部迁移标记表 `user_type_migrations`。
  - `ensureUserTypes(userId)`：首次访问时补齐 13 个系统类型、迁移旧 `TypeRelation`、补入流水已有分类；用 `user_type_migrations` 保证只迁移一次。
  - `getUserTypeRules()`、`listUserTypes()`、`ensureUserTypesByName()`、`createUserType()`、`updateUserType()`、`deleteUserType()`、`saveUserTypeRules()`、`getIndustryTypeNames()`。
  - 删除类型时若有流水，必须选择迁移目标；系统类型不允许改名/删除。
  - 编辑自定义类型名称遇到已有同名类型时，前端提示合并；确认后复用删除接口的 `reassignToTypeId`，在同一事务内迁移流水并删除当前类型。
- `server/utils/db/user.ts`
  - AI 设置表读取/写入前调用 `ensureUserTypeAISettingTableOnce()`，避免初始化顺序导致接口失败。
- `server/plugins/initdata.ts`
  - 启动时调用 `ensureUserTypeTablesOnce()`；失败只记录日志，首次访问类型接口会重试。
- `server/utils/type-resolve.ts`
  - 拆出 `resolveIndustryTypeByText()` / `resolveIndustryTypeExact()` / `resolveIndustryType()`，服务端导入、重算共用。
- `server/api/entry/flow/imports.ts`
  - 写库前执行 `resolveImportIndustryTypes()`：名称/备注规则 > AI（仅支出）> 原始分类精确映射 > 保留原值；最终分类自动补入类型表。
  - 按流水收支范围过滤规则，避免收入类型误匹配支出流水。
  - 保持 `aiTypeApplied` 返回字段。
- `server/api/entry/flow/type/remap.ts`
  - 历史重算改为同样的“文本规则 > AI > 原始分类精确映射 > 保留”顺序，并统一补类型。
  - 同样按收支范围过滤规则。
- `server/api/entry/typeRelation/**`、`server/utils/db/type-relation.ts`
  - 删除旧映射接口与数据访问层，旧表只保留数据、不再写入。
- `server/api/entry/flow/type/*`
  - 新增 `list`、`add`、`update`、`delete`、`rule/save`；`getIndustryType` 改为读取类型主表。
- `app/pages/user/types.client.vue`
  - 重写为全量类型列表：新增、编辑、删除、规则编辑、未归类、AI 设置、历史重算。
  - 编辑名称与已有类型重复时弹出合并确认；合并只迁移流水，当前类型及其规则删除。
- `app/pages/user/typeRelations/**`、`app/components/dialog/SetConvertDialog.vue`
  - 删除旧映射页面与弹窗；`AppHeader`、`layouts/public.vue`、`utils/flag.ts` 清理入口和状态。
- `app/utils/flowConvert.ts`
  - 保留原有 CSV 解析；客户端不再作为分类映射的最终来源。
- `public/openapi.json`
  - 构建时重新生成，移除旧 `typeRelations` 路由、加入新类型接口。

## 影响范围

- 既有表结构不变，不需要 Prisma migration；新表由应用启动时自动创建。
- 类型页入口不变：`/user/types`；旧 `/user/typeRelations` 页面已删除。
- CSV 导入分类结果改为服务端统一计算；开启 AI 且为支出、名称/备注未命中时会增加模型调用。
- 旧 `TypeRelation` 表保留但不再写入，仅用于首次迁移和管理端备份兼容。
- 导入/重算遇到未知分类会自动新增类型，类型列表可能因此增加。
- 系统 13 个消费类型不可改名/删除；历史类型和新增类型可维护。

## 是否需要开发者生成数据库迁移

不需要。本次没有修改既有表，也没有新增 `prisma/migrations` 文件；新表由 `ensureUserTypeTables()` 在应用启动/首次访问时用 `CREATE TABLE IF NOT EXISTS` 创建。生产库账号需要建表权限。

## 验证结果

- `pnpm build`：通过（exit 0），Nuxt 客户端、SSR、Nitro 均构建成功；新类型接口进入 `.output`，旧 `typeRelations` 路由消失。
- `tsc --noEmit -p .nuxt/tsconfig.server.json` 过滤本次改动文件：无新增错误；项目全量仍有既有错误。
- `tsc --noEmit -p .nuxt/tsconfig.app.json` 过滤类型页、导入 composable、flowConvert 等：无新增错误。
- 重名合并交互改动后重新构建：通过（exit 0）。
- 未测试：真实 PostgreSQL 启动、类型新增/改名/删除/重名合并的 E2E、CSV 导入全流程、历史重算 AI 调用、移动端人工检查。

## 未做事项

- 未生成 Prisma migration；新表由初始化 DDL 创建。
- 未把旧 `TypeRelation` 数据迁移到新表后再删表；旧表保留。
- 未修改管理端备份恢复以纳入新类型表；恢复旧备份后类型规则可能需要重新配置。
- 未处理历史重算的并发、超时、重试、dry-run。
- 未落库 AI 返回的消费商家/支付渠道。
