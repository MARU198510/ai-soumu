import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { hm, ymd, yen } from "@/lib/format";
import { invoiceDisplayStatus } from "@/lib/ops";
import { addNote, updateCustomer } from "@/app/actions/customers";
import { CustomerFields } from "@/components/CustomerFields";
import { Msg, one, Status, Top, type SP } from "@/components/ui";

export default async function CustomerPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const s = await requireAdmin();
  const { id } = await params;
  const sp = await searchParams;
  const c = await db.customer.findFirst({
    where: { id, companyId: s.cid },
    include: { orders: { orderBy: { orderDate: "desc" }, include: { lines: true } }, invoices: { orderBy: { issueDate: "desc" }, include: { payments: true } }, notes: { orderBy: { createdAt: "desc" } } },
  });
  if (!c) notFound();
  const billed = c.invoices.filter((i) => i.status !== "DRAFT" && i.status !== "VOID");
  const sales = billed.reduce((a, i) => a + i.subtotal, 0), due = billed.reduce((a, i) => a + i.total - i.paid, 0);
  const payments = c.invoices.flatMap((i) => i.payments.map((p) => ({ ...p, number: i.number }))).sort((a, b) => +b.paidOn - +a.paidOn);
  return (
    <>
      <Top title={c.name} lead={[c.contact && `担当：${c.contact}`, c.industry, c.phone].filter(Boolean).join("　")}>
        <Link className="btn pri" href={`/orders/new?customer=${c.id}`}>この顧客の受注を登録</Link>
      </Top>
      <Msg ok={one(sp.ok)} error={one(sp.error)} />
      <div className="kpis">
        <div className="kpi"><div className="l">売上の合計（税抜）</div><div className="v">{yen(sales)}</div></div>
        <div className="kpi"><div className="l">未入金</div><div className={`v ${due ? "down" : ""}`}>{yen(due)}</div></div>
        <div className="kpi"><div className="l">受注</div><div className="v">{c.orders.length}件</div></div>
      </div>
      <div className="grid">
        <section className="card">
          <h2>請求書</h2>
          {c.invoices.length ? <ul className="list">{c.invoices.map((i) => <li key={i.id}><span><Link href={`/invoices/${i.id}`}>{i.number}</Link> <span className="mut small">{ymd(i.issueDate)}</span></span><span className="nw">{yen(i.total)} <Status s={invoiceDisplayStatus(i)} /></span></li>)}</ul> : <p className="mut">まだありません。</p>}
        </section>
        <section className="card">
          <h2>受注</h2>
          {c.orders.length ? <ul className="list">{c.orders.map((o) => <li key={o.id}><span>{o.number} <span className="mut small">{ymd(o.orderDate)}</span><br /><span className="small">{o.lines.map((l) => `${l.description}×${l.qty}`).join("、")}</span></span><Status s={o.status} /></li>)}</ul> : <p className="mut">まだありません。</p>}
        </section>
        <section className="card">
          <h2>入金</h2>
          {payments.length ? <ul className="list">{payments.map((p) => <li key={p.id}><span>{ymd(p.paidOn)} <span className="mut small">{p.number}</span></span><b>{yen(p.amount)}</b></li>)}</ul> : <p className="mut">まだありません。</p>}
        </section>
        <section className="card">
          <h2>対応の記録</h2>
          <form action={addNote.bind(null, c.id)} className="form" style={{ marginBottom: 12 }}>
            <div className="inline">
              <select name="kind" aria-label="種類" style={{ flex: "0 0 120px" }}><option>電話</option><option>メール</option><option>訪問</option><option>商談</option><option>メモ</option></select>
              <input name="body" placeholder="例：来月の追加発注について相談" aria-label="内容" required />
              <button className="btn">記録</button>
            </div>
          </form>
          <ul className="list">{c.notes.map((n) => <li key={n.id}><span><span className="badge">{n.kind}</span> {n.body}</span><span className="mut small nw">{n.author}・{ymd(n.createdAt).slice(5)} {hm(n.createdAt)}</span></li>)}</ul>
        </section>
      </div>
      <details className="card" style={{ marginTop: 16 }}>
        <summary style={{ cursor: "pointer", fontWeight: 700 }}>顧客情報を編集</summary>
        <form action={updateCustomer.bind(null, c.id)} className="form" style={{ marginTop: 16 }}>
          <CustomerFields c={c} />
          <div><button className="btn pri">保存する</button></div>
        </form>
      </details>
    </>
  );
}
