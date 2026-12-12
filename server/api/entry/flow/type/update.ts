import { updateUserType, UserTypeError } from "~~/server/utils/db";

/**
 * @swagger
 * /api/entry/flow/type/update:
 *   post:
 *     summary: 修改类型名称或适用范围
 *     description: 改名时同步更新当前用户所有引用旧名称的流水；系统预置类型不允许改名。
 *     tags: ["流水分类"]
 *     security:
 *       - Authorization: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             id: number 类型 ID
 *             name: string 新名称（可选）
 *             flowType: string 适用范围（收入/支出/空，可选）
 *     responses:
 *       200:
 *         description: 修改成功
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
    const data = await updateUserType(userId, body ?? {});
    return success(data);
  } catch (err) {
    if (err instanceof UserTypeError) return error(err.message);
    throw err;
  }
});
