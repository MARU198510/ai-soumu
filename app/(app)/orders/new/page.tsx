import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { todayStr, yen } from "@/lib/format";
import { newOrder } from "@/app/actions/sales";
import { Msg, one, Top, type SP } from "@/components/ui";

export const metadata = { title: "受注を登録" };

export default async function NewOrder({ searchParams }: { searchParams: SP }) {
  const s = await requireAdmin();
  const sp = await searchParams;
  const [customers, products] = await Promise.all([
    db.customer.findMany({ where: { companyId: s.cid }, orderBy: { name: "asc" } }),
    db.product.findMany({ where: { companyId: s.cid }, orderBy: { code: "asc" } }),
  ]);
  return (
    <>
      <Top title="受注を登録" lead="商品と数量を選んでください。空いている行は無視されます。" />
      <Msg error={one(sp.error)} />
      {!customers.length || !products.length ? (
        <div className="card">先に{!customers.length ? "顧客" : "商品"}を登録してください。</div>
      ) : (
        <form action={newOrder} className="card form" style={{ maxWidth: 760 }}>
          <div className="cols">
            <label className="f"><span className="req">顧客</span>
              <select name="customerId" defaultValue={one(sp.customer)} required>
                <option value="">選んでください</option>
                {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <label className="f">受注日<input type="date" name="date" defaultValue={todayStr()} /></label>
          </div>
          {[0, 1, 2, 3, 4].map((i) => (
            <div className="inline" key={i}>
              <label className="f" style={{ flex: "3 1 260px" }}>{i === 0 ? <span className="req">商品</span> : `商品 ${i + 1}`}
                <select name={`p${i}`} required={i === 0}>
                  <option value="">{i === 0 ? "選んでください" : "（なし）"}</option>
                  {products.map((p) => <option key={p.id} value={p.id}>{p.name}（{yen(p.unitPrice)}{p.taxRate === 8 ? "・軽減8%" : ""}・在庫 {p.stock}）</option>)}
                </select>
              </label>
              <label className="f" style={{ flex: "1 1 100px" }}>数量<input type="number" name={`q${i}`} min={1} defaultValue={1} inputMode="numeric" /></label>
            </div>
          ))}
          <div><button className="btn pri">登録する</button></div>
        </form>
      )}
    </>
  );
}
