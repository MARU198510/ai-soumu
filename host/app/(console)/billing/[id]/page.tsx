import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { todayStr, ymd, yen } from "@/lib/format";
import { getSetting } from "@/lib/setting";
import { moveBill, updateBill } from "@/app/actions/bills";
import { PrintButton } from "@/components/PrintButton";
import { BillBadge, Msg, one, Top, type SP } from "@/components/ui";

export const metadata = { title: "請求書" };

export default async function BillPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  await requireAdmin();
  const { id } = await params, sp = await searchParams;
  const [b, st] = await Promise.all([db.bill.findUnique({ where: { id }, include: { tenant: true, lines: { orderBy: { sort: "asc" } } } }), getSetting()]);
  if (!b) notFound();
  const blanks = Math.max(1, 4 - b.lines.length);
  return (
    <>
      <div className="noprint">
        <Top title={`請求書 ${b.number}`} lead={b.title}>
          <BillBadge s={b.status} due={b.dueDate} />
          {b.status === "DRAFT" && <form action={moveBill.bind(null, id, "ISSUED")}><button className="btn pri">発行する</button></form>}
          {(b.status === "ISSUED" || b.status === "PAID") && <PrintButton />}
          {b.status === "PAID" && <form action={moveBill.bind(null, id, "UNPAID")}><button className="btn">入金を取り消す</button></form>}
          {(b.status === "DRAFT" || b.status === "ISSUED") && <form action={moveBill.bind(null, id, "VOID")}><button className="btn danger">無効にする</button></form>}
        </Top>
        <Msg ok={one(sp.ok)} error={one(sp.error)} />
        {b.status !== "DRAFT" && b.status !== "VOID" && !st.invoiceRegNo && <div className="alert warn">インボイスの登録番号が未設定です。<Link href="/settings">設定</Link>で入力すると請求書に印字されます。</div>}
        {b.status === "ISSUED" && <form action={moveBill.bind(null, id, "PAID")} className="card inline" style={{ marginBottom: 16, maxWidth: 520 }}><label className="f">入金日<input type="date" name="paidAt" defaultValue={todayStr()} required /></label><button className="btn pri">入金済みにする</button></form>}
        {b.status === "DRAFT" && <form action={updateBill.bind(null, id)} className="card form" style={{ marginBottom: 16, maxWidth: 820 }}>
          <h2 style={{ margin: 0 }}>明細を直す（税抜）</h2>
          <div className="tbl"><table><thead><tr><th>内容</th><th style={{ width: 100 }}>数量</th><th style={{ width: 160 }}>単価</th></tr></thead><tbody>
            {[...b.lines, ...Array.from({ length: blanks }, () => null)].map((l, i) => <tr key={i}><td><input name="name" defaultValue={l?.name ?? ""} aria-label="内容" placeholder={l ? "" : "導入支援・値引きなど"} /></td><td><input name="qty" type="number" min={1} defaultValue={l?.qty ?? 1} aria-label="数量" /></td><td><input name="price" defaultValue={l?.unitPrice ?? 0} aria-label="単価" /></td></tr>)}
          </tbody></table></div>
          <label className="f" style={{ maxWidth: 240 }}>支払期限<input type="date" name="dueDate" defaultValue={ymd(b.dueDate)} required /></label>
          <div><button className="btn">明細を保存</button></div>
        </form>}
      </div>
      <article className="paper">
        <div className="paper-h">
          <div><h1>請求書</h1><p style={{ fontSize: 20, margin: "12px 0 0" }}><b>{b.tenant.name}</b> 御中</p></div>
          <div className="small"><b style={{ fontSize: 16 }}>{st.companyName}</b><br />{st.address && <>{st.address}<br /></>}{st.phone && <>電話 {st.phone}<br /></>}{st.email && <>{st.email}<br /></>}{st.invoiceRegNo && <>登録番号 {st.invoiceRegNo}<br /></>}番号 {b.number}<br />発行日 {b.issueDate ? ymd(b.issueDate) : "（下書き）"}</div>
        </div>
        <p>{b.title}として、下記のとおりご請求申し上げます。</p>
        <p className="big">{yen(b.total)}<span className="small mut">（税込）</span></p>
        <p>お支払期限：<b>{ymd(b.dueDate)}</b></p>
        <table><thead><tr><th>内容</th><th className="r">数量</th><th className="r">単価</th><th className="r">金額</th></tr></thead>
          <tbody>{b.lines.map((l) => <tr key={l.id}><td>{l.name}</td><td className="r">{l.qty}</td><td className="r">{yen(l.unitPrice)}</td><td className="r">{yen(l.qty * l.unitPrice)}</td></tr>)}
            <tr><td colSpan={3} className="r">10%対象 小計（税抜）</td><td className="r">{yen(b.subtotal)}</td></tr>
            <tr><td colSpan={3} className="r">消費税（10%）</td><td className="r">{yen(b.tax)}</td></tr>
            <tr><td colSpan={3} className="r"><b>合計</b></td><td className="r"><b>{yen(b.total)}</b></td></tr></tbody></table>
        {st.bankInfo && <p>お振込先：{st.bankInfo}</p>}
      </article>
    </>
  );
}
