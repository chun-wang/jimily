export interface TypeRelationLike {
  source?: string | null;
  target?: string | null;
}

export interface TypeResolveInput {
  industryType?: string | null;
  name?: string | null;
  description?: string | null;
}

export interface TypeResolveResult {
  industryType: string;
  matchedBy: "name" | "description" | "type" | "none";
  matchedSource?: string;
}

interface TypeMatcher {
  source: string;
  sourceLabel: string;
  target: string;
  order: number;
}

interface TypeRelationIndex {
  matchers: TypeMatcher[];
  exact: Map<string, { target: string; sourceLabel: string }>;
}

const typeRelationIndexCache = new WeakMap<object, TypeRelationIndex>();

function normalizeTypeText(value: unknown): string {
  return String(value ?? "")
    .normalize("NFKC")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase();
}

function buildTypeRelationIndex(
  relations: readonly TypeRelationLike[],
): TypeRelationIndex {
  const matchers: TypeMatcher[] = [];
  const exact = new Map<string, { target: string; sourceLabel: string }>();

  relations.forEach((relation, order) => {
    const sourceLabel = String(relation?.source ?? "").trim();
    const target = String(relation?.target ?? "").trim();
    const source = normalizeTypeText(sourceLabel);
    if (!source || !target) return;

    if (!exact.has(source)) {
      exact.set(source, { target, sourceLabel });
    }
    matchers.push({ source, sourceLabel, target, order });
  });

  // 同一字段内优先匹配更长的 source
  matchers.sort(
    (a, b) => b.source.length - a.source.length || a.order - b.order,
  );

  return { matchers, exact };
}

function getTypeRelationIndex(
  relations: readonly TypeRelationLike[],
): TypeRelationIndex {
  const cacheKey = relations as unknown as object;
  let index = typeRelationIndexCache.get(cacheKey);
  if (!index) {
    index = buildTypeRelationIndex(relations);
    typeRelationIndexCache.set(cacheKey, index);
  }
  return index;
}

function findTextMatcher(
  text: string,
  matchers: TypeMatcher[],
): TypeMatcher | null {
  if (!text) return null;
  for (const matcher of matchers) {
    if (text.includes(matcher.source)) return matcher;
  }
  return null;
}

/**
 * 与服务端导入历史重算共用：名称/备注优先，交易分类精确匹配兜底。
 * 注意：该实现与 app/utils/flowConvert.ts 中的 resolveIndustryType 保持一致。
 */
export function resolveIndustryType(
  input: TypeResolveInput,
  relations: readonly TypeRelationLike[],
): TypeResolveResult {
  const textResult = resolveIndustryTypeByText(input, relations);
  if (textResult.matchedBy !== "none") return textResult;
  return resolveIndustryTypeExact(input.industryType, relations);
}

/**
 * 只做名称/备注的字符串匹配，不匹配原始交易分类。
 * 历史重算需要在名称/备注未命中后先调用 AI，再回退到原始分类匹配，因此拆开暴露。
 */
export function resolveIndustryTypeByText(
  input: Pick<TypeResolveInput, "name" | "description">,
  relations: readonly TypeRelationLike[],
): TypeResolveResult {
  const index = getTypeRelationIndex(relations);

  const nameMatch = findTextMatcher(
    normalizeTypeText(input.name),
    index.matchers,
  );
  if (nameMatch) {
    return {
      industryType: nameMatch.target,
      matchedBy: "name",
      matchedSource: nameMatch.sourceLabel,
    };
  }

  const descriptionMatch = findTextMatcher(
    normalizeTypeText(input.description),
    index.matchers,
  );
  if (descriptionMatch) {
    return {
      industryType: descriptionMatch.target,
      matchedBy: "description",
      matchedSource: descriptionMatch.sourceLabel,
    };
  }

  return { industryType: "", matchedBy: "none" };
}

/** 只用原始交易分类做精确映射匹配；未命中时返回清洗后的原分类。 */
export function resolveIndustryTypeExact(
  value: string | null | undefined,
  relations: readonly TypeRelationLike[],
): TypeResolveResult {
  const industryType = normalizeIndustryTypeValue(value);
  const index = getTypeRelationIndex(relations);

  const exact = index.exact.get(normalizeTypeText(industryType));
  if (exact) {
    return {
      industryType: exact.target,
      matchedBy: "type",
      matchedSource: exact.sourceLabel,
    };
  }

  return { industryType, matchedBy: "none" };
}

function normalizeIndustryTypeValue(value: unknown): string {
  const rawIndustryType = String(value ?? "").trim();
  return rawIndustryType === "undefined" ||
    rawIndustryType === "null" ||
    rawIndustryType === "NaN"
    ? ""
    : rawIndustryType;
}
