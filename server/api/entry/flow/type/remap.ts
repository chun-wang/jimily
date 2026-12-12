import prisma from "~~/server/lib/prisma";
import { recognizeFlowTypesWithAI } from "~~/server/lib/ai/type-recognize";
import { initTypeRelation } from "~~/server/utils/data";
import { getUserTypeAISetting } from "~~/server/utils/db";
import {
  resolveIndustryTypeByText,
  resolveIndustryTypeExact,
} from "~~/server/utils/type-resolve";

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
 *     summary: 按当前类型映射重算历史流水分类
 *     description: |
 *       对每条流水依次按「名称/备注匹配映射 → AI 识别 → industryType 精确匹配」降级；
 *       名称/备注未命中且开启 AI 类别识别时逐条调用模型，AI 未返回有效类型时再用原始分类匹配；仍未命中才保留原分类。只更新当前用户的数据。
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

  let relations = await prisma.typeRelation.findMany({
    where: { userId },
    orderBy: { id: "asc" },
    select: { source: true, target: true },
  });

  // 与类型映射列表接口保持一致：用户尚未初始化时先写入默认映射
  if (relations.length === 0) {
    await initTypeRelation(userId);
    relations = await prisma.typeRelation.findMany({
      where: { userId },
      orderBy: { id: "asc" },
      select: { source: true, target: true },
    });
  }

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
    relationCount: relations.length,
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

  // 每条流水按「名称/备注映射 > AI > 原始分类映射 > 原分类」依次降级

  for (const flow of flows) {
    const oldIndustryType = String(flow.industryType ?? "").trim();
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

    // 1. 名称/备注映射
    const textResolved = resolveIndustryTypeByText(
      {
        name: flow.name,
        description: flow.description,
      },
      relations,
    );
    if (textResolved.matchedBy !== "none") {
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
        console.log(`${LOG_PREFIX} AI 结果与原分类相同`, {
          ...logBase,
          aiIndustryType,
        });
        continue;
      } else {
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

    // 3. 最后用原始 industryType 精确匹配映射
    const typeResolved = resolveIndustryTypeExact(oldIndustryType, relations);
    if (typeResolved.matchedBy === "none") {
      console.log(`${LOG_PREFIX} 全部未命中，保留原分类`, {
        ...logBase,
        reason: "名称/备注、AI、原始分类映射均未命中",
      });
      continue;
    }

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
  });

  return success({
    scanned: flows.length,
    updated: updates.length,
    details: details.slice(0, 100),
  });
});
