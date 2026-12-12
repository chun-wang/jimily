import {
  buildUserTypeRelations,
  buildUserTypeRelationsForFlow,
  ensureUserTypesByName,
  getUserTypeAISetting,
  getUserTypeRules,
  normalizeUserTypeName,
} from "~~/server/utils/db";
import { recognizeFlowTypesWithAI } from "~~/server/lib/ai/type-recognize";
import {
  resolveIndustryTypeByText,
  resolveIndustryTypeExact,
} from "~~/server/utils/type-resolve";
import prisma from "~~/server/lib/prisma";

const LOG_PREFIX = "[历史重算]";
const LOG_TEXT_MAX_LENGTH = 100;

/** 日志里截断长文本，避免单条流水把整段备注打出来 */
function summarizeText(value: unknown): string {
  const text = String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > LOG_TEXT_MAX_LENGTH
    ? `${text.slice(0, LOG_TEXT_MAX_LENGTH)}...`
    : text;
}

/**
 * @swagger
 * /api/entry/flow/type/remap:
 *   post:
 *     summary: 按当前类型规则重算历史流水分类
 *     description: |
 *       对每条流水依次按「名称/备注匹配 → AI 识别 → CSV 原始分类精确匹配」降级；
 *       名称/备注未命中且开启 AI 类别识别时逐条调用模型，AI 未返回有效类型时再用原始分类匹配；
 *       仍未命中的原始分类会自动补入类型表。只更新当前用户的数据。
 *     tags: ["流水分类"]
 *     security:
 *       - Authorization: []
 *     responses:
 *       200:
 *         description: 重算完成
 *         content:
 *           application/json:
 *             schema:
 *               Result:
 *                 d:
 *                   scanned: number 检查的流水数
 *                   updated: number 实际更新的流水数
 *                   details: array 变更明细（最多 100 条）
 */
export default defineEventHandler(async (event) => {
  const userId = await getUserId(event);

  // 首次调用会初始化系统类型、旧映射和流水分类；之后直接读取规则
  const rules = await getUserTypeRules(userId);
  const textRelations = buildUserTypeRelations(rules, "text");
  const csvRelations = buildUserTypeRelations(rules, "csv");
  const relationCache = new Map<
    string,
    {
      text: ReturnType<typeof buildUserTypeRelationsForFlow>;
      csv: ReturnType<typeof buildUserTypeRelationsForFlow>;
    }
  >();
  const getRelations = (flowType: string | null) => {
    const key =
      flowType === "收入" || flowType === "支出" ? flowType : "all";
    const cached = relationCache.get(key);
    if (cached) return cached;
    const scoped = {
      text: buildUserTypeRelationsForFlow(rules, "text", flowType),
      csv: buildUserTypeRelationsForFlow(rules, "csv", flowType),
    };
    relationCache.set(key, scoped);
    return scoped;
  };

  const flows = await prisma.flow.findMany({
    where: { userId },
    orderBy: { id: "asc" },
    select: {
      id: true,
      name: true,
      description: true,
      industryType: true,
      flowType: true,
      money: true,
      day: true,
    },
  });

  const aiSetting = await getUserTypeAISetting(userId);
  const aiEnabled = Boolean(aiSetting?.enabled);

  console.log(`${LOG_PREFIX} 开始`, {
    userId,
    flowCount: flows.length,
    typeCount: rules.length,
    textRuleCount: textRelations.length,
    csvRuleCount: csvRelations.length,
    aiEnabled,
  });

  const updates: Array<{ id: number; industryType: string }> = [];
  const details: Array<{
    id: number;
    name: string | null;
    oldIndustryType: string;
    newIndustryType: string;
    matchedBy: string;
    matchedSource: string | null;
  }> = [];
  const namesToEnsure = new Set<string>();

  // 每条流水按「名称/备注映射 > AI > CSV 原始分类映射 > 原分类」依次降级
  for (const flow of flows) {
    const oldIndustryType = String(flow.industryType ?? "").trim();
    const fallbackIndustryType =
      normalizeUserTypeName(oldIndustryType) &&
      !["undefined", "null", "NaN"].includes(oldIndustryType)
        ? normalizeUserTypeName(oldIndustryType)
        : "其他";
    const logBase = {
      userId,
      flowId: flow.id,
      name: flow.name,
      description: summarizeText(flow.description),
      flowType: flow.flowType,
      oldIndustryType,
    };
    const hasText = [flow.name, flow.description].some((value) =>
      String(value ?? "").trim(),
    );

    const scopedRelations = getRelations(flow.flowType);

    // 1. 名称/备注映射
    const textResolved = resolveIndustryTypeByText(
      {
        name: flow.name,
        description: flow.description,
      },
      scopedRelations.text,
    );
    if (textResolved.matchedBy !== "none") {
      namesToEnsure.add(textResolved.industryType);
      if (
        textResolved.industryType === oldIndustryType ||
        textResolved.industryType.trim() === ""
      ) {
        console.log(`${LOG_PREFIX} 跳过：名称/备注映射结果无变化`, {
          ...logBase,
          mappedIndustryType: textResolved.industryType,
          matchedBy: textResolved.matchedBy,
          matchedSource: textResolved.matchedSource ?? null,
          reason:
            textResolved.industryType.trim() === ""
              ? "映射目标为空"
              : "映射结果与原分类相同",
        });
        continue;
      }

      console.log(`${LOG_PREFIX} 名称/备注映射命中更新`, {
        ...logBase,
        newIndustryType: textResolved.industryType,
        matchedBy: textResolved.matchedBy,
        matchedSource: textResolved.matchedSource ?? null,
      });
      updates.push({
        id: flow.id,
        industryType: textResolved.industryType,
      });
      details.push({
        id: flow.id,
        name: flow.name,
        oldIndustryType,
        newIndustryType: textResolved.industryType,
        matchedBy: textResolved.matchedBy,
        matchedSource: textResolved.matchedSource ?? null,
      });
      continue;
    }

    // 2. 名称/备注未命中后再调用 AI；不满足条件直接进入第 3 步
    if (aiEnabled && flow.flowType === "支出" && hasText) {
      console.log(`${LOG_PREFIX} 名称/备注未命中，调用 AI 识别`, logBase);
      const aiResults = await recognizeFlowTypesWithAI(
        [
          {
            name: flow.name,
            description: flow.description,
            industryType: oldIndustryType,
            flowType: flow.flowType,
            money: flow.money,
            day: flow.day.toISOString().slice(0, 10),
          },
        ],
        aiSetting?.prompt,
        logBase,
      );
      const aiIndustryType = aiResults.get(0);

      if (!aiIndustryType) {
        console.log(`${LOG_PREFIX} AI 无有效结果，继续尝试原始分类映射`, logBase);
      } else if (aiIndustryType === oldIndustryType) {
        namesToEnsure.add(aiIndustryType);
        console.log(`${LOG_PREFIX} AI 结果与原分类相同`, {
          ...logBase,
          aiIndustryType,
        });
        continue;
      } else {
        namesToEnsure.add(aiIndustryType);
        console.log(`${LOG_PREFIX} AI 识别更新`, {
          ...logBase,
          newIndustryType: aiIndustryType,
        });
        updates.push({ id: flow.id, industryType: aiIndustryType });
        details.push({
          id: flow.id,
          name: flow.name,
          oldIndustryType,
          newIndustryType: aiIndustryType,
          matchedBy: "ai",
          matchedSource: null,
        });
        continue;
      }
    } else {
      const reason = !aiEnabled
        ? "AI 未开启"
        : flow.flowType !== "支出"
          ? "非支出流水"
          : "名称为空且备注为空";
      console.log(`${LOG_PREFIX} 跳过 AI：名称/备注未命中且不满足条件`, {
        ...logBase,
        reason,
      });
    }

    // 3. 最后用原始 industryType 做 CSV 精确匹配
    const typeResolved = resolveIndustryTypeExact(
      oldIndustryType,
      scopedRelations.csv,
    );
    if (typeResolved.matchedBy === "none") {
      namesToEnsure.add(fallbackIndustryType);
      console.log(`${LOG_PREFIX} 全部未命中，保留原分类并补入类型表`, {
        ...logBase,
        fallbackIndustryType,
        reason: "名称/备注、AI、原始分类映射均未命中",
      });
      continue;
    }

    namesToEnsure.add(typeResolved.industryType);
    if (
      typeResolved.industryType === oldIndustryType ||
      typeResolved.industryType.trim() === ""
    ) {
      console.log(`${LOG_PREFIX} 跳过：原始分类映射结果无变化`, {
        ...logBase,
        mappedIndustryType: typeResolved.industryType,
        matchedBy: typeResolved.matchedBy,
        matchedSource: typeResolved.matchedSource ?? null,
        reason:
          typeResolved.industryType.trim() === ""
            ? "映射目标为空"
            : "映射结果与原分类相同",
      });
      continue;
    }

    console.log(`${LOG_PREFIX} 原始分类映射命中更新`, {
      ...logBase,
      newIndustryType: typeResolved.industryType,
      matchedBy: typeResolved.matchedBy,
      matchedSource: typeResolved.matchedSource ?? null,
    });
    updates.push({
      id: flow.id,
      industryType: typeResolved.industryType,
    });
    details.push({
      id: flow.id,
      name: flow.name,
      oldIndustryType,
      newIndustryType: typeResolved.industryType,
      matchedBy: typeResolved.matchedBy,
      matchedSource: typeResolved.matchedSource ?? null,
    });
  }

  // 未能命中映射的原始分类，以及规则指向但类型表缺失的目标，统一补入类型表
  if (namesToEnsure.size > 0) {
    await ensureUserTypesByName(userId, Array.from(namesToEnsure));
  }

  // 分批写入，避免单条事务过大
  const batchSize = 200;
  for (let i = 0; i < updates.length; i += batchSize) {
    const batch = updates.slice(i, i + batchSize);
    await prisma.$transaction(
      async (tx) => {
        for (const row of batch) {
          await tx.flow.updateMany({
            where: { id: row.id, userId },
            data: { industryType: row.industryType },
          });
        }
      },
      { timeout: 60_000 },
    );
  }

  console.log(`${LOG_PREFIX} 完成`, {
    userId,
    scanned: flows.length,
    updated: updates.length,
    ensuredTypeCount: namesToEnsure.size,
  });

  return success({
    scanned: flows.length,
    updated: updates.length,
    details: details.slice(0, 100),
  });
});
