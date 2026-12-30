"use server";
import { db } from "@/lib/db";
import { audit, requireAdmin } from "@/lib/auth";
import { attempt, back, int, str } from "@/lib/action";
import { OpError } from "@/lib/errors";
import { parseYmd } from "@/lib/format";
import { generateBills, saveBillLines } from "@/lib/ops";

export async function makeBills(f: FormData) {
  const s = await requireAdmin();
  const ym = str(f, "ym");
  let r: Awaited<ReturnType<typeof generateBills>>;
  try { r = await generateBills(ym); } catch (e) { if (e instanceof OpError) back("/billing", { error: e.message }); throw e; }
  if (r.made) await audit(s, `請求書の下書きを${r.made}件作成`, ym);
  const ok = r.made ? `${ym} 分の下書きを${r.made}件作りました` : r.exists ? `${ym} 分はすべて作成済みです` : r.unset.length ? undefined : `${ym} 分に請求する契約はありません`;
  back(`/billing?ym=${ym}`, { ok, error: r.unset.length ? `料金が未設定のため作れませんでした：${r.unset.join("、")}` : undefined });
}

export async function updateBill(id: string, f: FormData) {
  const s = await requireAdmin();
  return attempt(`/billing/${id}`, "保存しました", async () => {
    const names = f.getAll("name").map(String), qty = f.getAll("qty").map(Number), price = f.getAll("price").map((v) => Number(String(v).replace(/[,，¥円\s]/g, "")));
    const lines = names.flatMap((n, i) => (n.trim() ? [{ name: n.trim(), qty: qty[i], unitPrice: price[i] }] : []));
    // 値引きの行を入れられるよう、単価はマイナスも認める
    if (lines.some((l) => !Number.isInteger(l.qty) || l.qty < 1 || l.qty > 10000 || !Number.isInteger(l.unitPrice) || Math.abs(l.unitPrice) > 100_000_000)) throw new OpError("数量と単価を確認してください");
    if (lines.reduce((a, l) => a + l.qty * l.unitPrice, 0) < 0) throw new OpError("合計がマイナスになっています");
    const due = parseYmd(str(f, "dueDate"));
    if (Number.isNaN(due.getTime())) throw new OpError("支払期限を入力してください");
    await saveBillLines(id, lines, due);
    await audit(s, "請求書の下書きを変更");
  });
}

/** 状態を進める。今の状態を条件に更新するので、2度押ししても重ならない */
export async function moveBill(id: string, to: "ISSUED" | "PAID" | "UNPAID" | "VOID", f: FormData) {
  const s = await requireAdmin();
  const label = { ISSUED: "発行しました", PAID: "入金を記録しました", UNPAID: "入金の記録を取り消しました", VOID: "無効にしました" }[to];
  return attempt(`/billing/${id}`, label, async () => {
    const b = await db.bill.findUniqueOrThrow({ where: { id } });
    let r: { count: number };
    if (to === "ISSUED") r = await db.bill.updateMany({ where: { id, status: "DRAFT" }, data: { status: "ISSUED", issueDate: new Date() } });
    else if (to === "PAID") {
      const d = parseYmd(str(f, "paidAt"));
      if (Number.isNaN(d.getTime())) throw new OpError("入金日を入力してください");
      r = await db.bill.updateMany({ where: { id, status: "ISSUED" }, data: { status: "PAID", paidAt: d } });
    } else if (to === "UNPAID") r = await db.bill.updateMany({ where: { id, status: "PAID" }, data: { status: "ISSUED", paidAt: null } });
    else r = await db.bill.updateMany({ where: { id, status: { in: ["DRAFT", "ISSUED"] } }, data: { status: "VOID", period: null } });
    if (!r.count) throw new OpError("ほかの操作で状態が変わっています。画面を開き直してください");
    await audit(s, `請求書を${{ ISSUED: "発行", PAID: "入金済みに変更", UNPAID: "未入金に戻す", VOID: "無効化" }[to]}`, b.number);
  });
}

export async function issueAll(f: FormData) {
  const s = await requireAdmin();
  const ym = str(f, "ym");
  const { count } = await db.bill.updateMany({ where: { period: ym, status: "DRAFT" }, data: { status: "ISSUED", issueDate: new Date() } });
  if (count) await audit(s, `請求書を${count}件まとめて発行`, ym);
  back(`/billing?ym=${ym}`, { ok: `${count}件を発行しました。請求書を開いて印刷・PDF保存し、お客さまに送ってください` });
}
