import prisma from "~~/server/lib/prisma";
import { initTypeRelation } from "~~/server/utils/data";
import { resolveIndustryType } from "~~/server/utils/type-resolve";

/**
 * @swagger
 * /api/entry/flow/type/remap:
 *   post:
 *     summary: 按当前类型映射重算历史流水分类
 *     description: |
 *       优先用流水名称/备注匹配映射 source，未命中再按 industryType 精确匹配；
 *       都没有命中时保留原分类。只更新当前用户的数据。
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
    },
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

  for (const flow of flows) {
    const oldIndustryType = String(flow.industryType ?? "").trim();
    const resolved = resolveIndustryType(
      {
        industryType: oldIndustryType,
        name: flow.name,
        description: flow.description,
      },
      relations,
    );

    if (
      resolved.industryType === oldIndustryType ||
      resolved.industryType.trim() === ""
    ) {
      continue;
    }

    updates.push({
      id: flow.id,
      industryType: resolved.industryType,
    });
    details.push({
      id: flow.id,
      name: flow.name,
      oldIndustryType,
      newIndustryType: resolved.industryType,
      matchedBy: resolved.matchedBy,
      matchedSource: resolved.matchedSource ?? null,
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

  return success({
    scanned: flows.length,
    updated: updates.length,
    details: details.slice(0, 100),
  });
});
