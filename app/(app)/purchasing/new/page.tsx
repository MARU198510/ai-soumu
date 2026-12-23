import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { todayStr, yen } from "@/lib/format";
import { newPurchaseOrder } from "@/app/actions/purchasing";
import { Msg, one, Top, type SP } from "@/components/ui";

export const metadata = { title: "発注書を作る" };

export default async function NewPO({ searchParams }: { searchParams: SP }) {
  const s = await requireAdmin();
  const sp = await searchParams;
  const [sups, whs, prods] = await Promise.all([
    db.supplier.findMany({ where: { companyId: s.cid }, orderBy: { name: "asc" } }),
    db.warehouse.findMany({ where: { companyId: s.cid }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] }),
    db.product.findMany({ where: { companyId: s.cid }, orderBy: { code: "asc" } }),
  ]);
  if (!sups.length) return (<><Top title="発注書を作る" /><div className="card">先に「仕入先」を登録してください。</div></>);
  return (
    <>
      <Top title="発注書を作る" lead="単価を空欄にすると、今の原価が入ります。" />
      <Msg error={one(sp.error)} />
      <form action={newPurchaseOrder} className="card form" style={{ maxWidth: 820 }}>
        <div className="cols">
          <label className="f"><span className="req">仕入先</span><select name="supplierId" required>{sups.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
          <label className="f"><span className="req">納品先</span><select name="warehouseId" required>{whs.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>
          <label className="f">発注日<input type="date" name="date" defaultValue={todayStr()} /></label>
        </div>
        {[0, 1, 2, 3, 4].map((i) => (
          <div className="inline" key={i}>
            <label className="f" style={{ flex: "3 1 240px" }}>{i === 0 ? <span className="req">商品</span> : `商品 ${i + 1}`}
              <select name={`p${i}`} required={i === 0}>
                <option value="">{i === 0 ? "選んでください" : "（なし）"}</option>
                {prods.map((p) => <option key={p.id} value={p.id}>{p.name}（原価 {yen(p.unitCost)}{p.taxRate === 8 ? "・軽減8%" : ""}・在庫 {p.stock}）</option>)}
              </select>
            </label>
            <label className="f" style={{ flex: "1 1 90px" }}>数量<input type="number" name={`q${i}`} min={1} defaultValue={10} /></label>
            <label className="f" style={{ flex: "1 1 110px" }}>単価<input type="number" name={`c${i}`} min={0} placeholder="原価" /></label>
          </div>
        ))}
        <label className="f">メモ<input name="memo" /></label>
        <div><button className="btn pri">下書きを作る</button></div>
      </form>
    </>
  );
}
