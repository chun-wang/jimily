import prisma from "~~/server/lib/prisma";
import { DEFAULT_TYPE_RELATIONS } from "~~/server/utils/data";

/** AI 类别识别允许的固定枚举；同时作为系统预置类型初始化 */
export const AI_TYPE_NAMES = [
  "购物消费",
  "交通出行",
  "服饰美容",
  "休闲娱乐",
  "充值缴费",
  "餐饮美食",
  "生活日用",
  "母婴亲子",
  "转账",
  "文体教育",
  "还款",
  "医疗保健",
  "旅游酒店",
] as const;

export const USER_TYPE_NAME_MAX_LENGTH = 50;
export const USER_TYPE_RULE_MAX_LENGTH = 200;

export type UserTypeFlowType = "收入" | "支出" | null;

export interface UserTypeRule {
  id: number;
  name: string;
  flowType: string | null;
  sort: number;
  isSystem: boolean;
  csvSources: string[];
  textPatterns: string[];
}

export interface UserTypeListItem extends UserTypeRule {
  flowCount: number;
  csvMappings: Array<{ id: number; source: string }>;
  textRules: Array<{ id: number; pattern: string }>;
}

export interface UserTypeListResult {
  types: UserTypeListItem[];
  unclassified: Array<{ name: string; flowCount: number }>;
}

export class UserTypeError extends Error {}

/** 名称只做展示用清洗，唯一约束依赖原始大小写；匹配时再统一 normalize */
export function normalizeUserTypeName(value: unknown): string {
  return String(value ?? "")
    .normalize("NFKC")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, USER_TYPE_NAME_MAX_LENGTH);
}

function normalizeRuleText(value: unknown): string {
  return String(value ?? "")
    .normalize("NFKC")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, USER_TYPE_RULE_MAX_LENGTH);
}

function normalizeFlowType(value: unknown): UserTypeFlowType {
  const text = String(value ?? "").trim();
  return text === "收入" || text === "支出" ? text : null;
}

/**
 * 创建类型主表及两张关联表。
 *
 * 按项目约定，这几张表不通过 Prisma migration 维护；应用启动初始化时
 * 用 `CREATE TABLE IF NOT EXISTS` 补齐，已有数据不会受影响。
 */
export async function ensureUserTypeTables(): Promise<void> {
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "user_types" (
      "id" SERIAL NOT NULL,
      "userId" INTEGER NOT NULL,
      "name" VARCHAR(50) NOT NULL,
      "flowType" VARCHAR(20),
      "sort" INTEGER NOT NULL DEFAULT 0,
      "isSystem" BOOLEAN NOT NULL DEFAULT false,
      "createAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updateAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "user_types_pkey" PRIMARY KEY ("id"),
      CONSTRAINT "user_types_userId_name_key" UNIQUE ("userId", "name"),
      CONSTRAINT "user_types_userId_fkey"
        FOREIGN KEY ("userId") REFERENCES "users"("id")
        ON DELETE CASCADE ON UPDATE CASCADE
    )
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "user_types_userId_flowType_sort_idx"
      ON "user_types"("userId", "flowType", "sort")
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "user_type_csv_mappings" (
      "id" SERIAL NOT NULL,
      "userId" INTEGER NOT NULL,
      "typeId" INTEGER NOT NULL,
      "source" VARCHAR(200) NOT NULL,
      "createAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "user_type_csv_mappings_pkey" PRIMARY KEY ("id"),
      CONSTRAINT "user_type_csv_mappings_userId_source_key" UNIQUE ("userId", "source"),
      CONSTRAINT "user_type_csv_mappings_typeId_fkey"
        FOREIGN KEY ("typeId") REFERENCES "user_types"("id")
        ON DELETE CASCADE ON UPDATE CASCADE
    )
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "user_type_csv_mappings_typeId_idx"
      ON "user_type_csv_mappings"("typeId")
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "user_type_text_rules" (
      "id" SERIAL NOT NULL,
      "userId" INTEGER NOT NULL,
      "typeId" INTEGER NOT NULL,
      "pattern" VARCHAR(200) NOT NULL,
      "createAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "user_type_text_rules_pkey" PRIMARY KEY ("id"),
      CONSTRAINT "user_type_text_rules_userId_pattern_key" UNIQUE ("userId", "pattern"),
      CONSTRAINT "user_type_text_rules_typeId_fkey"
        FOREIGN KEY ("typeId") REFERENCES "user_types"("id")
        ON DELETE CASCADE ON UPDATE CASCADE
    )
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "user_type_text_rules_typeId_idx"
      ON "user_type_text_rules"("typeId")
  `);

  // 只记录“旧 TypeRelation 是否已迁移”，避免用户删除规则后被重新补回
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "user_type_migrations" (
      "userId" INTEGER NOT NULL,
      "createAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "user_type_migrations_pkey" PRIMARY KEY ("userId"),
      CONSTRAINT "user_type_migrations_userId_fkey"
        FOREIGN KEY ("userId") REFERENCES "users"("id")
        ON DELETE CASCADE ON UPDATE CASCADE
    )
  `);
}

let userTypeTablesPromise: Promise<void> | null = null;

/** 同一进程只执行一次建表，失败后允许下次请求重试 */
export function ensureUserTypeTablesOnce(): Promise<void> {
  if (!userTypeTablesPromise) {
    userTypeTablesPromise = ensureUserTypeTables().catch((err) => {
      userTypeTablesPromise = null;
      throw err;
    });
  }
  return userTypeTablesPromise;
}

const userTypeInitPromises = new Map<number, Promise<void>>();

/**
 * 首次访问该用户类型数据时补齐系统类型、旧映射和流水分类。
 * 幂等；并发调用复用同一个 Promise。
 */
export function ensureUserTypes(userId: number): Promise<void> {
  const running = userTypeInitPromises.get(userId);
  if (running) return running;

  const task = initializeUserTypes(userId).catch((err) => {
    userTypeInitPromises.delete(userId);
    throw err;
  });
  userTypeInitPromises.set(userId, task);
  return task;
}

async function initializeUserTypes(userId: number): Promise<void> {
  await ensureUserTypeTablesOnce();

  // 只有第一次初始化时才迁移旧 TypeRelation，避免用户删除规则后被重新补回
  const migrationRows = await prisma.$queryRawUnsafe<Array<{ userId: number }>>(
    `SELECT "userId" FROM "user_type_migrations" WHERE "userId" = $1`,
    userId,
  );
  const shouldMigrateLegacy = migrationRows.length === 0;

  // 1. 固定 13 个 AI 枚举一定存在，且不允许通过页面删除/改名
  await prisma.userType.createMany({
    data: AI_TYPE_NAMES.map((name, index) => ({
      userId,
      name,
      flowType: null,
      sort: index,
      isSystem: true,
    })),
    skipDuplicates: true,
  });

  // 2. 读取旧映射；旧表仍保留，但只作为迁移来源，不再写入
  const legacyRelations = await prisma.typeRelation.findMany({
    where: { userId },
    orderBy: [{ target: "asc" }, { id: "asc" }],
    select: { source: true, target: true },
  });

  // 3. 流水里已经出现的分类全部纳入类型表，保证类型列表是全量
  const flowTypes = await prisma.flow.findMany({
    where: { userId, industryType: { not: null } },
    distinct: ["industryType"],
    select: { industryType: true },
  });

  const desiredNames = new Map<string, string>();
  for (const name of AI_TYPE_NAMES) desiredNames.set(name, name);
  if (shouldMigrateLegacy) {
    for (const relation of legacyRelations) {
      const name = normalizeUserTypeName(relation.target);
      if (name) desiredNames.set(name, name);
    }
    // 旧表为空时沿用旧逻辑的默认映射目标，保证默认行为不变
    if (legacyRelations.length === 0) {
      for (const target of Object.values(DEFAULT_TYPE_RELATIONS)) {
        const name = normalizeUserTypeName(target);
        if (name) desiredNames.set(name, name);
      }
    }
  }
  for (const row of flowTypes) {
    const name = normalizeUserTypeName(row.industryType);
    if (name) desiredNames.set(name, name);
  }

  const missingNames = Array.from(desiredNames.values());
  if (missingNames.length > 0) {
    await prisma.userType.createMany({
      data: missingNames.map((name, index) => ({
        userId,
        name,
        flowType: null,
        sort: 100 + index,
        isSystem: false,
      })),
      skipDuplicates: true,
    });
  }

  // 4. 仅首次初始化时，把旧映射生成 CSV 精确映射和字符串匹配规则
  const relationSource = !shouldMigrateLegacy
    ? []
    : legacyRelations.length
      ? legacyRelations
      : Object.entries(DEFAULT_TYPE_RELATIONS).map(([source, target]) => ({
          source,
          target,
        }));

  if (relationSource.length > 0) {
    const types = await prisma.userType.findMany({
      where: { userId },
      select: { id: true, name: true },
    });
    const typeIdByName = new Map(types.map((type) => [type.name, type.id]));
    const csvData: Array<{ userId: number; typeId: number; source: string }> =
      [];
    const textData: Array<{ userId: number; typeId: number; pattern: string }> =
      [];

    for (const relation of relationSource) {
      const target = normalizeUserTypeName(relation.target);
      const source = normalizeRuleText(relation.source);
      const typeId = typeIdByName.get(target);
      if (!source || !typeId) continue;
      csvData.push({ userId, typeId, source });
      textData.push({ userId, typeId, pattern: source });
    }

    if (csvData.length > 0) {
      await prisma.userTypeCsvMapping.createMany({
        data: csvData,
        skipDuplicates: true,
      });
    }
    if (textData.length > 0) {
      await prisma.userTypeTextRule.createMany({
        data: textData,
        skipDuplicates: true,
      });
    }
  }

  if (shouldMigrateLegacy) {
    await prisma.$executeRawUnsafe(
      `INSERT INTO "user_type_migrations" ("userId") VALUES ($1) ON CONFLICT ("userId") DO NOTHING`,
      userId,
    );
  }
}

/** 供重算/导入使用的完整规则集；顺序与列表一致 */
export async function getUserTypeRules(userId: number): Promise<UserTypeRule[]> {
  await ensureUserTypes(userId);

  const types = await prisma.userType.findMany({
    where: { userId },
    orderBy: [{ isSystem: "desc" }, { sort: "asc" }, { id: "asc" }],
    select: {
      id: true,
      name: true,
      flowType: true,
      sort: true,
      isSystem: true,
    },
  });

  const typeIds = types.map((type) => type.id);
  const [csvRows, textRows] = await Promise.all([
    typeIds.length
      ? prisma.userTypeCsvMapping.findMany({
          where: { userId, typeId: { in: typeIds } },
          orderBy: { source: "asc" },
          select: { typeId: true, source: true },
        })
      : Promise.resolve([]),
    typeIds.length
      ? prisma.userTypeTextRule.findMany({
          where: { userId, typeId: { in: typeIds } },
          orderBy: { pattern: "asc" },
          select: { typeId: true, pattern: true },
        })
      : Promise.resolve([]),
  ]);

  const csvByType = new Map<number, string[]>();
  for (const row of csvRows) {
    const list = csvByType.get(row.typeId) ?? [];
    list.push(row.source);
    csvByType.set(row.typeId, list);
  }
  const textByType = new Map<number, string[]>();
  for (const row of textRows) {
    const list = textByType.get(row.typeId) ?? [];
    list.push(row.pattern);
    textByType.set(row.typeId, list);
  }

  return types.map((type) => ({
    id: type.id,
    name: type.name,
    flowType: type.flowType,
    sort: type.sort,
    isSystem: type.isSystem,
    csvSources: csvByType.get(type.id) ?? [],
    textPatterns: textByType.get(type.id) ?? [],
  }));
}

/** 把规则集转成现有解析器使用的 source/target 结构 */
export function buildUserTypeRelations(
  rules: readonly UserTypeRule[],
  kind: "csv" | "text",
): Array<{ source: string; target: string }> {
  return rules.flatMap((rule) => {
    const sources = kind === "csv" ? rule.csvSources : rule.textPatterns;
    return sources.map((source) => ({ source, target: rule.name }));
  });
}

/**
 * 按流水收支范围过滤规则后再转换：
 * 收/支类型只能命中共用类型或同范围类型，避免收入规则误匹配支出流水。
 */
export function buildUserTypeRelationsForFlow(
  rules: readonly UserTypeRule[],
  kind: "csv" | "text",
  flowType?: string | null,
): Array<{ source: string; target: string }> {
  const scope: "收入" | "支出" | null =
    flowType === "收入" || flowType === "支出" ? flowType : null;
  const filtered = scope
    ? rules.filter((rule) => !rule.flowType || rule.flowType === scope)
    : rules;
  return buildUserTypeRelations(filtered, kind);
}

/** 确保一组类型名称存在；导入/重算遇到未知分类时自动建档 */
export async function ensureUserTypesByName(
  userId: number,
  names: readonly string[],
): Promise<Map<string, number>> {
  await ensureUserTypes(userId);

  const normalized = Array.from(
    new Set(
      names
        .map((name) => normalizeUserTypeName(name))
        .filter((name): name is string => Boolean(name)),
    ),
  );
  if (normalized.length === 0) return new Map();

  const existing = await prisma.userType.findMany({
    where: { userId, name: { in: normalized } },
    select: { id: true, name: true },
  });
  const existingNames = new Set(existing.map((type) => type.name));
  const missing = normalized.filter((name) => !existingNames.has(name));

  if (missing.length > 0) {
    await prisma.userType.createMany({
      data: missing.map((name, index) => ({
        userId,
        name,
        flowType: null,
        sort: 1000 + index,
        isSystem: false,
      })),
      skipDuplicates: true,
    });
  }

  const all = await prisma.userType.findMany({
    where: { userId, name: { in: normalized } },
    select: { id: true, name: true },
  });
  return new Map(all.map((type) => [type.name, type.id]));
}

/** 类型管理页：全量类型 + 未归类流水分类 */
export async function listUserTypes(userId: number): Promise<UserTypeListResult> {
  await ensureUserTypes(userId);

  const [types, flowGroups] = await Promise.all([
    prisma.userType.findMany({
      where: { userId },
      orderBy: [{ isSystem: "desc" }, { sort: "asc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        flowType: true,
        sort: true,
        isSystem: true,
      },
    }),
    prisma.flow.groupBy({
      by: ["industryType"],
      where: { userId, industryType: { not: null } },
      _count: { _all: true },
    }) as unknown as Promise<
      Array<{ industryType: string | null; _count: { _all: number } }>
    >,
  ]);

  const typeIds = types.map((type) => type.id);
  const [csvMappings, textRules] = await Promise.all([
    typeIds.length
      ? prisma.userTypeCsvMapping.findMany({
          where: { userId, typeId: { in: typeIds } },
          orderBy: { source: "asc" },
          select: { id: true, typeId: true, source: true },
        })
      : Promise.resolve(
          [] as Array<{ id: number; typeId: number; source: string }>,
        ),
    typeIds.length
      ? prisma.userTypeTextRule.findMany({
          where: { userId, typeId: { in: typeIds } },
          orderBy: { pattern: "asc" },
          select: { id: true, typeId: true, pattern: true },
        })
      : Promise.resolve(
          [] as Array<{ id: number; typeId: number; pattern: string }>,
        ),
  ]);

  const csvByType = new Map<number, Array<{ id: number; source: string }>>();
  for (const row of csvMappings) {
    const list = csvByType.get(row.typeId) ?? [];
    list.push({ id: row.id, source: row.source });
    csvByType.set(row.typeId, list);
  }
  const textByType = new Map<number, Array<{ id: number; pattern: string }>>();
  for (const row of textRules) {
    const list = textByType.get(row.typeId) ?? [];
    list.push({ id: row.id, pattern: row.pattern });
    textByType.set(row.typeId, list);
  }

  const countByName = new Map<string, number>();
  for (const group of flowGroups) {
    const name = normalizeUserTypeName(group.industryType);
    if (!name) continue;
    countByName.set(name, group._count._all);
  }

  const typeNames = new Set(types.map((type) => type.name));
  const unclassified = Array.from(countByName.entries())
    .filter(([name]) => !typeNames.has(name))
    .map(([name, flowCount]) => ({ name, flowCount }))
    .sort((a, b) => b.flowCount - a.flowCount || a.name.localeCompare(b.name));

  return {
    types: types.map((type) => ({
      id: type.id,
      name: type.name,
      flowType: type.flowType,
      sort: type.sort,
      isSystem: type.isSystem,
      csvSources: (csvByType.get(type.id) ?? []).map((row) => row.source),
      textPatterns: (textByType.get(type.id) ?? []).map((row) => row.pattern),
      csvMappings: csvByType.get(type.id) ?? [],
      textRules: textByType.get(type.id) ?? [],
      flowCount: countByName.get(type.name) ?? 0,
    })),
    unclassified,
  };
}

/** 流水编辑/筛选使用的类型下拉；传入收支类型时包含通用类型 */
export async function getIndustryTypeNames(
  userId: number,
  flowType?: string | null,
): Promise<string[]> {
  await ensureUserTypes(userId);
  const normalizedFlowType = normalizeFlowType(flowType);

  const types = await prisma.userType.findMany({
    where: {
      userId,
      ...(normalizedFlowType
        ? { OR: [{ flowType: normalizedFlowType }, { flowType: null }] }
        : {}),
    },
    orderBy: [{ isSystem: "desc" }, { sort: "asc" }, { name: "asc" }],
    select: { name: true },
  });
  return types.map((type) => type.name);
}

export async function createUserType(
  userId: number,
  input: { name?: unknown; flowType?: unknown },
): Promise<{ id: number; name: string }> {
  await ensureUserTypes(userId);
  const name = normalizeUserTypeName(input.name);
  if (!name) throw new UserTypeError("类型名称不能为空");

  try {
    return await prisma.userType.create({
      data: {
        userId,
        name,
        flowType: normalizeFlowType(input.flowType),
        sort: 1000,
        isSystem: false,
      },
      select: { id: true, name: true },
    });
  } catch (err) {
    if ((err as { code?: string })?.code === "P2002") {
      throw new UserTypeError("类型名称已存在");
    }
    throw err;
  }
}

export async function updateUserType(
  userId: number,
  input: { id?: unknown; name?: unknown; flowType?: unknown },
): Promise<{ id: number; name: string }> {
  await ensureUserTypes(userId);
  const id = Number(input.id);
  if (!Number.isInteger(id) || id <= 0) {
    throw new UserTypeError("类型 ID 无效");
  }

  const existing = await prisma.userType.findFirst({
    where: { id, userId },
    select: { id: true, name: true, isSystem: true },
  });
  if (!existing) throw new UserTypeError("类型不存在");

  const nextName =
    input.name === undefined
      ? existing.name
      : normalizeUserTypeName(input.name);
  if (!nextName) throw new UserTypeError("类型名称不能为空");
  const isSystemType =
    existing.isSystem ||
    (AI_TYPE_NAMES as readonly string[]).includes(existing.name);
  if (isSystemType && nextName !== existing.name) {
    throw new UserTypeError("系统预置类型不允许改名");
  }

  const nextFlowType =
    input.flowType === undefined
      ? undefined
      : normalizeFlowType(input.flowType);

  try {
    await prisma.$transaction(async (tx) => {
      if (nextName !== existing.name) {
        await tx.flow.updateMany({
          where: { userId, industryType: existing.name },
          data: { industryType: nextName },
        });
      }
      await tx.userType.update({
        where: { id: existing.id },
        data: {
          name: nextName,
          ...(nextFlowType !== undefined ? { flowType: nextFlowType } : {}),
        },
      });
    });
  } catch (err) {
    if ((err as { code?: string })?.code === "P2002") {
      throw new UserTypeError("类型名称已存在");
    }
    throw err;
  }

  return { id: existing.id, name: nextName };
}

export async function deleteUserType(
  userId: number,
  input: { id?: unknown; reassignToTypeId?: unknown },
): Promise<void> {
  await ensureUserTypes(userId);
  const id = Number(input.id);
  if (!Number.isInteger(id) || id <= 0) {
    throw new UserTypeError("类型 ID 无效");
  }

  const existing = await prisma.userType.findFirst({
    where: { id, userId },
    select: { id: true, name: true, isSystem: true },
  });
  if (!existing) throw new UserTypeError("类型不存在");
  if (
    existing.isSystem ||
    (AI_TYPE_NAMES as readonly string[]).includes(existing.name)
  ) {
    throw new UserTypeError("系统预置类型不允许删除");
  }

  const flowCount = await prisma.flow.count({
    where: { userId, industryType: existing.name },
  });

  let reassignId: number | null = null;
  if (input.reassignToTypeId !== undefined && input.reassignToTypeId !== null) {
    reassignId = Number(input.reassignToTypeId);
    if (!Number.isInteger(reassignId) || reassignId <= 0) {
      throw new UserTypeError("目标类型 ID 无效");
    }
    if (reassignId === existing.id) {
      throw new UserTypeError("目标类型不能是当前类型");
    }
    const target = await prisma.userType.findFirst({
      where: { id: reassignId, userId },
      select: { id: true, name: true },
    });
    if (!target) throw new UserTypeError("目标类型不存在");
  } else if (flowCount > 0) {
    throw new UserTypeError(`该类型仍被 ${flowCount} 条流水使用，请先选择迁移目标`);
  }

  await prisma.$transaction(async (tx) => {
    if (reassignId !== null) {
      const target = await tx.userType.findFirst({
        where: { id: reassignId, userId },
        select: { name: true },
      });
      if (!target) throw new UserTypeError("目标类型不存在");
      await tx.flow.updateMany({
        where: { userId, industryType: existing.name },
        data: { industryType: target.name },
      });
    }
    await tx.userType.delete({ where: { id: existing.id } });
  });
}

export async function saveUserTypeRules(
  userId: number,
  input: { typeId?: unknown; csv?: unknown; text?: unknown },
): Promise<{ csv: number; text: number }> {
  await ensureUserTypes(userId);
  const typeId = Number(input.typeId);
  if (!Number.isInteger(typeId) || typeId <= 0) {
    throw new UserTypeError("类型 ID 无效");
  }
  const type = await prisma.userType.findFirst({
    where: { id: typeId, userId },
    select: { id: true },
  });
  if (!type) throw new UserTypeError("类型不存在");

  const csv = Array.isArray(input.csv)
    ? Array.from(
        new Set(
          input.csv
            .map((value) => normalizeRuleText(value))
            .filter(Boolean),
        ),
      )
    : [];
  const text = Array.isArray(input.text)
    ? Array.from(
        new Set(
          input.text
            .map((value) => normalizeRuleText(value))
            .filter(Boolean),
        ),
      )
    : [];

  try {
    await prisma.$transaction(async (tx) => {
      await tx.userTypeCsvMapping.deleteMany({
        where: { userId, typeId: type.id },
      });
      await tx.userTypeTextRule.deleteMany({
        where: { userId, typeId: type.id },
      });
      if (csv.length > 0) {
        await tx.userTypeCsvMapping.createMany({
          data: csv.map((source) => ({ userId, typeId: type.id, source })),
        });
      }
      if (text.length > 0) {
        await tx.userTypeTextRule.createMany({
          data: text.map((pattern) => ({
            userId,
            typeId: type.id,
            pattern,
          })),
        });
      }
    });
  } catch (err) {
    if ((err as { code?: string })?.code === "P2002") {
      throw new UserTypeError("该映射串已关联到其他类型，请先在原类型中移除");
    }
    throw err;
  }

  return { csv: csv.length, text: text.length };
}
