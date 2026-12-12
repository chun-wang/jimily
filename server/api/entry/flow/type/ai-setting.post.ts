import { DEFAULT_TYPE_AI_PROMPT } from "~~/server/lib/ai/type-recognize";
import { updateUserTypeAISetting } from "~~/server/utils/db";

/** 提示词长度上限，避免超长文本被写入数据库后影响每次识别 */
const MAX_PROMPT_LENGTH = 8000;

/**
 * @swagger
 * /api/entry/flow/type/ai-setting:
 *   post:
 *     summary: 更新当前用户的 AI 类别识别设置
 *     tags: ["流水分类"]
 *     security:
 *       - Authorization: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             enabled: boolean 是否启用 AI 类别识别
 *             prompt: string 类别识别提示词；传默认提示词时按恢复默认处理
 *     responses:
 *       200:
 *         description: 保存成功
 *         content:
 *           application/json:
 *             schema:
 *               Result:
 *                 d:
 *                   enabled: boolean 是否启用
 *                   prompt: string 当前生效的提示词
 */
export default defineEventHandler(async (event) => {
  const userId = await getUserId(event);
  const body = (await readBody(event).catch(() => ({}))) ?? {};

  const enabled = body.enabled === true;
  const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";

  if (!prompt) {
    return error("类别识别提示词不能为空");
  }
  if (prompt.length > MAX_PROMPT_LENGTH) {
    return error(`类别识别提示词不能超过 ${MAX_PROMPT_LENGTH} 个字符`);
  }

  // 与默认提示词一致时存空值，后续调整默认提示词可以自动生效
  const saved = await updateUserTypeAISetting(userId, {
    enabled,
    prompt: prompt === DEFAULT_TYPE_AI_PROMPT ? null : prompt,
  });

  return success({
    enabled: saved.enabled,
    prompt: saved.prompt?.trim() || DEFAULT_TYPE_AI_PROMPT,
  });
});
