import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { hm, isPastDue, lastMonths, ymd, yen } from "@/lib/format";
import { Top } from "@/components/ui";
import { buildForecast } from "@/lib/forecast-data";
import { getLicense, hostInfo } from "@/lib/license";

export const metadata = { title: "ホーム" };

export default async function Dashboard() {
  const s = await requireAdmin();
  const cid = s.cid, now = new Date();
  const months = lastMonths(6);
  const sales = await Promise.all(
    months.map(async (m) => {
      const [inv, pos] = await Promise.all([
        db.invoice.aggregate({ _sum: { subtotal: true }, where: { companyId: cid, status: { in: ["ISSUED", "PARTIAL", "PAID"] }, issueDate: { gte: m.from, lt: m.to } } }),
        db.posSale.aggregate({ _sum: { subtotal: true }, where: { companyId: cid, voided: false, soldAt: { gte: m.from, lt: m.to } } }),
      ]);
      return (inv._sum.subtotal ?? 0) + (pos._sum.subtotal ?? 0);
    }),
  );
  const [open, pending, customers, products, logs] = await Promise.all([
    db.invoice.findMany({ where: { companyId: cid, status: { in: ["ISSUED", "PARTIAL"] } }, include: { customer: true }, orderBy: { dueDate: "asc" } }),
    db.order.findMany({ where: { companyId: cid, status: "RECEIVED" }, include: { customer: true } }),
    db.customer.count({ where: { companyId: cid } }),
    db.product.findMany({ where: { companyId: cid }, orderBy: { code: "asc" } }),
    db.auditLog.findMany({ where: { companyId: cid }, orderBy: { createdAt: "desc" }, take: 8 }),
  ]);
  const fc = await buildForecast(cid);
  const host = (await getLicense()).state === "none" ? null : await hostInfo();
  const drafts = await db.invoice.count({ where: { companyId: cid, status: "DRAFT" } });
  const ar = open.reduce((a, i) => a + i.total - i.paid, 0);
  const overdue = open.filter((i) => isPastDue(i.dueDate, now));
  const low = products.filter((p) => p.stock <= p.reorderAt);
  const cur = sales[5], prev = sales[4];
  const diff = prev ? ((cur / prev - 1) * 100) : null;
  const max = Math.max(...sales, 1);
  const todo = pending.length + drafts + overdue.length + low.length;

  return (
    <>
      <Top title={`こんにちは、${s.name}さん`} lead={`${ymd(now)} の状況です。やることが ${todo} 件あります。`}>
        <Link className="btn pri" href="/orders/new">受注を登録</Link>
        <Link className="btn" href="/customers/new">顧客を追加</Link>
        <Link className="btn" href="/ai">AIに聞く</Link>
      </Top>
      {host && (host.update || host.notices.length > 0) && <section className="card" style={{ marginBottom: 16 }}>
        <h2>運営からのお知らせ</h2>
        <ul className="list">
          {host.update && <li><span>新しい版 {host.update.version} があります</span><Link className="nw" href="/license">開く</Link></li>}
          {host.notices.slice(0, 3).map((n) => <li key={n.id}><span>{n.important && <b className="down">重要 </b>}{n.title}</span><Link className="nw" href="/license">読む</Link></li>)}
        </ul>
      </section>}
      <div className="kpis">
        <div className="kpi"><div className="l">今月の売上（税抜）</div><div className="v">{yen(cur)}</div>
          <div className="s">{diff === null ? "前月の実績なし" : <>前月比 <b className={diff >= 0 ? "up" : "down"}>{diff >= 0 ? "+" : ""}{diff.toFixed(1)}%</b>（{yen(prev)}）</>}</div></div>
        <div className="kpi"><div className="l">まだ入金されていない額</div><div className="v">{yen(ar)}</div><div className="s">{open.length}件のうち期限切れ <b className={overdue.length ? "down" : ""}>{overdue.length}件</b></div></div>
        <div className="kpi"><div className="l">確定待ちの受注</div><div className="v">{pending.length}件</div><div className="s">請求書の下書き {drafts}件</div></div>
        <div className="kpi"><div className="l">顧客数</div><div className="v">{customers}社</div><div className="s">在庫が少ない商品 {low.length}品目</div></div>
      </div>
      <div className="grid">
        <section className="card" style={{ gridColumn: "1 / -1" }}>
          <h2>売上の推移（過去6か月・税抜・請求書とレジの合計）</h2>
          <div className="chart" role="img" aria-label={months.map((m, i) => `${m.label} ${yen(sales[i])}`).join("、")}>
            {months.map((m, i) => (
              <div key={m.key} className={`bar ${i === 5 ? "cur" : ""}`}>
                <b>{sales[i] ? `${Math.round(sales[i] / 10000).toLocaleString()}万円` : "0円"}</b>
                <i style={{ height: `${(sales[i] / max) * 78}%` }} />
                {m.label}
              </div>
            ))}
          </div>
          <p className="small mut" style={{ marginBottom: 0 }}>薄い色の棒は今月（集計の途中）です。</p>
        </section>
        <section className="card">
          <h2>この先の見通し</h2>
          <ul className="list">
            <li><span>来月の売上予測（税抜）</span><b className="nw">{yen(fc.sales.rows[1].value)}</b></li>
            <li><span>{fc.cash.alerts.min?.label.replace("（今月）", "")}末の残高（6か月で最少）</span><b className={`nw ${fc.cash.alerts.min && fc.cash.alerts.min.closing < 0 ? "down" : ""}`}>{fc.cash.alerts.min ? yen(fc.cash.alerts.min.closing) : "-"}</b></li>
          </ul>
          {fc.cash.alerts.shortage ? <div className="alert ng" style={{ margin: "8px 0 0" }}>{fc.cash.alerts.shortage.label.replace("（今月）", "")}に資金が足りなくなる見込みです</div>
            : fc.cash.alerts.belowSafety ? <div className="alert warn" style={{ margin: "8px 0 0" }}>{fc.cash.alerts.belowSafety.label.replace("（今月）", "")}に残高が1か月分の支出を下回る見込みです</div>
            : <p className="small mut" style={{ margin: "8px 0 0" }}>6か月先まで、資金に余裕がある見込みです。</p>}
          <p style={{ margin: "8px 0 0" }}><Link href="/forecast">売上・資金繰りの予測を見る</Link></p>
        </section>
        <section className="card">
          <h2>やること</h2>
          {todo === 0 ? <p className="mut">今やることはありません。</p> : (
            <ul className="list">
              {pending.map((o) => <li key={o.id}><span>受注 {o.number}（{o.customer.name}）を確定する</span><Link href="/orders">開く</Link></li>)}
              {drafts > 0 && <li><span>請求書の下書き {drafts}件を発行する</span><Link href="/invoices?f=DRAFT">開く</Link></li>}
              {overdue.map((i) => <li key={i.id}><span>{i.customer.name} の入金が期限切れ（{yen(i.total - i.paid)}）</span><Link href={`/invoices/${i.id}`}>開く</Link></li>)}
              {low.map((p) => <li key={p.id}><span>{p.name} の在庫が残り {p.stock}個</span><Link href="/purchasing">発注</Link></li>)}
            </ul>
          )}
        </section>
        <section className="card">
          <h2>最近の操作</h2>
          <ul className="list">
            {logs.map((l) => <li key={l.id}><span>{l.userName}：{l.action}{l.target ? `（${l.target}）` : ""}</span><span className="mut small nw">{ymd(l.createdAt).slice(5)} {hm(l.createdAt)}</span></li>)}
          </ul>
          <p style={{ margin: "8px 0 0" }}><Link href="/admin/audit">すべて見る</Link></p>
        </section>
      </div>
    </>
  );
}
