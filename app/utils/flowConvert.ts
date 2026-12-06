import { typeRelationStore } from "./store";
import type { Flow } from "~/utils/table";

/** 支付宝 CSV 表头行 fallback（肉眼可见第 24 行，0-based 索引 23） */
export const ALIPAY_TITLE_ROW_FALLBACK = 23;
/** 微信 CSV 表头行 fallback（肉眼可见第 17 行，0-based 索引 16） */
export const WXPAY_TITLE_ROW_FALLBACK = 16;
/** 京东金融 CSV 表头行 fallback（肉眼可见第 22 行，0-based 索引 21） */
export const JDFINANCE_TITLE_ROW_FALLBACK = 21;

const TITLE_ROW_MARKER = "交易时间";

type IndexMap = Record<string, number>;

/** 各导入格式必须存在的列；同一组为可接受的列名别名 */
const REQUIRED_HEADERS: Record<string, string[][]> = {
  alipay: [
    ["交易时间"],
    ["收/支"],
    ["交易分类", "交易类型"],
    ["交易对方", "商品", "交易说明"],
    ["金额", "金额(元)", "金额（元）"],
  ],
  wxpay: [
    ["交易时间"],
    ["收/支"],
    ["交易类型", "交易分类"],
    ["商品", "交易对方", "交易说明"],
    ["金额(元)", "金额", "金额（元）"],
  ],
  jdFinance: [
    ["交易时间"],
    ["收/支"],
    ["交易分类", "交易类型"],
    ["交易说明", "交易对方", "商品"],
    ["金额", "金额(元)", "金额（元）"],
  ],
  template: [
    ["交易时间"],
    ["收/支"],
    ["交易分类", "交易类型"],
    ["交易对方", "商品", "交易说明"],
    ["金额", "金额(元)", "金额（元）"],
  ],
};

export function getRequiredHeaders(fileType: string): string[] {
  const groups = REQUIRED_HEADERS[fileType] ?? REQUIRED_HEADERS.template ?? [];
  return groups.map((group) => group[0] ?? "");
}

/** 返回缺失的必需表头（按组判断别名）；空数组表示表头可用 */
export function findMissingHeaders(
  headers: Record<string, number>,
  fileType: string,
): string[] {
  const groups = REQUIRED_HEADERS[fileType] ?? REQUIRED_HEADERS.template ?? [];
  return groups
    .filter((group) => !group.some((key) => headers[key] !== undefined))
    .map((group) => group[0] ?? "");
}

function normalizeHeaderCell(value: unknown): string {
  return String(value ?? "")
    .replace(/^\uFEFF/, "")
    .replace(/\s+/g, "")
    .trim();
}

/**
 * 在 sheet 中查找第一列为 marker 的行作为表头；找不到则返回 fallbackIndex。
 * 兼容 BOM、前后空格与“交易时间(北京时间)”这类带后缀的表头。
 */
export function resolveTitleRowIndex(
  sheetData: unknown[][],
  marker: string = TITLE_ROW_MARKER,
  fallbackIndex: number,
): number {
  const want = normalizeHeaderCell(marker);
  for (let i = 0; i < sheetData.length; i++) {
    const row = sheetData[i];
    if (!row?.length) continue;
    const first = normalizeHeaderCell(row[0]);
    if (first === want || first.includes(want)) return i;
  }
  return fallbackIndex;
}

function getCell(row: any[], indexMap: IndexMap, key: string): unknown {
  const index = indexMap?.[key];
  if (index === undefined || index === null || index < 0) return "";
  return row?.[index];
}

/** 读取文本单元格；把 undefined/无效占位统一收敛为空串，避免拼出 "undefined" */
function textValue(row: any[], indexMap: IndexMap, key: string): string {
  const value = getCell(row, indexMap, key);
  if (value === undefined || value === null) return "";
  const text = String(value).trim();
  if (
    !text ||
    text === "undefined" ||
    text === "null" ||
    text === "NaN"
  ) {
    return "";
  }
  return text;
}

function firstText(
  row: any[],
  indexMap: IndexMap,
  keys: string[],
): string {
  for (const key of keys) {
    const text = textValue(row, indexMap, key);
    if (text) return text;
  }
  return "";
}

function joinText(...parts: Array<string | null | undefined>): string {
  return parts
    .map((part) => String(part ?? "").trim())
    .filter(Boolean)
    .join("-");
}

/** 读取金额单元格；支持数字、¥/￥、千分位、元后缀与负数 */
function numberValue(
  row: any[],
  indexMap: IndexMap,
  keys: string[],
): number | undefined {
  for (const key of keys) {
    const value = getCell(row, indexMap, key);
    if (value === undefined || value === null || value === "") continue;
    if (typeof value === "number") {
      return Number.isFinite(value) ? value : undefined;
    }
    const cleaned = String(value)
      .replace(/[^\d.-]/g, "")
      .trim();
    if (!cleaned) continue;
    const number = Number(cleaned);
    if (Number.isFinite(number)) return number;
  }
  return undefined;
}

/** 兼容表头别名（不同版本导出文件列名略有差异） */
const MONEY_KEYS = ["金额", "金额(元)", "金额（元）"];
const NAME_KEYS = ["交易对方", "商品", "交易说明"];
const CATEGORY_KEYS = ["交易分类", "交易类型"];

/**
 * 模板导入
 */
export function templateConvert(
  row: any[],
  indexMap: IndexMap,
): Flow {
  return {
    day: textValue(row, indexMap, "交易时间"),
    flowType: textValue(row, indexMap, "收/支"),
    industryType: textValue(row, indexMap, "交易分类"),
    channelHint: firstText(row, indexMap, ["支付/付款方式", "收/付款方式"]),
    money: numberValue(row, indexMap, MONEY_KEYS),
    attribution: textValue(row, indexMap, "流水归属"),
    name: textValue(row, indexMap, "交易对方"),
    description: textValue(row, indexMap, "备注"),
  };
}

function safeOrderNo(v: unknown, maxLen = 50): string {
  if (v === null || v === undefined || v === "") return "";
  if (typeof v === "number") {
    if (!Number.isFinite(v) || !Number.isInteger(v) || !Number.isSafeInteger(v)) {
      return "";
    }
    return String(v).trim().slice(0, maxLen);
  }
  return String(v).trim().slice(0, maxLen);
}

const FLOWNO_CHANNEL_PREFIX: Record<string, string> = {
  alipay: "A_",
  wxpay: "W_",
  jdFinance: "J_",
};
const FLOWNO_MAX_LEN = 50;
const FLOWNO_PREFIX_LEN = 2;

function flowNoWithChannel(flowNoStr: string, channel?: string): string {
  if (!channel || !FLOWNO_CHANNEL_PREFIX[channel]) return flowNoStr;
  const prefix = FLOWNO_CHANNEL_PREFIX[channel];
  const maxRaw = FLOWNO_MAX_LEN - prefix.length;
  return prefix + flowNoStr.slice(0, maxRaw);
}

/**
 * 支付宝
 */
export function alipayConvert(
  row: any[],
  indexMap: IndexMap,
  channel?: string,
): Flow {
  const rawOrderNo = getCell(row, indexMap, "交易订单号");
  const flowNoStr = safeOrderNo(
    rawOrderNo,
    channel ? FLOWNO_MAX_LEN - FLOWNO_PREFIX_LEN : FLOWNO_MAX_LEN,
  );
  return {
    day: textValue(row, indexMap, "交易时间"),
    flowType: textValue(row, indexMap, "收/支"),
    industryType: typeConvert(firstText(row, indexMap, CATEGORY_KEYS)),
    channelHint: "支付宝",
    money: numberValue(row, indexMap, MONEY_KEYS),
    name: firstText(row, indexMap, NAME_KEYS),
    description: joinText(
      textValue(row, indexMap, "商品说明"),
      textValue(row, indexMap, "收/付款方式"),
      textValue(row, indexMap, "备注"),
    ),
    ...(flowNoStr !== ""
      ? { flowNo: flowNoWithChannel(flowNoStr, channel) }
      : {}),
  };
}

export function typeConvert(type: unknown): string {
  const source = type === null || type === undefined ? "" : String(type).trim();
  if (!source || source === "undefined" || source === "null") return "";
  const matched = typeRelationStore.value.find((t) => t.source === source);
  return matched?.target || source;
}

/**
 * 微信支付
 */
export function wxpayConvert(
  row: any[],
  indexMap: IndexMap,
  channel?: string,
): Flow {
  const rawFlowType = textValue(row, indexMap, "收/支");
  const flowType = rawFlowType === "/" ? "不计收支" : rawFlowType;
  const rawOrderNo = getCell(row, indexMap, "交易单号");
  const flowNoStr = safeOrderNo(
    rawOrderNo,
    channel ? FLOWNO_MAX_LEN - FLOWNO_PREFIX_LEN : FLOWNO_MAX_LEN,
  );

  return {
    day: textValue(row, indexMap, "交易时间"),
    flowType,
    industryType: typeConvert(firstText(row, indexMap, CATEGORY_KEYS)),
    channelHint: "微信",
    money: numberValue(row, indexMap, MONEY_KEYS),
    name: firstText(row, indexMap, NAME_KEYS),
    description: joinText(
      textValue(row, indexMap, "交易对方"),
      textValue(row, indexMap, "支付方式"),
      textValue(row, indexMap, "备注"),
    ),
    ...(flowNoStr !== ""
      ? { flowNo: flowNoWithChannel(flowNoStr, channel) }
      : {}),
  };
}

/**
 * 京东金融
 */
export function jdFinanceConvert(
  row: any[],
  indexMap: IndexMap,
  channel?: string,
): Flow {
  const rawOrderNo = getCell(row, indexMap, "交易订单号");
  const flowNoStr = safeOrderNo(
    rawOrderNo,
    channel ? FLOWNO_MAX_LEN - FLOWNO_PREFIX_LEN : FLOWNO_MAX_LEN,
  );

  return {
    day: textValue(row, indexMap, "交易时间"),
    flowType: textValue(row, indexMap, "收/支"),
    industryType: typeConvert(firstText(row, indexMap, CATEGORY_KEYS)),
    channelHint: "京东金融",
    money: numberValue(row, indexMap, MONEY_KEYS),
    name: firstText(row, indexMap, NAME_KEYS),
    description: joinText(
      textValue(row, indexMap, "商户名称"),
      textValue(row, indexMap, "收/付款方式"),
      textValue(row, indexMap, "备注"),
    ),
    ...(flowNoStr !== ""
      ? { flowNo: flowNoWithChannel(flowNoStr, channel) }
      : {}),
  };
}
