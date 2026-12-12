import { deleteUserType, UserTypeError } from "~~/server/utils/db";

/**
 * @swagger
 * /api/entry/flow/type/delete:
 *   post:
 *     summary: 删除类型
 *     description: 系统预置类型不允许删除；类型仍被流水使用时需传 reassignToTypeId 迁移。
 *     tags: ["流水分类"]
 *     security:
 *       - Authorization: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             id: number 类型 ID
 *             reassignToTypeId: number 流水迁移目标类型 ID（可选）
 *     responses:
 *       200:
 *         description: 删除成功
 *         content:
 *           application/json:
 *             schema:
 *               Result:
 *                 d: object { id }
 */
export default defineEventHandler(async (event) => {
  const userId = await getUserId(event);
  const body = await readBody(event);
  try {
    await deleteUserType(userId, body ?? {});
    return success({ id: Number(body?.id) });
  } catch (err) {
    if (err instanceof UserTypeError) return error(err.message);
    throw err;
  }
});
