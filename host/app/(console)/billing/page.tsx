import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { addDays, parseYmd, todayStr, ymd, yen } from "@/lib/format";
import { issueAll, makeBills } from "@/app/actions/bills";
import { BillBadge, Msg, one, Top, type SP } from "@/components/ui";

export const metadata = { title: "料金の請求" };

export default async function Billing({ searchParams }: { searchParams: SP }) {
  await requireAdmin();
  const sp = await searchParams, f = one(sp.f), ym = /^\d{4}-\d{2}$/.test(one(sp.ym)) ? one(sp.ym) : "";
  // 月払いは前月末払いなので、翌月分を先に作る
  const next = ymd(addDays(parseYmd(`${todayStr().slice(0, 7)}-28`), 7)).slice(0, 7);
  const where: Prisma.BillWhereInput = {
    ...(ym ? { period: ym } : {}),
    ...(f === "OVERDUE" ? { status: "ISSUED", dueDate: { lt: parseYmd(todayStr()) } } : f === "DRAFT" || f === "ISSUED" || f === "PAID" || f === "VOID" ? { status: f } : {}),
  };
  const [bills, drafts] = await Promise.all([db.bill.findMany({ where, include: { tenant: { select: { name: true } } }, orderBy: { number: "desc" }, take: 500 }), ym ? db.bill.count({ where: { period: ym, status: "DRAFT" } }) : 0]);
  const live = bills.filter((b) => b.status !== "VOID");
  const q = new URLSearchParams({ ...(ym && { ym }), ...(f && { f }) }).toString();
  return (
    <>
      <Top title="料金の請求" lead="契約の内容から、毎月の請求書をまとめて作ります。"><a className="btn" href={`/billing/export?${q}`}>CSVで書き出す</a></Top>
      <Msg ok={one(sp.ok)} /><Msg error={one(sp.error)} />
      <section className="card" style={{ marginBottom: 16 }}>
        <form action={makeBills} className="inline" style={{ maxWidth: 520 }}>
          <label className="f">何月分を作りますか<input type="month" name="ym" defaultValue={ym || next} required /></label>
          <button className="btn pri">下書きを作る</button>
        </form>
        <p className="small mut" style={{ marginBottom: 0 }}>契約中の企業が対象です。作成済みの分は重複しません。支払期限は前月末（近いときは14日後）になります。日割りはしないので、必要なら下書きの明細を直してください。</p>
        {drafts > 0 && <form action={issueAll} style={{ marginTop: 12 }}><input type="hidden" name="ym" value={ym} /><button className="btn">{ym} 分の下書き{drafts}件をまとめて発行</button></form>}
      </section>
      <form className="inline" style={{ marginBottom: 16, maxWidth: 560 }}>
        <input type="month" name="ym" defaultValue={ym} aria-label="月" />
        <select name="f" defaultValue={f} aria-label="状態"><option value="">すべて</option><option value="DRAFT">下書き</option><option value="ISSUED">未入金</option><option value="OVERDUE">期限超過</option><option value="PAID">入金済み</option><option value="VOID">無効</option></select>
        <button className="btn">絞り込む</button>
      </form>
      <div className="tbl"><table>
        <thead><tr><th>番号</th><th>会社名</th><th>内容</th><th>支払期限</th><th className="r">金額（税込）</th><th>状態</th></tr></thead>
        <tbody>{bills.map((b) => <tr key={b.id}><td className="nw"><Link href={`/billing/${b.id}`}>{b.number}</Link></td><td>{b.tenant.name}</td><td>{b.title}</td><td className="nw">{ymd(b.dueDate)}</td><td className="r">{yen(b.total)}</td><td><BillBadge s={b.status} due={b.dueDate} /></td></tr>)}
          {live.length > 0 && <tr><td colSpan={4}><b>合計（無効を除く）</b></td><td className="r"><b>{yen(live.reduce((a, b) => a + b.total, 0))}</b></td><td /></tr>}</tbody>
      </table>{!bills.length && <div className="empty">請求書はありません。</div>}</div>
    </>
  );
}
