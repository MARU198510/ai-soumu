import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { addDays, hm, parseYmd, todayStr, yen } from "@/lib/format";
import { Badge, one, Top, type SP } from "@/components/ui";

export default async function PosSales({ searchParams }: { searchParams: SP }) {
  const s = await requireAdmin();
  const day = one((await searchParams).d) || todayStr();
  const from = parseYmd(day), to = addDays(from, 1);
  const sales = await db.posSale.findMany({ where: { companyId: s.cid, soldAt: { gte: from, lt: to } }, include: { lines: true, warehouse: true }, orderBy: { soldAt: "desc" } });
  const ok = sales.filter((x) => !x.voided);
  const total = ok.reduce((a, x) => a + x.total, 0), tax = ok.reduce((a, x) => a + x.tax, 0);
  const byMethod = new Map<string, number>(), byItem = new Map<string, { n: number; amt: number }>();
  for (const x of ok) {
    byMethod.set(x.method, (byMethod.get(x.method) ?? 0) + x.total);
    for (const l of x.lines) { const e = byItem.get(l.name) ?? { n: 0, amt: 0 }; e.n += l.qty; e.amt += l.qty * l.unitPrice; byItem.set(l.name, e); }
  }
  const items = [...byItem].sort((a, b) => b[1].amt - a[1].amt);
  return (
    <>
      <Top title={`${day} のレジ売上`} lead="取り消した会計は集計に含めません。">
        <Link className="btn" href={`/pos/sales?d=${new Date(from.getTime() - 86400000 + 9 * 3600e3).toISOString().slice(0, 10)}`}>前の日</Link>
        <Link className="btn" href={`/pos/sales?d=${new Date(to.getTime() + 9 * 3600e3).toISOString().slice(0, 10)}`}>次の日</Link>
      </Top>
      <div className="kpis">
        <div className="kpi"><div className="l">売上（税込）</div><div className="v">{yen(total)}</div><div className="s">うち消費税 {yen(tax)}</div></div>
        <div className="kpi"><div className="l">会計の数</div><div className="v">{ok.length}件</div><div className="s">取消 {sales.length - ok.length}件</div></div>
        <div className="kpi"><div className="l">客単価</div><div className="v">{yen(ok.length ? Math.round(total / ok.length) : 0)}</div></div>
        {[...byMethod].map(([m, v]) => <div key={m} className="kpi"><div className="l">{m}</div><div className="v">{yen(v)}</div></div>)}
      </div>
      <div className="grid">
        <section className="card">
          <h2>よく売れた商品</h2>
          {items.length ? <table><thead><tr><th>商品</th><th className="r">数</th><th className="r">金額</th></tr></thead><tbody>{items.map(([n, v]) => <tr key={n}><td>{n}</td><td className="r">{v.n}</td><td className="r">{yen(v.amt)}</td></tr>)}</tbody></table> : <p className="mut">この日の売上はありません。</p>}
        </section>
        <section className="card">
          <h2>会計の一覧</h2>
          <ul className="list">{sales.map((x) => <li key={x.id}><span><Link href={`/pos/receipt/${x.id}`}>{x.number}</Link> <span className="small mut">{hm(x.soldAt)}・{x.warehouse.name}・{x.cashier}</span></span><span className="nw">{x.source === "スマレジ" && <Badge tone="pri">スマレジ</Badge>} {x.voided ? <Badge tone="ng">取消</Badge> : <Badge>{x.method}</Badge>} {yen(x.total)}</span></li>)}</ul>
          {!sales.length && <p className="mut">ありません。</p>}
        </section>
      </div>
    </>
  );
}
