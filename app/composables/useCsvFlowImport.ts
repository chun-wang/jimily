import type { Flow } from "~/utils/table";
import { Alert } from "~/utils/alert";
import { getTypeRelation } from "~/utils/apis";
import { typeRelationStore } from "~/utils/store";
import * as XLSX from "xlsx";
import {
  alipayConvert,
  ALIPAY_TITLE_ROW_FALLBACK,
  findMissingHeaders,
  JDFINANCE_TITLE_ROW_FALLBACK,
  jdFinanceConvert,
  resolveTitleRowIndex,
  WXPAY_TITLE_ROW_FALLBACK,
  wxpayConvert,
  templateConvert,
} from "@/utils/flowConvert";

class CsvImportError extends Error {}

const VALID_FLOW_TYPES = new Set(["收入", "支出", "不计收支"]);

const pad2 = (value: number) => String(value).padStart(2, "0");

/**
 * 读取 CSV 文本：优先按 UTF-8（严格模式）解码，失败再退回 GB18030。
 * 支付宝旧版是 GBK/GB2312，新版与微信/京东常见 UTF-8；固定按 GB2312 解码会把 UTF-8 表头解坏。
 */
function decodeCsvText(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xef &&
    bytes[1] === 0xbb &&
    bytes[2] === 0xbf
  ) {
    return new TextDecoder("utf-8").decode(bytes.subarray(3));
  }

  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("gb18030").decode(bytes);
  }
}

/** 把 Excel 序列号 / 各类日期字符串统一转成 YYYY-MM-DD；无法识别时返回空串 */
function normalizeCsvDay(value: unknown): string {
  if (value === null || value === undefined || value === "") return "";

  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    // Excel 日期序列号从 1899-12-30 起算；25569 对应 1970-01-01
    const date = new Date(Math.round((value - 25569) * 86400 * 1000));
    return Number.isNaN(date.getTime())
      ? ""
      : `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(
          date.getUTCDate(),
        )}`;
  }

  const text = String(value).trim();
  if (!text) return "";

  const matched = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (matched) {
    return `${matched[1]}-${pad2(Number(matched[2]))}-${pad2(
      Number(matched[3]),
    )}`;
  }

  const date = new Date(text);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(
    date.getDate(),
  )}`;
}

function getFlowInvalidReason(flow: Flow): string {
  if (!flow.day) return "缺少交易日期";
  if (!Number.isFinite(Number(flow.money))) return "金额无效";
  if (!VALID_FLOW_TYPES.has(String(flow.flowType ?? ""))) {
    return "收支类型无效";
  }
  return "";
}

export function useCsvFlowImport(options?: { onImportSuccess?: () => void }) {
  const csvFileInput = ref<HTMLInputElement | null>(null);
  const csvFlows = ref<Flow[] | any[]>([]);
  const csvHeaders = ref<Record<string, number>>({});
  const csvDatas = ref<Record<number, any>[]>([]);
  const csvInvalidRows = ref<{ row: number; reason: string }[]>([]);
  const fileType = ref("none");
  const titleRowIndex = ref(0);
  const showFlowExcelImportDialog = ref(false);
  let typeRelationsPromise: Promise<void> | null = null;

  /**
   * 类型映射只在打开配置弹窗时才会加载；这里保证直接导入 CSV 时也能按映射转换。
   * 加载失败不阻塞导入，退化为不转换。
   */
  const ensureTypeRelations = async () => {
    if (typeRelationStore.value.length > 0) return;
    if (!typeRelationsPromise) {
      typeRelationsPromise = getTypeRelation()
        .then((relations) => {
          typeRelationStore.value = Array.isArray(relations) ? relations : [];
        })
        .catch((err) => {
          console.error("加载类型映射失败:", err);
        })
        .finally(() => {
          typeRelationsPromise = null;
        });
    }
    await typeRelationsPromise;
  };

  const removeFile = () => {
    csvFlows.value = [];
    csvHeaders.value = {};
    csvDatas.value = [];
    csvInvalidRows.value = [];
    if (csvFileInput.value) {
      csvFileInput.value.value = "";
    }
  };

  const openCsvImport = (type: string, closeDrawer?: () => void) => {
    if (csvFileInput.value) {
      csvFileInput.value.value = "";
    }
    fileType.value = type;
    if (type === "alipay") titleRowIndex.value = ALIPAY_TITLE_ROW_FALLBACK;
    else if (type === "wxpay") titleRowIndex.value = WXPAY_TITLE_ROW_FALLBACK;
    else if (type === "jdFinance")
      titleRowIndex.value = JDFINANCE_TITLE_ROW_FALLBACK;
    else titleRowIndex.value = 0;
    closeDrawer?.();
    nextTick(() => csvFileInput.value?.click());
  };

  const readCsvInfo = async (event: Event) => {
    const target = event.target as HTMLInputElement;
    const file = target?.files?.[0];
    if (!file) {
      csvFlows.value = [];
      return;
    }

    await ensureTypeRelations();

    const currentType = fileType.value;
    const reader = new FileReader();

    reader.onload = (e) => {
      try {
        const buffer = e.target?.result as ArrayBuffer | undefined;
        if (!buffer) {
          throw new CsvImportError("文件读取失败，请重试");
        }

        const isCsv = /\.csv$/i.test(file.name);
        let workbook: XLSX.WorkBook;
        if (currentType === "alipay" || isCsv) {
          workbook = XLSX.read(decodeCsvText(buffer), {
            type: "string",
            codepage: 936,
          });
        } else {
          workbook = XLSX.read(buffer, { raw: true });
        }

        removeFile();

        const sheets = workbook.SheetNames.map((sheetName) => {
          const sheet = workbook.Sheets[sheetName];
          const sheetData = XLSX.utils.sheet_to_json<any[]>(
            sheet as XLSX.WorkSheet,
            { header: 1, defval: "", dateNF: "yyyy-mm-dd" },
          );
          return { sheetName, sheetData };
        });

        const sheetData: any[] = sheets[0]?.sheetData || [];
        if (sheetData.length === 0) {
          throw new CsvImportError("文件中没有可读取的数据行");
        }

        if (currentType === "alipay") {
          titleRowIndex.value = resolveTitleRowIndex(
            sheetData,
            "交易时间",
            ALIPAY_TITLE_ROW_FALLBACK,
          );
        } else if (currentType === "wxpay") {
          titleRowIndex.value = resolveTitleRowIndex(
            sheetData,
            "交易时间",
            WXPAY_TITLE_ROW_FALLBACK,
          );
        } else if (currentType === "jdFinance") {
          titleRowIndex.value = resolveTitleRowIndex(
            sheetData,
            "交易时间",
            JDFINANCE_TITLE_ROW_FALLBACK,
          );
        } else {
          titleRowIndex.value = 0;
        }

        const firstSheetName = workbook.SheetNames[0];
        const rawSheet =
          firstSheetName != null
            ? (workbook.Sheets[firstSheetName] as XLSX.WorkSheet | undefined)
            : undefined;

        const colToLetter = (col: number): string => {
          let s = "";
          for (let c = col + 1; c > 0; c = Math.floor((c - 1) / 26)) {
            s = String.fromCharCode(65 + ((c - 1) % 26)) + s;
          }
          return s;
        };

        const normalizeOrderNo = (v: unknown): string => {
          if (v === null || v === undefined || v === "") return "";
          if (typeof v === "number") {
            if (
              !Number.isFinite(v) ||
              !Number.isInteger(v) ||
              !Number.isSafeInteger(v)
            ) {
              return "";
            }
            return String(v).trim();
          }
          return String(v).trim();
        };

        const headerData = sheetData[titleRowIndex.value] ?? [];
        for (let i = 0; i < headerData.length; i++) {
          const header =
            headerData[i] === null || headerData[i] === undefined
              ? ""
              : String(headerData[i])
                  .replace(/^\uFEFF/, "")
                  .trim();
          if (header) csvHeaders.value[header] = i;
        }

        const missingHeaders = findMissingHeaders(
          csvHeaders.value,
          currentType,
        );
        if (missingHeaders.length > 0) {
          throw new CsvImportError(
            `未识别到必要表头：${missingHeaders.join(
              "、",
            )}。请确认文件格式与表头行，或改用「自定义导入」手动映射列。`,
          );
        }

        // 删除表头及以上行数据，只保留流水数据
        sheetData.splice(0, titleRowIndex.value + 1);

        const timeIndex = csvHeaders.value["交易时间"];
        const orderNoKey =
          currentType === "wxpay"
            ? "交易单号"
            : currentType === "alipay" || currentType === "jdFinance"
              ? "交易订单号"
              : null;
        const orderNoCol =
          orderNoKey != null ? csvHeaders.value[orderNoKey] : undefined;

        sheetData.forEach((row, rowIndex) => {
          if (orderNoCol !== undefined) {
            let orderNoVal = "";
            if (rawSheet) {
              const excelRow = titleRowIndex.value + 2 + rowIndex;
              const cellRef = colToLetter(orderNoCol) + excelRow;
              const cell = rawSheet[cellRef] as
                | { t?: string; v?: unknown; w?: unknown }
                | undefined;
              // 优先读单元格格式化文本 w，可保留 CSV 原始订单号（包含超长数字）
              orderNoVal = normalizeOrderNo(cell?.w);
              if (orderNoVal === "") orderNoVal = normalizeOrderNo(cell?.v);
            }
            if (orderNoVal === "") orderNoVal = normalizeOrderNo(row[orderNoCol]);
            row[orderNoCol] = orderNoVal;
          }

          if (timeIndex !== undefined) {
            row[timeIndex] = normalizeCsvDay(row[timeIndex]);
          }

          csvDatas.value.push(row);

          let flow: Flow;
          if (currentType === "alipay") {
            flow = alipayConvert(row, csvHeaders.value, currentType);
          } else if (currentType === "wxpay") {
            flow = wxpayConvert(row, csvHeaders.value, currentType);
          } else if (currentType === "jdFinance") {
            flow = jdFinanceConvert(row, csvHeaders.value, currentType);
          } else {
            flow = templateConvert(row, csvHeaders.value);
          }

          const reason = getFlowInvalidReason(flow);
          if (reason) {
            csvInvalidRows.value.push({
              row: titleRowIndex.value + rowIndex + 2,
              reason,
            });
            return;
          }
          csvFlows.value.push(flow);
        });

        if (csvFlows.value.length === 0) {
          throw new CsvImportError(
            `没有解析到有效流水${
              csvInvalidRows.value.length > 0
                ? `（${csvInvalidRows.value.length} 条缺少日期/金额/收支类型）`
                : ""
            }，请检查文件后重试。`,
          );
        }

        if (csvInvalidRows.value.length > 0) {
          Alert.warning(
            `解析完成：有效 ${csvFlows.value.length} 条，忽略 ${csvInvalidRows.value.length} 条（缺少日期/金额/收支类型），请预览确认`,
          );
        } else {
          Alert.warning("数据解析完成，请预览并点击【确定导入】保存数据");
        }
        showFlowExcelImportDialog.value = true;
      } catch (err) {
        console.error(err);
        removeFile();
        if (err instanceof CsvImportError) {
          Alert.error(err.message);
        } else {
          Alert.error("数据解析出错，请确认文件是否正确");
        }
      }
    };

    reader.readAsArrayBuffer(file);
  };

  const importSuccess = () => {
    showFlowExcelImportDialog.value = false;
    removeFile();
    options?.onImportSuccess?.();
  };

  const closeCsvTableDialog = () => {
    showFlowExcelImportDialog.value = false;
    removeFile();
  };

  return {
    csvFileInput,
    csvFlows,
    csvHeaders,
    csvDatas,
    csvInvalidRows,
    fileType,
    titleRowIndex,
    showFlowExcelImportDialog,
    openCsvImport,
    readCsvInfo,
    removeFile,
    importSuccess,
    closeCsvTableDialog,
  };
}
