import prisma from "~~/server/lib/prisma";

/**
 * 创建用户 AI 类别识别设置表。
 *
 * 该表不通过 Prisma migration 维护，避免改动既有表结构；应用启动初始化时
 * 用 `CREATE TABLE IF NOT EXISTS` 补齐，已有数据不会受影响。
 */
export async function ensureUserTypeAISettingTable(): Promise<void> {
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "user_type_ai_settings" (
      "id" SERIAL NOT NULL,
      "userId" INTEGER NOT NULL,
      "enabled" BOOLEAN NOT NULL DEFAULT false,
      "prompt" TEXT,
      "createAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updateAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "user_type_ai_settings_pkey" PRIMARY KEY ("id"),
      CONSTRAINT "user_type_ai_settings_userId_key" UNIQUE ("userId"),
      CONSTRAINT "user_type_ai_settings_userId_fkey"
        FOREIGN KEY ("userId") REFERENCES "users"("id")
        ON DELETE CASCADE ON UPDATE CASCADE
    )
  `);
}

let userTypeAISettingTablePromise: Promise<void> | null = null;

/** 同一进程只执行一次建表，失败后允许下次请求重试 */
export function ensureUserTypeAISettingTableOnce(): Promise<void> {
  if (!userTypeAISettingTablePromise) {
    userTypeAISettingTablePromise =
      ensureUserTypeAISettingTable().catch((err) => {
        userTypeAISettingTablePromise = null;
        throw err;
      });
  }
  return userTypeAISettingTablePromise;
}
