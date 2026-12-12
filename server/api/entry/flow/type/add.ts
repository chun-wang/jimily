import { createUserType, UserTypeError } from "~~/server/utils/db";

/**
 * @swagger
 * /api/entry/flow/type/add:
 *   post:
 *     summary: 新增类型
 *     tags: ["流水分类"]
 *     security:
 *       - Authorization: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             name: string 类型名称
 *             flowType: string 适用范围（收入/支出，留空为通用）
 *     responses:
 *       200:
 *         description: 新增成功
 *         content:
 *           application/json:
 *             schema:
 *               Result:
 *                 d: object { id, name }
 */
export default defineEventHandler(async (event) => {
  const userId = await getUserId(event);
  const body = await readBody(event);
  try {
    const data = await createUserType(userId, body ?? {});
    return success(data);
  } catch (err) {
    if (err instanceof UserTypeError) return error(err.message);
    throw err;
  }
});
