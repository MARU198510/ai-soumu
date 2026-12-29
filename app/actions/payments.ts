"use server";
import QRCode from "qrcode";
import { audit, requireAdmin, requirePos } from "@/lib/auth";
import { back, str, taxChoice } from "@/lib/action";
import { db } from "@/lib/db";
import { OpError } from "@/lib/errors";
import { yen } from "@/lib/format";
import type { CartLine } from "@/lib/inventory-ops";
import { PayError } from "@/lib/pay/client";
import { closePayment, connectGateway, createInvoiceLink, disconnectGateway, postReview, refreshPayment, startPosPayment, syncPayments } from "@/lib/pay/ops";

const P = "/payments";
const isKnown = (e: unknown): e is Error => e instanceof OpError || e instanceof PayError;
function fail(e: unknown, path = P): never {
  if (isKnown(e)) back(path, { error: e.message });
  throw e;
}

export async function payConnect() {
  const s = await requireAdmin();
  let r: Awaited<ReturnType<typeof connectGateway>>;
  try { r = await connectGateway(s.cid); } catch (e) { fail(e); }
  await audit(s, "オンライン決済（Stripe）に接続", r.env);
  back(P, { ok: `Stripe（${r.env}）に接続しました。${r.before ? `接続前からの Stripe の残高 ${yen(r.before)} は記帳していません。必要なら会計で手入力してください。` : ""}` });
}

export async function payDisconnect() {
  const s = await requireAdmin();
  try { await disconnectGateway(s.cid); } catch (e) { fail(e); }
  await audit(s, "オンライン決済の接続を解除");
  back(P, { ok: "接続を解除しました。これまでの記録は残っています。" });
}

export async function paySettings(f: FormData) {
  const s = await requireAdmin();
  await db.payGateway.updateMany({ where: { companyId: s.cid }, data: { konbini: f.get("konbini") === "on", paypay: f.get("paypay") === "on" } });
  await audit(s, "オンライン決済の設定を変更");
  back(P, { ok: "設定を保存しました。これから作る支払いリンクに反映されます。" });
}

export async function paySync() {
  const s = await requireAdmin();
  try { await syncPayments(s.cid); } catch (e) { fail(e); }
  back(P, { ok: "Stripe の最新の状況を取り込みました" });
}

export async function payPostReview(id: string, f: FormData) {
  const s = await requireAdmin();
  try {
    const t = await postReview(s.cid, id, str(f, "code"), taxChoice(f));
    await audit(s, `オンライン決済の入出金を仕訳 ${yen(t.amount)}`, t.note ?? undefined);
  } catch (e) { fail(e); }
  back(P, { ok: "仕訳しました" });
}

/** 画面の戻り先（請求書か、オンライン決済の一覧） */
const backTo = (invoiceId: string | null) => (invoiceId ? `/invoices/${invoiceId}` : P);

export async function invoiceLink(invoiceId: string) {
  const s = await requireAdmin();
  const path = backTo(invoiceId);
  try {
    const r = await createInvoiceLink(s.cid, invoiceId);
    await audit(s, `支払いリンクを作成 ${yen(r.payment.amount)}`, r.number);
  } catch (e) { fail(e, path); }
  back(path, { ok: "支払いリンクを作りました。お客さまにリンクを送るか、請求書を印刷して（QRコード付き）お渡しください。" });
}

export async function invoiceLinkCheck(id: string, invoiceId: string) {
  const s = await requireAdmin();
  const path = backTo(invoiceId);
  let st = "";
  try { st = (await refreshPayment(s.cid, id)).status; } catch (e) { fail(e, path); }
  back(path, { ok: st === "PAID" ? "お支払いを確認し、入金を登録しました" : st === "WAITING" ? "お客さまがコンビニ払いを選びました。店頭での支払いを待っています。" : st === "CLOSED" ? "このリンクは使えなくなっています。必要なら作り直してください。" : "まだ支払われていません" });
}

export async function payClose(id: string, invoiceId: string | null) {
  const s = await requireAdmin();
  const path = backTo(invoiceId);
  let st = "";
  try { st = (await closePayment(s.cid, id)).status; } catch (e) { fail(e, path); }
  await audit(s, "支払いリンクの受付を終了");
  if (st === "WAITING") back(path, { error: "お客さまがコンビニ払いの番号を受け取っているため、止められません。期限までに支払われなければ自動で終わります。" });
  back(path, { ok: st === "PAID" ? "止める前に支払いが済んでいました。入金として記録しました。" : "支払いの受付を止めました" });
}

/* ── レジ ── */
export type PosPay = { ok: true; id: string; status: string; amount: number; url?: string; qr?: string; saleId?: string; number?: string } | { ok: false; error: string };

export async function posPayStart(input: { warehouseId: string; cart: CartLine[] }): Promise<PosPay> {
  const s = await requirePos();
  try {
    const p = await startPosPayment(s.cid, { ...input, cashier: s.name });
    return { ok: true, id: p.id, status: p.status, amount: p.amount, url: p.url!, qr: await QRCode.toDataURL(p.url!, { width: 560, margin: 2 }) };
  } catch (e) {
    if (isKnown(e)) return { ok: false, error: e.message };
    throw e;
  }
}

async function posState(cid: string, get: () => ReturnType<typeof refreshPayment>): Promise<PosPay> {
  try {
    const p = await get();
    if (p.kind !== "pos") return { ok: false, error: "支払いが見つかりません" };
    const sale = p.posSaleId ? await db.posSale.findFirst({ where: { id: p.posSaleId, companyId: cid }, select: { number: true } }) : null;
    return { ok: true, id: p.id, status: p.status, amount: p.amount, saleId: p.posSaleId ?? undefined, number: sale?.number };
  } catch (e) {
    if (isKnown(e)) return { ok: false, error: e.message };
    throw e;
  }
}
const ownPos = async (cid: string, id: string) => { if (!(await db.onlinePayment.count({ where: { id, companyId: cid, kind: "pos" } }))) throw new OpError("支払いが見つかりません"); };

export async function posPayCheck(id: string): Promise<PosPay> {
  const s = await requirePos();
  return posState(s.cid, async () => { await ownPos(s.cid, id); return refreshPayment(s.cid, id); });
}
export async function posPayCancel(id: string): Promise<PosPay> {
  const s = await requirePos();
  return posState(s.cid, async () => { await ownPos(s.cid, id); return closePayment(s.cid, id); });
}
