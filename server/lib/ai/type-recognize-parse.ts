/**
 * AI 类别识别的纯解析逻辑。
 * 不依赖数据库/OpenAI 客户端，便于单独验证模型返回格式的兼容性。
 */

/** AI 类别识别只允许使用这些标准消费类型，模型返回其它值会被丢弃 */
export const TYPE_AI_CATEGORIES = [
  "购物消费",
  "交通出行",
  "服饰美容",
  "休闲娱乐",
  "充值缴费",
  "餐饮美食",
  "生活日用",
  "母婴亲子",
  "转账",
  "文体教育",
  "还款",
  "医疗保健",
  "旅游酒店",
] as const;

export type TypeAICategory = (typeof TYPE_AI_CATEGORIES)[number];

const CATEGORY_KEY_NAMES = [
  "消费类型",
  "类型",
  "category",
  "industryType",
  "industry_type",
];

const INDEX_KEY_NAMES = ["序号", "index", "id", "row", "rowIndex"];

export function cleanText(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value).trim();
}

/** 去掉对象 key 里的空白，兼容模型输出的 " 消费类型 " */
function normalizeKey(key: string): string {
  return key.replace(/\s+/g, "").toLocaleLowerCase();
}

function pickField(
  record: Record<string, unknown>,
  names: readonly string[],
): unknown {
  const wanted = new Set(names.map(normalizeKey));
  for (const [key, value] of Object.entries(record)) {
    if (wanted.has(normalizeKey(key))) return value;
  }
  return undefined;
}

/** 把模型返回值收敛到标准枚举；不在枚举内一律视为未识别 */
export function normalizeTypeAICategory(value: unknown): string {
  const text = cleanText(value).replace(/^["'“”‘’]+|["'“”‘’]+$/g, "");
  return (TYPE_AI_CATEGORIES as readonly string[]).includes(text) ? text : "";
}

/** 解析模型返回的 JSON；兼容代码块、纯数组和单条结果 */
export function parseAIJson(content: string): unknown {
  const text = content.trim();
  if (!text) return null;

  try {
    return JSON.parse(text);
  } catch {
    // 继续尝试从代码块或正文中提取 JSON
  }

  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) {
    try {
      return JSON.parse(fenced[1].trim());
    } catch {
      // 继续尝试其它提取方式
    }
  }

  const objectMatch = text.match(/\{[\s\S]*\}/);
  if (objectMatch) {
    try {
      return JSON.parse(objectMatch[0]);
    } catch {
      // 继续尝试数组
    }
  }

  const arrayMatch = text.match(/\[[\s\S]*\]/);
  if (arrayMatch) {
    try {
      return JSON.parse(arrayMatch[0]);
    } catch {
      return null;
    }
  }

  return null;
}

/** 从模型返回值中取出结果数组；兼容 results/data 包装和单条对象 */
export function extractResultList(parsed: unknown): unknown[] {
  if (Array.isArray(parsed)) return parsed;
  if (!parsed || typeof parsed !== "object") return [];

  const record = parsed as Record<string, unknown>;
  for (const key of ["results", "result", "data", "list", "items", "rows"]) {
    if (Array.isArray(record[key])) return record[key] as unknown[];
  }

  // 模型只返回了单条结果
  if (pickField(record, CATEGORY_KEY_NAMES) !== undefined) return [record];

  // 以序号为 key 的对象，如 {"1": {...}, "2": {...}}
  const values = Object.values(record);
  if (
    values.length > 0 &&
    values.every((value) => value && typeof value === "object")
  ) {
    return values;
  }

  return [];
}

/** 把模型返回的 JSON 映射为「输入下标 → 标准类型」；下标以 0 开始 */
export function parseChunkResult(
  content: string,
  chunk: ReadonlyArray<{ absoluteIndex: number }>,
): Map<number, string> {
  const result = new Map<number, string>();
  const parsed = parseAIJson(content);
  const list = extractResultList(parsed);

  list.forEach((entry, listIndex) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return;
    const record = entry as Record<string, unknown>;

    const rawIndex = Number(pickField(record, INDEX_KEY_NAMES));
    const fallbackIndex = chunk[listIndex]?.absoluteIndex;
    const indexed = Number.isInteger(rawIndex) && rawIndex > 0
      ? rawIndex - 1
      : undefined;
    // 模型可能按“全局序号”返回，也可能在每批内从 1 重新编号；
    // 先匹配本批的绝对下标，再按批内相对下标换算，最后才按结果顺序回退。
    const absoluteIndex =
      indexed !== undefined &&
      chunk.some((entry) => entry.absoluteIndex === indexed)
        ? indexed
        : Number.isInteger(rawIndex) &&
            rawIndex > 0 &&
            rawIndex <= chunk.length
          ? chunk[rawIndex - 1]?.absoluteIndex
          : fallbackIndex;

    const category = normalizeTypeAICategory(
      pickField(record, CATEGORY_KEY_NAMES),
    );
    if (absoluteIndex === undefined || !category) return;

    result.set(absoluteIndex, category);
  });

  return result;
}
