import { requireOp } from "@/lib/auth";
import { db } from "@/lib/db";
import { addDays, todayStr, ymd } from "@/lib/format";
import { createNotice, deleteNotice } from "@/app/actions/service";
import { Badge, Msg, one, Top, type SP } from "@/components/ui";

export const metadata = { title: "お知らせ" };

export default async function Notices({ searchParams }: { searchParams: SP }) {
  await requireOp();
  const sp = await searchParams, now = new Date();
  const [list, plans, tenants] = await Promise.all([db.notice.findMany({ orderBy: { from: "desc" }, take: 100, include: { plan: { select: { name: true } }, tenant: { select: { name: true } } } }), db.plan.findMany({ orderBy: { sort: "asc" } }), db.tenant.findMany({ orderBy: { code: "asc" }, select: { id: true, name: true } })]);
  return (
    <>
      <Top title="お知らせ" lead="お客さまのAI総務のホーム画面に表示します（通信できるお客さまだけ）。" />
      <Msg ok={one(sp.ok)} error={one(sp.error)} />
      <div className="tbl" style={{ marginBottom: 16 }}><table>
        <thead><tr><th>タイトル</th><th>宛先</th><th>表示する期間</th><th>状態</th><th></th></tr></thead>
        <tbody>{list.map((n) => <tr key={n.id}><td><b>{n.title}</b> {n.important && <Badge tone="ng">重要</Badge>}<div className="pre small mut">{n.body}</div></td><td>{n.tenant?.name ?? (n.plan ? `${n.plan.name}プラン` : "全員")}</td><td className="nw">{ymd(n.from)} 〜 {n.to ? ymd(n.to) : ""}</td>
          <td>{n.from > now ? <Badge>予約</Badge> : n.to && addDays(n.to, 1) <= now ? <Badge>終了</Badge> : <Badge tone="ok">表示中</Badge>}</td><td><form action={deleteNotice.bind(null, n.id)}><button className="btn sm danger">削除</button></form></td></tr>)}</tbody>
      </table>{!list.length && <div className="empty">お知らせはありません。</div>}</div>
      <form action={createNotice} className="card form">
        <h2 style={{ margin: 0 }}>お知らせを登録</h2>
        <label className="f"><span className="req">タイトル</span><input name="title" maxLength={100} required /></label>
        <label className="f"><span className="req">内容</span><textarea name="body" maxLength={2000} required /></label>
        <label className="f">宛先<select name="target"><option value="">全員</option>{plans.map((p) => <option key={p.id} value={`plan:${p.id}`}>{p.name}プラン</option>)}{tenants.map((t) => <option key={t.id} value={`tenant:${t.id}`}>{t.name}</option>)}</select></label>
        <div className="cols"><label className="f">表示を始める日<input type="date" name="from" defaultValue={todayStr()} required /></label><label className="f">表示を終える日<input type="date" name="to" /></label></div>
        <label className="check"><input type="checkbox" name="important" />重要なお知らせにする</label>
        <div><button className="btn pri">登録する</button></div>
      </form>
    </>
  );
}
