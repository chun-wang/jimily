# 001 - 修复流水导入的表头识别与逐行校验

## 目的

支付宝/微信/京东 CSV 在表头行识别失败（编码、BOM、格式变化）时，前端仍继续转换，产出 `day: undefined`、`money: undefined`、`flowType: "undefined"`、`description: "undefined-undefined-undefined"` 的流水；后端直接 `new Date(undefined)` / `Number(undefined)` 交给 `prisma.flow.createMany`，导致整批导入以 `PrismaClientValidationError: Invalid value for argument day` 失败。同时 `overwrite` 模式会在校验前清空用户流水。

本次将导入改为「先校验、再落库；无效行跳过并返回明细」，并统一了流水页重复的 CSV 解析实现。

## 改动

- `app/utils/flowConvert.ts`
  - 新增安全取单元格/文本/金额的辅助函数，空值与 `"undefined"`/`"null"`/`"NaN"` 统一收敛为空。
  - 表头探测支持 BOM、空白与「交易时间(北京时间)」等后缀。
  - 兼容 `金额`/`金额(元)`/`金额（元）`、`交易对方`/`商品`/`交易说明`、`支付/付款方式`/`收/付款方式` 等列名差异。
  - `typeConvert` 对空分类返回空串，不再产生 `undefined`。
  - 导出 `getRequiredHeaders` / `findMissingHeaders`，供导入前校验。
- `app/composables/useCsvFlowImport.ts`
  - CSV 先按 UTF-8（严格模式）解码并处理 BOM，失败回退 GB18030；不再固定按 GB2312 解码。
  - 解析前校验必需表头，缺失时中止并提示具体列名，不再打开预览。
  - 日期统一为 `YYYY-MM-DD`（Excel 序列号/日期字符串均可），逐行校验日期、金额、收支类型；无效行计数忽略。
  - 有效行为 0 时不打开预览；有忽略行时提示有效/忽略数量。
- `app/pages/user/flows.client.vue`
  - 删除页面内重复的 CSV 解析代码，统一改用 `useCsvFlowImport`，与日历页、Jimi 页共用同一实现。
- `app/components/datas/CsvFlowTable.vue`、`app/components/dialog/FlowCustomImport.vue`
  - 提交前再校验一次流水字段；导入成功后展示导入/重复/无效数量；全部无效时保留弹窗并提示，不再只显示笼统的「导入失败」。
- `server/api/entry/flow/imports.ts`
  - 逐行校验并归一化 `day` / `money` / `flowType`；无效行跳过，响应返回 `invalidCount`、`invalidRows`（前 50 条）。
  - 金额按收支类型取绝对值；`industryType` 缺省为「其他」，名称缺省为「未命名」。
  - 只为有效行解析资金账户；`flowNo` 使用校验后的日期/金额/名称生成。
  - `overwrite` 的「清空 + 写入 + 账户余额重算」放入同一事务；无有效行时拒绝清空。
- `server/lib/ai/index.ts`
  - 移除 `tools.ts` 中不存在的 `execAddFlow` / `execQueryFlows` / `execGetStatistics` re-export。

## 影响范围

- 页面：`/user/flows`、`/user/calendar`、`/user/jimi` 的账单导入。
- 接口：`POST /api/entry/flow/imports` 的响应新增 `invalidCount`、`invalidRows`、`total`；原有 `count`、`skipped` 语义保持不变（`skipped` 仅统计重复）。
- 行为变化：表头缺失或行数据无效时不再整批 500，而是明确提示并跳过无效行；`overwrite` 无有效数据时不再清空原流水。

## 是否需要数据库迁移

不需要。未修改 `prisma/schema.prisma`，未新增/修改 `prisma/migrations`。

## 验证结果

- `pnpm build`：通过（exit 0），客户端 7220 模块、Vue SSR 333 模块、Nitro server 均构建成功。
- `tsc --noEmit`（`.nuxt/tsconfig.server.json`、`.nuxt/tsconfig.app.json`）：本次改动文件无新增错误；全量仍有约 120/126 个既有错误，项目暂无 `typecheck` 脚本与 vue-tsc。
- 用 esbuild 打包 `flowConvert` 的独立用例（stub 掉 Vue store）验证：正常支付宝行、空表头、模板 `收/付款方式`、`¥1,234.56`、BOM/带后缀表头均符合预期。
- 未执行：连接真实 PostgreSQL 的端到端导入测试（仓库无 `.env`，本机未提供数据库）；Docker 镜像构建。
- 建议开发者在有数据库的环境用支付宝/微信/京东实际账单各回归一次，重点覆盖：GBK 文件、UTF-8 文件、表头行偏移、含无效行、`overwrite`。

## 未做事项

- `/api/entry/ai/parseBill`、`parseBillFile`、`importFlows` 三个未接线的 AI 解析接口未加同样的逐行校验。
- 导入流水 `flowNo` 仍是全局唯一；不同用户导入相同第三方订单号时可能冲突，本次未改编号策略。
- `prisma.config.ts` 的 `dotenv` 依赖、`/user/typeRelations` 坏页面未在本次处理。
