import crypto from "crypto";
import type { Prisma } from "~~/prisma/generated/client";
import prisma from "~~/server/lib/prisma";
import {
  normalizeFlowTypeLabel,
  recalcFundAccountFromFlows,
  resolveImportFlowAccountId,
} from "~~/server/utils/db";

/** 根据时间+金额+账户+名称生成唯一流水编号（无第三方订单号时用于去重） */
function genFlowNoByContent(
  userId: number,
  flow: {
    day?: string | Date;
    money?: number;
    accountId?: number | null;
    name?: string;
  },
): string {
  const day =
    flow.day instanceof Date
      ? flow.day.toISOString().slice(0, 10)
      : flow.day
        ? new Date(flow.day).toISOString().slice(0, 10)
        : "";
  const money = Number(flow.money);
  const accountKey =
    flow.accountId != null && Number.isFinite(Number(flow.accountId))
      ? String(flow.accountId)
      : "";
  const name = String(flow.name ?? "").trim();
  const hash = crypto
    .createHash("sha256")
    .update(`${userId}|${day}|${money}|${accountKey}|${name}`)
    .digest("hex")
    .slice(0, 45);
  return `imp_${hash}`;
}

function cleanText(value: unknown, fallback = ""): string {
  if (value === null || value === undefined) return fallback;
  const text = String(value).trim();
  if (
    !text ||
    text === "undefined" ||
    text === "null" ||
    text === "NaN"
  ) {
    return fallback;
  }
  return text;
}

/** 兼容 Date、Excel 序列号、YYYY-MM-DD 等格式；无法识别时返回 null */
function parseFlowDay(value: unknown): Date | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }

  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    const date = new Date(Math.round((value - 25569) * 86400 * 1000));
    return Number.isNaN(date.getTime()) ? null : date;
  }

  const text = cleanText(value);
  if (!text) return null;
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** 兼容数字、¥/￥、千分位、元后缀；无法识别时返回 null */
function parseMoney(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  const cleaned = cleanText(value).replace(/[^\d.-]/g, "");
  if (!cleaned) return null;
  const money = Number(cleaned);
  return Number.isFinite(money) ? money : null;
}

/**
 * @swagger
 * /api/entry/flow/imports:
 *   post:
 *     summary: 批量导入流水记录
 *     tags: ["流水"]
 *     security:
 *       - Authorization: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             mode: string 导入模式（add-追加，overwrite-覆盖）
 *             flows: [] #[Flow流水记录数组，可含 flowNo 用于去重；可选 channelHint 用于匹配资金账户]
 *     responses:
 *       200:
 *         description: 导入成功
 *         content:
 *           application/json:
 *             schema:
 *               Result:
 *                 d: object 含 count(number) 导入条数、skipped(number) 去重跳过条数、invalidCount(number) 无效条数、invalidRows(Array) 无效行明细
 *       400:
 *         description: 导入失败
 *         content:
 *           application/json:
 *             schema:
 *               Error: {
 *                 message: 错误信息
 *               }
 */
export default defineEventHandler(async (event) => {
  const body = (await readBody(event).catch(() => ({}))) ?? {};

  const mode = String(body.mode ?? "add");
  const flows: unknown[] = Array.isArray(body.flows) ? body.flows : [];
  const userId = await getUserId(event);

  if (flows.length === 0) {
    return success({
      count: 0,
      skipped: 0,
      invalidCount: 0,
      invalidRows: [],
      total: 0,
    });
  }

  const validRows: Array<{
    flow: Record<string, unknown>;
    day: Date;
    money: number;
    flowType: "收入" | "支出" | "不计收支";
    index: number;
  }> = [];
  const invalidRows: Array<{ row: number; reason: string }> = [];

  flows.forEach((raw, index) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      invalidRows.push({ row: index + 1, reason: "不是有效的流水对象" });
      return;
    }

    const flow = raw as Record<string, unknown>;
    const day = parseFlowDay(flow.day);
    if (!day) {
      invalidRows.push({ row: index + 1, reason: "交易日期无效" });
      return;
    }

    const money = parseMoney(flow.money);
    if (money === null) {
      invalidRows.push({ row: index + 1, reason: "金额无效" });
      return;
    }

    const flowType = normalizeFlowTypeLabel(cleanText(flow.flowType));
    if (!flowType) {
      invalidRows.push({ row: index + 1, reason: "收支类型无效" });
      return;
    }

    validRows.push({
      flow,
      day,
      money:
        flowType === "收入" || flowType === "支出"
          ? Math.abs(money)
          : money,
      flowType,
      index,
    });
  });

  const accountCache = new Map<string, number>();
  const resolved: Array<{
    flow: Record<string, unknown>;
    day: Date;
    money: number;
    flowType: "收入" | "支出" | "不计收支";
    index: number;
    accountId: number;
    name: string;
  }> = [];

  for (const row of validRows) {
    const accountId = await resolveImportFlowAccountId(
      userId,
      row.flow,
      accountCache,
    );
    resolved.push({
      ...row,
      accountId,
      name: cleanText(row.flow.name, "未命名"),
    });
  }

  const withFlowNo = resolved.map(
    ({ flow, day, money, flowType, accountId, name }) => {
      const rawNo = cleanText(flow.flowNo);
      const flowNo =
        rawNo !== ""
          ? rawNo.slice(0, 50)
          : genFlowNoByContent(userId, {
              day,
              money,
              accountId,
              name,
            });
      return { flow, day, money, flowType, accountId, name, flowNo };
    },
  );

  const seen = new Set<string>();
  const deduped = withFlowNo.filter(({ flowNo }) => {
    if (seen.has(flowNo)) return false;
    seen.add(flowNo);
    return true;
  });

  const flowNos = deduped.map(({ flowNo }) => flowNo);

  let existingSet = new Set<string>();
  if (mode === "add" && flowNos.length > 0) {
    const existing = await prisma.flow.findMany({
      where: { userId, flowNo: { in: flowNos } },
      select: { flowNo: true },
    });
    existingSet = new Set(existing.map((row) => row.flowNo));
  }

  const toInsert = deduped.filter(({ flowNo }) => !existingSet.has(flowNo));
  const skipped = resolved.length - toInsert.length;

  if (toInsert.length === 0 && mode === "overwrite") {
    return error("没有可导入的有效流水，已保留原有数据", {
      count: 0,
      skipped,
      invalidCount: invalidRows.length,
      invalidRows: invalidRows.slice(0, 50),
    });
  }

  const datas = toInsert.map(
    ({ flow, day, money, flowType, accountId, name, flowNo }) => ({
      userId,
      flowNo,
      name,
      day,
      description: cleanText(flow.description) || null,
      flowType,
      invoice: cleanText(flow.invoice) || null,
      money,
      accountId,
      industryType:
        cleanText(flow.industryType) || cleanText(flow.type) || "其他",
      attribution: cleanText(flow.attribution) || null,
      origin: cleanText(flow.origin, "导入").slice(0, 200),
    }),
  );

  let created = { count: 0 };
  if (datas.length > 0) {
    const accountIds = Array.from(
      new Set(datas.map((row) => row.accountId).filter(Boolean)),
    );

    created = await prisma.$transaction(
      async (tx) => {
        if (mode === "overwrite") {
          await tx.flow.deleteMany({ where: { userId } });
        }
        const result = await tx.flow.createMany({ data: datas });
        for (const accountId of accountIds) {
          await recalcFundAccountFromFlows(
            accountId,
            tx as unknown as Prisma.TransactionClient,
          );
        }
        return result;
      },
      { timeout: 60_000 },
    );
  }

  return success({
    count: created.count,
    skipped,
    invalidCount: invalidRows.length,
    invalidRows: invalidRows.slice(0, 50),
    total: flows.length,
  });
});
