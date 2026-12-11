import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { todayStr, ymd } from "@/lib/format";
import { leaveStatus } from "@/lib/hr-ops";
import { addLeaveForEmployee, decideLeave, grantLeave } from "@/app/actions/hr";
import { Badge, Msg, one, Top, type SP } from "@/components/ui";

export const metadata = { title: "有給休暇" };

export default async function Leave({ searchParams }: { searchParams: SP }) {
  const s = await requireAdmin();
  const sp = await searchParams;
  const emps = await db.employee.findMany({ where: { companyId: s.cid, active: true }, orderBy: { code: "asc" }, include: { leaveGrants: true, leaveRequests: { orderBy: { date: "desc" } } } });
  const pending = emps.flatMap((e) => e.leaveRequests.filter((r) => r.status === "申請中").map((r) => ({ ...r, name: e.name })));
  return (
    <>
      <Top title="有給休暇" lead="入社6か月で10日、以後1年ごとに付与（最大20日・2年で時効）。10日以上付与された人は、付与日から1年以内に5日の取得が必要です。">
        <form action={grantLeave}><button className="btn pri">付与日が来た分を付与する</button></form>
      </Top>
      <Msg ok={one(sp.ok)} error={one(sp.error)} />
      {pending.length > 0 && (
        <section className="card" style={{ marginBottom: 16 }}>
          <h2>承認待ちの申請（{pending.length}件）</h2>
          <ul className="list">{pending.map((r) => (
            <li key={r.id}><span><b>{r.name}</b>　{r.date}（{r.days === 1 ? "1日" : "半日"}）{r.reason && <span className="mut small">　{r.reason}</span>}</span>
              <span className="actions"><form action={decideLeave.bind(null, r.id, true)}><button className="btn pri sm">承認</button></form><form action={decideLeave.bind(null, r.id, false)}><button className="btn sm danger">却下</button></form></span></li>
          ))}</ul>
        </section>
      )}
      <div className="tbl">
        <table>
          <thead><tr><th>氏名</th><th>入社日</th><th>直近の付与</th><th className="r">残り</th><th>年5日の取得（期限）</th><th>取得した日</th></tr></thead>
          <tbody>{emps.map((e) => {
            const taken = e.leaveRequests.filter((r) => r.status === "承認");
            const st = leaveStatus(e.leaveGrants, taken);
            const last = st.grants[st.grants.length - 1];
            return (
              <tr key={e.id}>
                <td><b>{e.name}</b></td><td className="nw">{e.hiredOn ? ymd(e.hiredOn) : "未設定"}</td>
                <td className="nw">{last ? `${ymd(last.grantedOn)}・${last.days}日` : "-"}</td>
                <td className="r"><b>{st.remaining}日</b></td>
                <td>{st.duty ? <>{st.duty.ok ? <Badge tone="ok">達成</Badge> : <Badge tone={new Date() > new Date(st.duty.to.getTime() - 60 * 86400000) ? "ng" : "warn"}>あと{5 - st.duty.taken}日</Badge>} <span className="small mut">{st.duty.taken}日取得・{ymd(st.duty.to)}まで</span></> : <span className="mut small">対象外</span>}</td>
                <td className="small">{taken.slice(0, 6).map((t) => `${t.date.slice(5)}${t.days < 1 ? "(半)" : ""}`).join("、") || "-"}</td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>
      <section className="card" style={{ marginTop: 16, maxWidth: 760 }}>
        <h2>会社から有給休暇を登録（時季指定など）</h2>
        <form action={addLeaveForEmployee} className="inline">
          <label className="f">従業員<select name="employeeId">{emps.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
          <label className="f">日付<input name="date" type="date" defaultValue={todayStr()} /></label>
          <label className="f">日数<select name="days"><option value="1">1日</option><option value="0.5">半日</option></select></label>
          <button className="btn">登録</button>
        </form>
      </section>
    </>
  );
}
