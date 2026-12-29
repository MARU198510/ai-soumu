import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePos } from "@/lib/auth";
import { db } from "@/lib/db";
import { hm, ymd, yen } from "@/lib/format";
import { splitByRate } from "@/lib/tax";
import { voidPosSale } from "@/app/actions/pos";
import { PrintButton } from "@/components/PrintButton";
import { Msg, one, type SP } from "@/components/ui";

export default async function Receipt({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const s = await requirePos();
  const { id } = await params;
  const sp = await searchParams;
  const r = await db.posSale.findFirst({ where: { id, companyId: s.cid }, include: { lines: true, warehouse: true, company: true } });
  if (!r) notFound();
  const online = await db.onlinePayment.findFirst({ where: { posSaleId: r.id, companyId: s.cid }, select: { refunded: true } });
  const rates = splitByRate(r.lines, r.total, r.tax);
  const reduced = r.lines.some((l) => l.taxRate === 8);
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div className="actions noprint" style={{ justifyContent: "center" }}>
        <Link className="btn pri" href="/pos">レジに戻る</Link>
        <PrintButton />
        {s.role === "ADMIN" && !r.voided && r.source !== "スマレジ" && !online && <form action={voidPosSale.bind(null, r.id)}><button className="btn danger">この会計を取り消す</button></form>}
      </div>
      <div className="noprint" style={{ maxWidth: 480, margin: "0 auto", width: "100%" }}><Msg ok={one(sp.ok)} error={one(sp.error)} />{r.source === "スマレジ" && <p className="small mut" style={{ textAlign: "center" }}>スマレジから取り込んだ会計です。取り消しはスマレジ側で行うと、次の同期でこちらにも反映されます。</p>}{online && !r.voided && <p className="small mut" style={{ textAlign: "center" }}>スマホ決済の会計です。{online.refunded > 0 && <b>一部返金 {yen(online.refunded)}。</b>}取り消すときは Stripe の管理画面で返金すると、この会計も自動で取り消されます。</p>}</div>
      <div className="receipt">
        <div style={{ textAlign: "center" }}><b style={{ fontSize: 18 }}>{r.company.name}</b><br />{r.warehouse.name}<br />{r.company.phone}{r.company.invoiceRegNo && <><br />登録番号 {r.company.invoiceRegNo}</>}</div>
        <h2 style={{ textAlign: "center", margin: "14px 0 6px" }}>{r.voided ? "取消済み" : "領収書"}</h2>
        <div className="row small"><span>{ymd(r.soldAt)} {hm(r.soldAt)}</span><span>No. {r.number}</span></div>
        <hr />
        {r.lines.map((l) => <div key={l.id}><div>{l.name}{l.taxRate === 8 && " ※"}{l.eatIn && "（店内飲食）"}</div><div className="row"><span className="mut">{yen(l.unitPrice)} × {l.qty}</span><span>{yen(l.unitPrice * l.qty)}</span></div></div>)}
        <hr />
        <div className="row" style={{ fontSize: 18 }}><b>合計</b><b>{yen(r.total)}</b></div>
        {rates
          ? rates.map((x) => <div key={x.rate} className="row small"><span>（{x.rate}%対象 {yen(x.total)}　内消費税）</span><span>{yen(x.tax)}</span></div>)
          : <div className="row small"><span>（内消費税）</span><span>{yen(r.tax)}</span></div>}
        {reduced && <div className="small">※は軽減税率（8%）の対象です。</div>}
        <div className="row"><span>{r.method}{r.method === "現金" ? " お預かり" : ""}</span><span>{yen(r.received)}</span></div>
        {r.change > 0 && <div className="row"><span>おつり</span><span>{yen(r.change)}</span></div>}
        <hr />
        <div className="small mut" style={{ textAlign: "center" }}>担当：{r.cashier}</div>
      </div>
    </div>
  );
}
