import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { ymd, yen } from "@/lib/format";
import { rateLabel } from "@/lib/tax";
import { addProduct, setTaxRate } from "@/app/actions/stock";
import { addWarehouse, transfer } from "@/app/actions/purchasing";
import { Badge, Msg, one, Top, type SP } from "@/components/ui";

export const metadata = { title: "在庫" };

export default async function Inventory({ searchParams }: { searchParams: SP }) {
  const s = await requireAdmin();
  const sp = await searchParams;
  const [products, whs, moves, openPo] = await Promise.all([
    db.product.findMany({ where: { companyId: s.cid }, orderBy: { code: "asc" }, include: { levels: true, supplier: true } }),
    db.warehouse.findMany({ where: { companyId: s.cid }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] }),
    db.stockMovement.findMany({ where: { product: { companyId: s.cid } }, orderBy: { createdAt: "desc" }, take: 12, include: { product: true, warehouse: true } }),
    db.purchaseLine.findMany({ where: { po: { companyId: s.cid, status: { in: ["DRAFT", "ORDERED", "PARTIAL"] } } }, select: { productId: true, qty: true, receivedQty: true } }),
  ]);
  const onOrder = new Map<string, number>();
  for (const l of openPo) onOrder.set(l.productId, (onOrder.get(l.productId) ?? 0) + l.qty - l.receivedQty);
  const value = products.reduce((a, p) => a + p.stock * p.unitCost, 0);
  const low = products.filter((p) => p.stock <= p.reorderAt).length;
  return (
    <>
      <Top title="在庫" lead={`在庫金額（原価・移動平均）${yen(value)}。発注の目安を下回った商品が ${low} 品目あります。`}>
        <Link className="btn pri" href="/inventory/plan">在庫の最適化</Link>
        <Link className="btn" href="/purchasing">発注へ</Link>
        <Link className="btn" href="/stocktake">棚卸</Link>
      </Top>
      <Msg ok={one(sp.ok)} error={one(sp.error)} />
      <div className="tbl">
        <table>
          <thead><tr><th>コード</th><th>商品名</th><th className="r">販売単価（税抜）</th><th>税率</th><th className="r">原価</th>{whs.map((w) => <th key={w.id} className="r">{w.name}</th>)}<th className="r">合計</th><th className="r">発注中</th><th className="r">目安</th><th>状態</th></tr></thead>
          <tbody>
            {products.map((p) => {
              const oo = onOrder.get(p.id) ?? 0;
              return (
                <tr key={p.id}>
                  <td className="nw">{p.code}</td><td><b>{p.name}</b><div className="small mut">{p.supplier ? `仕入先：${p.supplier.name}` : "仕入先 未設定"}</div></td>
                  <td className="r">{yen(p.unitPrice)}</td><td className="nw">{p.taxRate === 8 ? <Badge tone="pri">8% 軽減</Badge> : `${p.taxRate}%`}</td><td className="r">{yen(p.unitCost)}</td>
                  {whs.map((w) => <td key={w.id} className="r">{p.levels.find((l) => l.warehouseId === w.id)?.qty ?? 0}</td>)}
                  <td className="r"><b>{p.stock}</b></td><td className="r">{oo || "-"}</td><td className="r">{p.reorderAt}</td>
                  <td>{p.stock > p.reorderAt ? <Badge tone="ok">十分</Badge> : oo ? <Badge tone="warn">入荷待ち</Badge> : <Badge tone="ng">要発注</Badge>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!products.length && <div className="empty">まだ商品がありません。</div>}
      </div>
      <div className="grid" style={{ marginTop: 16 }}>
        <section className="card">
          <h2>倉庫・店舗のあいだで移動</h2>
          {whs.length < 2 ? <p className="mut">倉庫・店舗が2つ以上あると使えます。下で追加できます。</p> : (
            <form action={transfer} className="form">
              <label className="f">商品<select name="productId">{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
              <div className="cols">
                <label className="f">移動元<select name="from">{whs.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>
                <label className="f">移動先<select name="to" defaultValue={whs[1]?.id}>{whs.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>
                <label className="f">数量<input name="qty" type="number" min={1} defaultValue={1} required /></label>
              </div>
              <div><button className="btn pri">移動する</button></div>
            </form>
          )}
          <h2 style={{ marginTop: 20 }}>倉庫・店舗を追加</h2>
          <form action={addWarehouse} className="inline">
            <input name="name" placeholder="例：渋谷店" aria-label="倉庫・店舗の名前" required />
            <button className="btn">追加</button>
          </form>
        </section>
        <section className="card">
          <h2>最近の入出庫</h2>
          <ul className="list">{moves.map((m) => <li key={m.id}><span><Badge tone={m.qty > 0 ? "ok" : ""}>{m.kind}</Badge> {m.product.name}<span className="small mut">　{m.warehouse?.name}{m.memo ? `・${m.memo}` : ""}</span></span><span className="nw"><b>{m.qty > 0 ? "+" : ""}{m.qty}</b> <span className="small mut">{ymd(m.createdAt).slice(5)}</span></span></li>)}</ul>
          {!moves.length && <p className="mut">まだありません。</p>}
        </section>
      </div>
      {products.length > 0 && (
        <details className="card" style={{ marginTop: 16 }}>
          <summary style={{ cursor: "pointer", fontWeight: 700 }}>商品の消費税率を変える（軽減税率8%の設定）</summary>
          <form action={setTaxRate} className="form" style={{ marginTop: 16, maxWidth: "none" }}>
            <p className="small mut" style={{ margin: 0 }}>飲食料品（酒類・外食を除く）などは8%です。これから作る受注・発注・レジの会計に使われ、作成済みの伝票は変わりません。</p>
            <div className="cols">{products.map((p) => <label key={p.id} className="check"><input type="checkbox" name="ids" value={p.id} /><span>{p.name} <span className="small mut">今は {rateLabel(p.taxRate)}</span></span></label>)}</div>
            <div className="inline" style={{ maxWidth: 420 }}>
              <label className="f">選んだ商品を<select name="taxRate" defaultValue="8"><option value="8">8%（軽減税率）にする</option><option value="10">10%（標準税率）にする</option></select></label>
              <button className="btn pri">変更する</button>
            </div>
          </form>
        </details>
      )}
      <details className="card" style={{ marginTop: 16 }} open={!products.length}>
        <summary style={{ cursor: "pointer", fontWeight: 700 }}>商品を追加</summary>
        <form action={addProduct} className="form" style={{ marginTop: 16 }}>
          <div className="cols">
            <label className="f"><span className="req">商品コード</span><input name="code" required /></label>
            <label className="f"><span className="req">商品名</span><input name="name" required /></label>
          </div>
          <div className="cols">
            <label className="f"><span className="req">販売単価（税抜）</span><input name="unitPrice" type="number" min={0} required /></label>
            <label className="f"><span className="req">原価</span><input name="unitCost" type="number" min={0} required /></label>
            <label className="f">発注の目安<input name="reorderAt" type="number" min={0} defaultValue={5} /></label>
            <label className="f">消費税率<select name="taxRate" defaultValue="10"><option value="10">10%（標準）</option><option value="8">8%（軽減税率）</option></select></label>
          </div>
          <div><button className="btn pri">追加する</button></div>
        </form>
      </details>
    </>
  );
}
