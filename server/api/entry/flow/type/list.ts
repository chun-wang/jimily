import { listUserTypes } from "~~/server/utils/db";

/**
 * @swagger
 * /api/entry/flow/type/list:
 *   post:
 *     summary: 获取全量类型及关联规则
 *     tags: ["流水分类"]
 *     security:
 *       - Authorization: []
 *     responses:
 *       200:
 *         description: 类型列表获取成功
 *         content:
 *           application/json:
 *             schema:
 *               Result:
 *                 d:
 *                   types: [] # 类型主表记录，含 flowCount、csvMappings、textRules
 *                   unclassified: [] # 流水存在但类型表缺失的分类
 */
export default defineEventHandler(async (event) => {
  const userId = await getUserId(event);
  const data = await listUserTypes(userId);
  return success(data);
});
