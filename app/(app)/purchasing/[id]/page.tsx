import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { ymd, yen } from "@/lib/format";
import { taxOnNet } from "@/lib/tax";
import { cancelPO, payPO, placePO, receivePO } from "@/app/actions/purchasing";
import { PoStatus } from "@/components/PoStatus";
import { PrintButton } from "@/components/PrintButton";
import { Msg, one, Top, type SP } from "@/components/ui";

export default async function PO({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const s = await requireAdmin();
  const { id } = await params;
  const sp = await searchParams;
  const po = await db.purchaseOrder.findFirst({ where: { id, companyId: s.cid }, include: { supplier: true, warehouse: true, lines: true, company: true } });
  if (!po) notFound();
  const t = taxOnNet(po.lines.map((l) => ({ amount: l.qty * l.unitCost, taxRate: l.taxRate })));
  const canReceive = po.status === "ORDERED" || po.status === "PARTIAL";
  const due = po.receivedAmount - po.paidAmount;
  return (
    <>
      <div className="noprint">
        <Top title={`発注書 ${po.number}`}>
          <Link className="btn" href="/purchasing">一覧に戻る</Link>
          <PrintButton />
        </Top>
        <Msg ok={one(sp.ok)} error={one(sp.error)} />
        <div className="card" style={{ marginBottom: 16, display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
          <span>状態：<PoStatus s={po.status} /></span>
          {po.status === "DRAFT" && <form action={placePO.bind(null, po.id)}><button className="btn pri">発注する</button></form>}
          {(po.status === "DRAFT" || po.status === "ORDERED") && <form action={cancelPO.bind(null, po.id)}><button className="btn danger">取り消す</button></form>}
          {due > 0 && <form action={payPO.bind(null, po.id)}><button className="btn">仕入代金 {yen(due)} を支払った</button></form>}
          {po.paidAmount > 0 && due === 0 && <span className="badge ok">支払い済み</span>}
        </div>
      </div>
      {canReceive ? (
        <form action={receivePO.bind(null, po.id)} className="card noprint" style={{ marginBottom: 16 }}>
          <h2>届いた数を入力して受け取る</h2>
          <div className="tbl"><table>
            <thead><tr><th>商品</th><th className="r">発注数</th><th className="r">受取済み</th><th className="r">今回受け取った数</th></tr></thead>
            <tbody>{po.lines.map((l) => <tr key={l.id}><td>{l.description}</td><td className="r">{l.qty}</td><td className="r">{l.receivedQty}</td><td className="r"><input name={`r_${l.id}`} type="number" min={0} max={l.qty - l.receivedQty} defaultValue={l.qty - l.receivedQty} aria-label={`${l.description}の受取数`} style={{ width: 110, marginLeft: "auto" }} /></td></tr>)}</tbody>
          </table></div>
          <p><button className="btn pri">受け取りを登録</button>　<span className="small mut">{po.warehouse.name} の在庫が増え、原価は移動平均で更新されます。</span></p>
        </form>
      ) : null}
      <article className="card" style={{ maxWidth: 820, padding: "32px clamp(18px,4vw,44px)" }}>
        <h2 style={{ fontSize: 26, textAlign: "center", letterSpacing: ".3em" }}>発注書</h2>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 24, flexWrap: "wrap" }}>
          <div><p style={{ fontSize: 19, margin: "0 0 4px", borderBottom: "1px solid var(--ink)" }}><b>{po.supplier.name}</b> 御中</p><p>下記のとおり発注いたします。</p><p className="small">納品先：{po.warehouse.name}<br />納期：{po.expectedDate ? ymd(po.expectedDate) : "-"}</p></div>
          <div className="small" style={{ textAlign: "right" }}>発注番号：{po.number}<br />発注日：{ymd(po.orderDate)}<p><b style={{ fontSize: 16 }}>{po.company.name}</b><br />{po.company.address}<br />{po.company.phone}</p></div>
        </div>
        <div className="tbl" style={{ marginTop: 12 }}><table>
          <thead><tr><th>品目</th><th className="r">数量</th><th className="r">単価</th><th className="r">金額</th></tr></thead>
          <tbody>
            {po.lines.map((l) => <tr key={l.id}><td>{l.description}{l.taxRate === 8 && " ※"}</td><td className="r">{l.qty}</td><td className="r">{yen(l.unitCost)}</td><td className="r">{yen(l.qty * l.unitCost)}</td></tr>)}
            <tr><td colSpan={3} className="r">小計</td><td className="r">{yen(t.net)}</td></tr>
            {t.byRate.map((b) => <tr key={b.rate}><td colSpan={3} className="r">消費税（{b.rate}%対象 {yen(b.amount)}）</td><td className="r">{yen(b.tax)}</td></tr>)}
            <tr><td colSpan={3} className="r"><b>合計</b></td><td className="r"><b>{yen(t.total)}</b></td></tr>
          </tbody>
        </table></div>
        {t.byRate.some((b) => b.rate === 8) && <p className="small">※は軽減税率（8%）の対象です。</p>}
        {po.memo && <p className="small">備考：{po.memo}</p>}
      </article>
    </>
  );
}
