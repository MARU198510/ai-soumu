import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { hm, ymd } from "@/lib/format";
import { issueAccount } from "@/app/actions/hr";
import { setUserActive } from "@/app/actions/users";
import { setPosAllowed } from "@/app/actions/pos";
import { AdminForm } from "@/components/AdminForm";
import { getLicense } from "@/lib/license";
import { Badge, Msg, one, Top, type SP } from "@/components/ui";

export const metadata = { title: "アカウント" };

export default async function Users({ searchParams }: { searchParams: SP }) {
  const s = await requireAdmin();
  const sp = await searchParams;
  const [users, emps] = await Promise.all([
    db.user.findMany({ where: { companyId: s.cid }, orderBy: [{ role: "asc" }, { createdAt: "asc" }] }),
    db.employee.findMany({ where: { companyId: s.cid, active: true, user: null }, orderBy: { code: "asc" } }),
  ]);
  const max = (await getLicense()).data?.limits.admins ?? null, admins = users.filter((u) => u.role === "ADMIN" && u.active).length;
  return (
    <>
      <Top title="アカウント" lead="会社アカウント（管理者）はすべての機能を、従業員アカウントは自分の勤怠と給与だけを使えます。" />
      <Msg ok={one(sp.ok)} error={one(sp.error)} />
      <div className="tbl">
        <table>
          <thead><tr><th>名前</th><th>メールアドレス</th><th>権限</th><th>レジ</th><th>状態</th><th>最終ログイン</th><th></th></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td><b>{u.name}</b></td><td>{u.email}</td>
                <td>{u.role === "ADMIN" ? <Badge tone="pri">会社アカウント</Badge> : <Badge>従業員</Badge>}</td>
                <td>{u.role === "ADMIN" ? <span className="mut small">利用可</span> : <form action={setPosAllowed.bind(null, u.id, !u.canUsePos)}><button className={`btn sm ${u.canUsePos ? "" : ""}`}>{u.canUsePos ? "許可を外す" : "レジを許可"}</button></form>}{u.role !== "ADMIN" && u.canUsePos && <div className="small" style={{ color: "var(--ok)" }}>利用中</div>}</td>
                <td>{!u.active ? <Badge tone="ng">停止中</Badge> : u.mustChangePassword ? <Badge tone="warn">初回ログイン待ち</Badge> : <Badge tone="ok">利用中</Badge>}</td>
                <td className="nw">{u.lastLoginAt ? `${ymd(u.lastLoginAt)} ${hm(u.lastLoginAt)}` : "-"}</td>
                <td>{u.id !== s.uid && <form action={setUserActive.bind(null, u.id, !u.active)}><button className={`btn sm ${u.active ? "danger" : ""}`}>{u.active ? "停止" : "再開"}</button></form>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <section className="card" style={{ marginTop: 16, maxWidth: 720 }}>
        <h2>管理者を追加（会社アカウント）</h2>
        {max !== null && <p className="small mut" style={{ marginTop: 0 }}>今 {admins}名／ご契約のプランでは {max}名まで</p>}
        <AdminForm />
      </section>
      <section className="card" style={{ marginTop: 16, maxWidth: 720 }}>
        <h2>従業員アカウントを発行</h2>
        {emps.length ? (
          <form action={issueAccount} className="form">
            <div className="cols">
              <label className="f"><span className="req">従業員</span><select name="employeeId" required>{emps.map((e) => <option key={e.id} value={e.id}>{e.code} {e.name}</option>)}</select></label>
              <label className="f"><span className="req">メールアドレス</span><input name="email" type="email" required /></label>
            </div>
            <div><button className="btn pri">発行する</button></div>
            <p className="small mut" style={{ margin: 0 }}>仮パスワードが画面に表示されます。本人に伝えてください。はじめてのログインで変更が求められます。</p>
          </form>
        ) : <p className="mut">アカウント未発行の従業員はいません。</p>}
      </section>
    </>
  );
}
