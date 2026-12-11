import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { hm, ymd, yen } from "@/lib/format";
import { submitCount } from "@/app/actions/purchasing";
import { Msg, one, Top, type SP } from "@/components/ui";

export const metadata = { title: "棚卸" };

export default async function Stocktake({ searchParams }: { searchParams: SP }) {
  const s = await requireAdmin();
  const sp = await searchParams;
  const whs = await db.warehouse.findMany({ where: { companyId: s.cid }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] });
  const w = whs.find((x) => x.id === one(sp.w)) ?? whs[0];
  if (!w) return <Top title="棚卸" lead="倉庫が登録されていません。" />;
  const [prods, counts] = await Promise.all([
    db.product.findMany({ where: { companyId: s.cid }, orderBy: { code: "asc" }, include: { levels: { where: { warehouseId: w.id } } } }),
    db.stockCount.findMany({ where: { companyId: s.cid }, orderBy: { countedAt: "desc" }, take: 10, include: { warehouse: true, lines: true } }),
  ]);
  return (
    <>
      <Top title="棚卸" lead="実際に数えた数を入力してください。帳簿との差は在庫に反映され、差額は自動で仕訳されます（空欄の商品は数えなかったものとして扱います）。" />
      <Msg ok={one(sp.ok)} error={one(sp.error)} />
      <nav className="tabs">{whs.map((x) => <Link key={x.id} href={`/stocktake?w=${x.id}`} className={x.id === w.id ? "on" : ""}>{x.name}</Link>)}</nav>
      <form action={submitCount.bind(null, w.id)}>
        <div className="tbl">
          <table>
            <thead><tr><th>コード</th><th>商品名</th><th className="r">帳簿の数</th><th className="r">原価</th><th className="r">数えた数</th></tr></thead>
            <tbody>
              {prods.map((p) => (
                <tr key={p.id}>
                  <td>{p.code}</td><td><b>{p.name}</b></td><td className="r">{p.levels[0]?.qty ?? 0}</td><td className="r">{yen(p.unitCost)}</td>
                  <td className="r"><input name={`c_${p.id}`} type="number" min={0} inputMode="numeric" placeholder={String(p.levels[0]?.qty ?? 0)} aria-label={`${p.name}の数えた数`} style={{ width: 120, marginLeft: "auto" }} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p><button className="btn pri">{w.name} の棚卸を登録</button></p>
      </form>
      <section className="card" style={{ marginTop: 16 }}>
        <h2>これまでの棚卸</h2>
        {counts.length ? (
          <ul className="list">
            {counts.map((c) => {
              const diffs = c.lines.filter((l) => l.countedQty !== l.systemQty);
              return (
                <li key={c.id}>
                  <span>{ymd(c.countedAt)} {hm(c.countedAt)}　{c.warehouse.name}（{c.lines.length}品目・{c.countedBy}）
                    <br /><span className="small mut">{diffs.length ? diffs.map((l) => `${l.name} ${l.systemQty}→${l.countedQty}`).join("、") : "差はありませんでした"}</span></span>
                  <b className={`nw ${c.diffAmount < 0 ? "down" : ""}`}>{c.diffAmount > 0 ? "+" : ""}{yen(c.diffAmount)}</b>
                </li>
              );
            })}
          </ul>
        ) : <p className="mut">まだありません。</p>}
      </section>
    </>
  );
}
