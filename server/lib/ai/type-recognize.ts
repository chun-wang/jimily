import type OpenAI from "openai";
import { getAIClient, getAIProviderConfig } from "./client";
import {
  cleanText,
  parseChunkResult,
} from "./type-recognize-parse";

export {
  TYPE_AI_CATEGORIES,
  normalizeTypeAICategory,
  type TypeAICategory,
} from "./type-recognize-parse";

/** 类别设置页展示的默认提示词；用户可在页面上覆盖 */
export const DEFAULT_TYPE_AI_PROMPT = `根据给定的消费原始文本提取信息
规则：
1. 消费类型仅允许使用下面枚举内的值，不可自定义：购物消费、交通出行、服饰美容、休闲娱乐、充值缴费、餐饮美食、生活日用、母婴亲子、转账、文体教育、还款、医疗保健、旅游酒店
2. 消费商家：提取收款主体 / 商户名称
3. 支付渠道：提取扣款账户、支付工具、优惠金等支付相关信息
4. 只输出标准 JSON，无任何其他说明、注释、换行外多余内容
输出模板：{"消费类型":""," 消费商家 ":"","支付渠道":""}
现在开始处理输入数据：`;

/** 单次请求最多识别的流水条数，避免输出过长被截断 */
const AI_TYPE_BATCH_SIZE = 20;

/** 日志前缀，便于从服务端日志中筛出类别识别请求 */
const AI_TYPE_LOG_PREFIX = "[AI类别识别]";

export interface TypeAIRecognizeInput {
  name?: string | null;
  description?: string | null;
  channelHint?: string | null;
  industryType?: string | null;
  flowType?: string | null;
  money?: number | null;
  day?: string | null;
}

interface ChunkEntry {
  absoluteIndex: number;
  input: TypeAIRecognizeInput;
}

function buildRawText(input: TypeAIRecognizeInput): string {
  return [input.name, input.description, input.channelHint]
    .map(cleanText)
    .filter(Boolean)
    .join(" | ");
}

function buildUserPrompt(chunk: ChunkEntry[]): string {
  const payload = chunk.map(({ absoluteIndex, input }) => ({
    序号: absoluteIndex + 1,
    消费原始文本: buildRawText(input) || cleanText(input.industryType),
    收支: cleanText(input.flowType) || undefined,
    金额: typeof input.money === "number" ? input.money : undefined,
    日期: cleanText(input.day) || undefined,
  }));

  return `请识别下面 ${payload.length} 条消费流水的消费类型。输入数据（JSON 数组）：
${JSON.stringify(payload)}

要求：
1. 严格按系统提示中的识别规则；系统提示里的输出模板是单条示例，本请求统一按下面的批量格式输出；
2. 输出一个标准 JSON 对象，格式为 {"results":[{"序号":1,"消费类型":"","消费商家":"","支付渠道":""}]}；
3. 每条结果的“序号”必须与输入数据中的“序号”一致；
4. 无法判断消费类型时，“消费类型”填空字符串，不要编造；
5. 只输出 JSON，不要输出解释、注释或 Markdown 代码块。`;
}

async function requestChunk(
  client: OpenAI,
  model: string,
  maxTokens: number,
  systemPrompt: string,
  chunk: ChunkEntry[],
  logContext: Record<string, unknown>,
): Promise<Map<number, string>> {
  const userPrompt = buildUserPrompt(chunk);

  console.log(`${AI_TYPE_LOG_PREFIX} 请求内容`, {
    ...logContext,
    model,
    maxTokens,
    temperature: 0.1,
    systemPrompt,
    userPrompt,
  });

  const completion = await client.chat.completions.create({
    model,
    temperature: 0.1,
    max_tokens: maxTokens,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    response_format: { type: "json_object" },
  });

  const content = completion.choices[0]?.message?.content ?? "";
  const parsed = parseChunkResult(content, chunk);
  console.log(`${AI_TYPE_LOG_PREFIX} 返回内容`, {
    ...logContext,
    model,
    content,
    results: Array.from(parsed.entries()).map(([index, industryType]) => ({
      index,
      industryType,
    })),
    finishReason: completion.choices[0]?.finish_reason ?? null,
    usage: completion.usage ?? null,
  });

  return parsed;
}

/**
 * 调用已启用的 AI 服务批量识别消费类型。
 * - 返回值 key 为 inputs 中的下标，value 为标准枚举内的类型；
 * - 未配置 AI、请求失败或返回非法类型时不会抛错，只是对应条目没有结果；
 * - 每次请求打印 `[AI类别识别] 请求内容` 与 `返回内容`，可通过 logContext 带上流水/批次信息；
 * - 调用方负责决定哪些流水需要识别，以及如何落库。
 */
export async function recognizeFlowTypesWithAI(
  inputs: TypeAIRecognizeInput[],
  prompt?: string | null,
  logContext: Record<string, unknown> = {},
): Promise<Map<number, string>> {
  const results = new Map<number, string>();
  if (inputs.length === 0) return results;

  const client = await getAIClient();
  const config = await getAIProviderConfig();
  if (!client || !config) {
    console.warn("AI 类别识别已跳过：未配置可用的 AI 服务商", logContext);
    return results;
  }

  const systemPrompt = cleanText(prompt) || DEFAULT_TYPE_AI_PROMPT;
  const entries: ChunkEntry[] = inputs
    .map((input, absoluteIndex) => ({ absoluteIndex, input }))
    .filter(
      ({ input }) =>
        buildRawText(input) !== "" || cleanText(input.industryType) !== "",
    );

  const maxTokens = Math.max(config.maxTokens ?? 2000, 1200);

  for (let offset = 0; offset < entries.length; offset += AI_TYPE_BATCH_SIZE) {
    const chunk = entries.slice(offset, offset + AI_TYPE_BATCH_SIZE);
    try {
      const chunkResult = await requestChunk(
        client,
        config.model,
        maxTokens,
        systemPrompt,
        chunk,
        { ...logContext, batchOffset: offset + 1, batchSize: chunk.length },
      );
      for (const [key, value] of chunkResult) {
        results.set(key, value);
      }
    } catch (err) {
      console.error(
        `AI 类别识别失败（第 ${offset + 1}-${offset + chunk.length} 条）：`,
        { ...logContext, batchOffset: offset + 1, batchSize: chunk.length },
        err,
      );
    }
  }

  return results;
}
