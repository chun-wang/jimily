# 004 - 类型映射支持名称/备注匹配与历史重算

## 目的

在现有「CSV 原始类型 → 标准类型」映射基础上，增加按流水 `name`（名称）和 `description`（备注）的字符串包含匹配：

- 名称/备注命中映射 `source` 时，使用对应 `target`；
- 名称优先于备注，同一字段取最长 `source`；
- 名称/备注都未命中时，回退到现有 `industryType` 精确匹配；
- 仍未命中则保留原分类；
- 所有非空映射都参与名称/备注匹配，不排除通用词；
- 支持对历史流水按新规则重算分类。

## 改动

- `app/utils/flowConvert.ts`
  - 新增 `resolveIndustryType()`：名称 → 备注 → `industryType` 精确匹配 → 原值。
  - 映射列表按数组引用缓存归一化结果，按 `source` 长度降序匹配。
  - `source`/文本做 `NFKC`、空白折叠、trim、英文小写归一化；空 `source`/`target` 跳过。
  - 支付宝、微信、京东金融、模板四个转换器都改为使用新解析函数；模板导入开始走类型映射。
  - `typeConvert()` 保留，内部改为只按 `industryType` 走兼容路径。
- `app/composables/useCsvFlowImport.ts`
  - 解析 CSV 前确保已加载类型映射（`typeRelationStore` 为空时请求 `/api/entry/typeRelation/list`）。
  - 加载失败只记录日志，不阻塞导入。
- `server/utils/type-resolve.ts`
  - 新增服务端同规则解析实现，供历史重算使用；与前端实现保持同步。
- `server/api/entry/flow/type/remap.ts`
  - 新增 `POST /api/entry/flow/type/remap`：
    - 读取当前用户映射（没有则先初始化默认映射）；
    - 逐条检查当前用户流水，按名称/备注/类型解析；
    - 分批事务更新有变化的 `industryType`；
    - 返回 `scanned`、`updated`、`details`（最多 100 条变更明细）。
- `app/pages/user/types.client.vue`
  - 「历史数据映射」改为「历史数据重算」，调用新接口并展示检查/更新数量。
- `app/components/dialog/SetConvertDialog.vue`
  - 说明文字补充名称/备注优先匹配规则。

## 影响范围

- 所有 CSV 导入（支付宝、微信、京东金融、模板）都会先尝试名称/备注匹配，再按类型匹配。
- 历史重算会修改当前用户 `Flow.industryType`，不修改 `TypeRelation`、金额、账户余额等其它字段。
- 因为所有非空映射都参与包含匹配，默认映射中的「收入」「转账」「退款」等短词可能误命中名称/备注；这是按确认需求保留的行为，后续如需控制可加逐条开关或忽略词。
- 历史重算不处理 `FixedFlow`、AI 导入、Jimi 记账、直接调用 `/api/entry/flow/imports` 的 API 客户端；这些入口仍依赖已有分类或前端映射。

## 是否需要数据库迁移

不需要。未修改 `prisma/schema.prisma`。

## 验证结果

- 独立用例验证 `resolveIndustryType`：
  - 名称优先于类型；
  - 名称未命中时备注命中；
  - 名称优先于备注；
  - 文本未命中时类型兜底；
  - 全部未命中保持原类型；
  - 「收入」等通用词参与匹配（符合本次确认）；
  - 服务端实现与前端实现结果一致；
  - 模板导入走映射。
- `tsc --noEmit`：本次改动文件无新增错误（全量仍有既有错误）。
- `pnpm build`：通过（exit 0），客户端、Vue SSR、Nitro server 均构建成功，新增 `flow/type/remap` 路由已进入 `.output`。
- 本地 PGlite E2E：新建测试用户，添加一条 `industryType=其他`、名称为「测试美团订单」的流水，配置 `测试美团 → 测试餐饮` 映射后调用重算接口，返回 `scanned=1 / updated=1 / matchedBy=name`，流水分类变为「测试餐饮」；测试数据已清理。

## 未做事项

- 未把名称/备注匹配下沉到 `/api/entry/flow/imports`、AI 导入或 Jimi 工具；这些入口仍绕过映射。
- 未给 `TypeRelation` 增加逐条「参与文本匹配」开关或唯一约束。
- 未更新 `FixedFlow` 的分类。
- 历史重算没有 dry-run/预览接口，确认后直接更新。
