import { getIndustryTypeNames } from "~~/server/utils/db";

/**
 * @swagger
 * /api/entry/flow/type/getIndustryType:
 *   post:
 *     summary: 获取类型下拉列表
 *     description: 从类型主表读取；传入 flowType 时同时返回通用类型。
 *     tags: ["流水分类"]
 *     security:
 *       - Authorization: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             flowType: string 流水类型（可选）
 *     responses:
 *       200:
 *         description: 行业类型列表获取成功
 *         content:
 *           application/json:
 *             schema:
 *               Result:
 *                 d: [] # {industryType: 类型名称}
 */
export default defineEventHandler(async (event) => {
  const userId = await getUserId(event);
  const body = (await readBody(event).catch(() => ({}))) ?? {};
  const names = await getIndustryTypeNames(userId, body.flowType);
  return success(names.map((industryType) => ({ industryType })));
});
