import { saveUserTypeRules, UserTypeError } from "~~/server/utils/db";

/**
 * @swagger
 * /api/entry/flow/type/rule/save:
 *   post:
 *     summary: 保存类型的 CSV 映射和字符串匹配规则
 *     description: 按类型整体替换规则；同一个映射串只能属于一个类型。
 *     tags: ["流水分类"]
 *     security:
 *       - Authorization: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             Result:
 *               typeId: number 类型 ID
 *               csv: array CSV/第三方原始分类数组
 *               text: array 名称/备注字符串匹配数组
 *     responses:
 *       200:
 *         description: 保存成功
 *         content:
 *           application/json:
 *             schema:
 *               Result:
 *                 d: object { csv, text }
 */
export default defineEventHandler(async (event) => {
  const userId = await getUserId(event);
  const body = await readBody(event);
  try {
    const data = await saveUserTypeRules(userId, body ?? {});
    return success(data);
  } catch (err) {
    if (err instanceof UserTypeError) return error(err.message);
    throw err;
  }
});
