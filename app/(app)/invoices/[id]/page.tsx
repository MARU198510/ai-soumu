import { notFound } from "next/navigation";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { calcTotals, todayStr, ymd, yen } from "@/lib/format";
import { invoiceDisplayStatus } from "@/lib/ops";
import { issue, pay } from "@/app/actions/sales";
import { PrintButton } from "@/components/PrintButton";
import { Msg, one, Status, Top, type SP } from "@/components/ui";

export default async function InvoicePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const s = await requireAdmin();
  const { id } = await params;
  const sp = await searchParams;
  const inv = await db.invoice.findFirst({ where: { id, companyId: s.cid }, include: { customer: true, lines: true, payments: { orderBy: { paidOn: "asc" } }, company: true } });
  if (!inv) notFound();
  const rest = inv.total - inv.paid;
  const t = calcTotals(inv.lines);
  const co = inv.company;
  return (
    <>
      <div className="noprint">
        <Top title={`請求書 ${inv.number}`}>
          <Link className="btn" href="/invoices">一覧に戻る</Link>
          <PrintButton />
        </Top>
        <Msg ok={one(sp.ok)} error={one(sp.error)} />
        <div className="card" style={{ marginBottom: 16, display: "flex", gap: 16, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
          <div>状態：<Status s={invoiceDisplayStatus(inv)} />　残額 <b>{yen(rest)}</b></div>
          {inv.status === "DRAFT" && <form action={issue.bind(null, inv.id)}><button className="btn pri">この内容で発行する</button></form>}
          {(inv.status === "ISSUED" || inv.status === "PARTIAL") && (
            <form action={pay.bind(null, inv.id)} className="inline" style={{ flex: "1 1 420px", maxWidth: 560 }}>
              <label className="f">入金額<input name="amount" type="number" min={1} max={rest} defaultValue={rest} inputMode="numeric" required /></label>
              <label className="f">入金日<input name="date" type="date" defaultValue={todayStr()} /></label>
              <button className="btn pri">入金を登録</button>
            </form>
          )}
        </div>
      </div>
      <article className="card" style={{ maxWidth: 820, padding: "36px clamp(18px,4vw,48px)" }}>
        <h2 style={{ fontSize: 28, textAlign: "center", letterSpacing: ".3em", margin: "0 0 24px" }}>請求書</h2>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 24, flexWrap: "wrap" }}>
          <div>
            <p style={{ fontSize: 20, margin: "0 0 4px", borderBottom: "1px solid var(--ink)" }}><b>{inv.customer.name}</b> 御中</p>
            <p className="small mut" style={{ margin: 0 }}>{inv.customer.address}</p>
            <p style={{ marginTop: 20 }}>下記のとおりご請求申し上げます。</p>
            <p style={{ fontSize: 24, margin: 0 }}><b>ご請求金額 {yen(inv.total)}</b></p>
            <p className="small">お支払期限：{ymd(inv.dueDate)}</p>
          </div>
          <div className="small" style={{ textAlign: "right" }}>
            <div>請求番号：{inv.number}</div><div>発行日：{ymd(inv.issueDate)}</div>
            <p style={{ marginTop: 12 }}><b style={{ fontSize: 16 }}>{co.name}</b><br />{co.address}<br />{co.phone}{co.invoiceRegNo && <><br />登録番号：{co.invoiceRegNo}</>}</p>
          </div>
        </div>
        <div className="tbl" style={{ marginTop: 20 }}>
          <table>
            <thead><tr><th>品目</th><th className="r">数量</th><th className="r">単価</th><th className="r">税率</th><th className="r">金額</th></tr></thead>
            <tbody>
              {inv.lines.map((l) => <tr key={l.id}><td>{l.description}{l.taxRate === 8 && " ※"}</td><td className="r">{l.qty}</td><td className="r">{yen(l.unitPrice)}</td><td className="r">{l.taxRate}%</td><td className="r">{yen(l.qty * l.unitPrice)}</td></tr>)}
              <tr><td colSpan={4} className="r">小計</td><td className="r">{yen(inv.subtotal)}</td></tr>
              {t.byRate.map((b) => <tr key={b.rate}><td colSpan={4} className="r">消費税（{b.rate}%対象 {yen(b.amount)}）</td><td className="r">{yen(b.tax)}</td></tr>)}
              <tr><td colSpan={4} className="r"><b>合計</b></td><td className="r"><b>{yen(inv.total)}</b></td></tr>
            </tbody>
          </table>
        </div>
        {t.byRate.some((b) => b.rate === 8) && <p className="small" style={{ margin: "8px 0 0" }}>※は軽減税率（8%）の対象です。</p>}
        {co.bankInfo && <p className="small" style={{ marginTop: 16 }}>お振込先：{co.bankInfo}</p>}
        {inv.payments.length > 0 && (
          <div className="noprint" style={{ marginTop: 16 }}>
            <h2>入金の記録</h2>
            <ul className="list">{inv.payments.map((p) => <li key={p.id}><span>{ymd(p.paidOn)}</span><b>{yen(p.amount)}</b></li>)}</ul>
          </div>
        )}
      </article>
    </>
  );
}
