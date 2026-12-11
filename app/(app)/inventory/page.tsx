import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { ymd, yen } from "@/lib/format";
import { addProduct, receive } from "@/app/actions/stock";
import { Badge, Msg, one, Top, type SP } from "@/components/ui";

export const metadata = { title: "在庫" };

export default async function Inventory({ searchParams }: { searchParams: SP }) {
  const s = await requireAdmin();
  const sp = await searchParams;
  const products = await db.product.findMany({ where: { companyId: s.cid }, orderBy: { code: "asc" }, include: { movements: { orderBy: { createdAt: "desc" }, take: 1 } } });
  const value = products.reduce((a, p) => a + p.stock * p.unitCost, 0);
  return (
    <>
      <Top title="在庫" lead={`在庫金額（原価）：${yen(value)}。在庫が「発注の目安」以下になると赤で知らせます。`} />
      <Msg ok={one(sp.ok)} error={one(sp.error)} />
      <div className="tbl">
        <table>
          <thead><tr><th>コード</th><th>商品名</th><th className="r">販売単価</th><th className="r">原価</th><th className="r">在庫</th><th className="r">発注の目安</th><th>状態</th><th>入庫する</th></tr></thead>
          <tbody>
            {products.map((p) => (
              <tr key={p.id}>
                <td className="nw">{p.code}</td><td><b>{p.name}</b>{p.movements[0] && <div className="small mut">最終：{p.movements[0].kind} {Math.abs(p.movements[0].qty)}個（{ymd(p.movements[0].createdAt)}）</div>}</td>
                <td className="r">{yen(p.unitPrice)}</td><td className="r">{yen(p.unitCost)}</td>
                <td className="r"><b>{p.stock}</b></td><td className="r">{p.reorderAt}</td>
                <td>{p.stock <= p.reorderAt ? <Badge tone="ng">要発注</Badge> : <Badge tone="ok">十分</Badge>}</td>
                <td>
                  <form action={receive.bind(null, p.id)} style={{ display: "flex", gap: 6 }}>
                    <input name="qty" type="number" min={1} defaultValue={Math.max(p.reorderAt * 2 - p.stock, 1)} aria-label={`${p.name}の入庫数`} style={{ width: 90, minHeight: 36 }} />
                    <button className="btn sm">入庫</button>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!products.length && <div className="empty">まだ商品がありません。</div>}
      </div>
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
          </div>
          <div><button className="btn pri">追加する</button></div>
        </form>
      </details>
    </>
  );
}
