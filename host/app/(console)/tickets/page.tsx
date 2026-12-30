import Link from "next/link";
import { requireOp } from "@/lib/auth";
import { db } from "@/lib/db";
import { ymd } from "@/lib/format";
import { createTicket } from "@/app/actions/service";
import { Badge, Msg, one, TICKET_LABEL, Top, type SP } from "@/components/ui";

export const metadata = { title: "問い合わせ" };

export default async function Tickets({ searchParams }: { searchParams: SP }) {
  await requireOp();
  const sp = await searchParams, all = one(sp.f) === "all";
  const [list, tenants] = await Promise.all([db.ticket.findMany({ where: all ? {} : { status: { not: "DONE" } }, include: { tenant: { select: { name: true } } }, orderBy: { updatedAt: "desc" }, take: 200 }), db.tenant.findMany({ orderBy: { code: "asc" }, select: { id: true, name: true } })]);
  return (
    <>
      <Top title="問い合わせ" lead="電話やメールで受けた相談と、その対応を記録します。" />
      <Msg ok={one(sp.ok)} error={one(sp.error)} />
      <div className="tabs"><Link href="/tickets" className={all ? "" : "on"}>対応中</Link><Link href="/tickets?f=all" className={all ? "on" : ""}>すべて</Link></div>
      <div className="tbl" style={{ marginBottom: 16 }}><table>
        <thead><tr><th>件名</th><th>会社名</th><th>方法</th><th>状態</th><th>受付日</th><th>更新日</th></tr></thead>
        <tbody>{list.map((t) => <tr key={t.id}><td><Link href={`/tickets/${t.id}`}><b>{t.title}</b></Link></td><td>{t.tenant.name}</td><td>{t.channel}</td><td><Badge tone={TICKET_LABEL[t.status][1]}>{TICKET_LABEL[t.status][0]}</Badge></td><td className="nw">{ymd(t.createdAt)}</td><td className="nw">{ymd(t.updatedAt)}</td></tr>)}</tbody>
      </table>{!list.length && <div className="empty">{all ? "記録はありません。" : "対応中のものはありません。"}</div>}</div>
      {tenants.length > 0 && <form action={createTicket} className="card form">
        <h2 style={{ margin: 0 }}>問い合わせを記録</h2>
        <div className="cols"><label className="f"><span className="req">会社</span><select name="tenantId" defaultValue={one(sp.tenant)} required>{tenants.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
          <label className="f">受けた方法<select name="channel"><option>電話</option><option>メール</option><option>オンライン相談</option><option>訪問</option></select></label></div>
        <label className="f"><span className="req">件名</span><input name="title" required /></label>
        <label className="f"><span className="req">内容</span><textarea name="body" required /></label>
        <div><button className="btn pri">記録する</button></div>
      </form>}
    </>
  );
}
