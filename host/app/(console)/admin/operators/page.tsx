import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { hm, ymd } from "@/lib/format";
import { setOperatorActive } from "@/app/actions/master";
import { OperatorForm } from "@/components/OperatorForm";
import { Badge, Msg, one, Top, type SP } from "@/components/ui";

export const metadata = { title: "担当者" };

export default async function Operators({ searchParams }: { searchParams: SP }) {
  const s = await requireAdmin(), sp = await searchParams;
  const list = await db.operator.findMany({ orderBy: { createdAt: "asc" } });
  return (
    <>
      <Top title="担当者" lead="管理者はすべて、担当者は契約企業・問い合わせ・お知らせだけを使えます。" />
      <Msg ok={one(sp.ok)} error={one(sp.error)} />
      <div className="tbl" style={{ marginBottom: 16 }}><table><thead><tr><th>名前</th><th>メールアドレス</th><th>権限</th><th>状態</th><th>最後のログイン</th><th></th></tr></thead>
        <tbody>{list.map((u) => <tr key={u.id}><td><b>{u.name}</b></td><td>{u.email}</td><td><Badge tone={u.role === "ADMIN" ? "pri" : ""}>{u.role === "ADMIN" ? "管理者" : "担当者"}</Badge></td><td>{!u.active ? <Badge tone="ng">停止中</Badge> : u.mustChangePassword ? <Badge tone="warn">初回ログイン待ち</Badge> : <Badge tone="ok">利用中</Badge>}</td><td className="nw">{u.lastLoginAt ? `${ymd(u.lastLoginAt)} ${hm(u.lastLoginAt)}` : "-"}</td><td>{u.id !== s.uid && <form action={setOperatorActive.bind(null, u.id, !u.active)}><button className={`btn sm ${u.active ? "danger" : ""}`}>{u.active ? "停止" : "再開"}</button></form>}</td></tr>)}</tbody></table></div>
      <section className="card"><h2>担当者を追加</h2><OperatorForm /></section>
    </>
  );
}
