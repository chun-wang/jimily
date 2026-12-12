import { DEFAULT_TYPE_AI_PROMPT } from "~~/server/lib/ai/type-recognize";
import { getUserTypeAISetting } from "~~/server/utils/db";

/**
 * @swagger
 * /api/entry/flow/type/ai-setting:
 *   get:
 *     summary: 获取当前用户的 AI 类别识别设置
 *     tags: ["流水分类"]
 *     security:
 *       - Authorization: []
 *     responses:
 *       200:
 *         description: 获取成功
 *         content:
 *           application/json:
 *             schema:
 *               Result:
 *                 d:
 *                   enabled: boolean 是否启用 AI 类别识别
 *                   prompt: string 当前生效的提示词
 *                   defaultPrompt: string 系统默认提示词
 */
export default defineEventHandler(async (event) => {
  const userId = await getUserId(event);
  const setting = await getUserTypeAISetting(userId);

  return success({
    enabled: Boolean(setting?.enabled),
    prompt: setting?.prompt?.trim() || DEFAULT_TYPE_AI_PROMPT,
    defaultPrompt: DEFAULT_TYPE_AI_PROMPT,
  });
});
