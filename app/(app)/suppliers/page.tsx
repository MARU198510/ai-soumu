import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { addSupplier, setProductSupplier } from "@/app/actions/purchasing";
import { Msg, one, Top, type SP } from "@/components/ui";

export const metadata = { title: "仕入先" };

export default async function Suppliers({ searchParams }: { searchParams: SP }) {
  const s = await requireAdmin();
  const sp = await searchParams;
  const [sups, prods] = await Promise.all([
    db.supplier.findMany({ where: { companyId: s.cid }, orderBy: { name: "asc" }, include: { _count: { select: { products: true, purchaseOrders: true } } } }),
    db.product.findMany({ where: { companyId: s.cid }, orderBy: { code: "asc" } }),
  ]);
  return (
    <>
      <Top title="仕入先" lead="商品ごとに仕入先を決めておくと、在庫が減ったときに発注書の下書きを自動で作れます。" />
      <Msg ok={one(sp.ok)} error={one(sp.error)} />
      <div className="tbl">
        <table>
          <thead><tr><th>仕入先</th><th>担当者</th><th>電話番号</th><th className="r">納期の目安</th><th className="r">扱う商品</th><th className="r">発注書</th></tr></thead>
          <tbody>{sups.map((x) => <tr key={x.id}><td><b>{x.name}</b></td><td>{x.contact}</td><td className="nw">{x.phone}</td><td className="r">{x.leadDays}日</td><td className="r">{x._count.products}</td><td className="r">{x._count.purchaseOrders}</td></tr>)}</tbody>
        </table>
        {!sups.length && <div className="empty">まだ仕入先がありません。</div>}
      </div>
      <div className="grid" style={{ marginTop: 16 }}>
        <section className="card">
          <h2>仕入先を追加</h2>
          <form action={addSupplier} className="form">
            <label className="f"><span className="req">仕入先名</span><input name="name" required /></label>
            <div className="cols">
              <label className="f">担当者<input name="contact" /></label>
              <label className="f">電話番号<input name="phone" type="tel" /></label>
            </div>
            <div className="cols">
              <label className="f">メールアドレス<input name="email" type="email" /></label>
              <label className="f">納期の目安（日）<input name="leadDays" type="number" min={0} defaultValue={7} /></label>
            </div>
            <label className="f">銀行の振込先名義（カナ・任意）<small>銀行明細の支払を「買掛金」として提案するのに使います</small><input name="payeeName" placeholder="例：ｽｽﾞｷｻﾝｷﾞﾖｳ" /></label>
            <div><button className="btn pri">追加する</button></div>
          </form>
        </section>
        <section className="card">
          <h2>商品の仕入先と発注の目安</h2>
          <ul className="list">
            {prods.map((p) => (
              <li key={p.id}>
                <form action={setProductSupplier} className="inline" style={{ width: "100%" }}>
                  <input type="hidden" name="productId" value={p.id} />
                  <span style={{ flex: "2 1 140px", alignSelf: "center" }}><b>{p.name}</b></span>
                  <select name="supplierId" defaultValue={p.supplierId ?? ""} aria-label={`${p.name}の仕入先`} style={{ flex: "2 1 140px" }}>
                    <option value="">未設定</option>
                    {sups.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                  </select>
                  <input name="reorderAt" type="number" min={0} defaultValue={p.reorderAt} aria-label={`${p.name}の発注の目安`} style={{ flex: "0 0 80px" }} />
                  <button className="btn sm">保存</button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}
