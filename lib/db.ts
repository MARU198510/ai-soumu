import { PrismaClient } from "@prisma/client";

const g = globalThis as unknown as { prisma?: PrismaClient };
export const db = g.prisma ?? new PrismaClient();
if (process.env.NODE_ENV !== "production") g.prisma = db;

export type Tx = Omit<PrismaClient, "$connect" | "$disconnect" | "$on" | "$transaction" | "$extends">;

type Lockable = "Company" | "Order" | "Invoice" | "PurchaseOrder" | "PosSale" | "BankTxn" | "CardTxn" | "StockLevel" | "OnlinePayment" | "PayTxn";
/**
 * トランザクションの中で1行をロックする（同じボタンの2度押しや、2つの画面からの同時操作で
 * 二重に仕訳・入金・在庫移動が起きないように、状態を読む前に呼ぶ）
 */
export async function lockRow(tx: Tx, table: Lockable, id: string) {
  await tx.$queryRawUnsafe(`SELECT 1 FROM "${table}" WHERE "id" = $1 FOR UPDATE`, id);
}
