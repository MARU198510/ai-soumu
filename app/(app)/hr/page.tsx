import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { lastMonths, todayStr, ymd, yen } from "@/lib/format";
import { calcPay, overtimeMinutes } from "@/lib/payroll";
import { addEmployee, runPayroll } from "@/app/actions/hr";
import { Badge, Msg, one, Top, type SP } from "@/components/ui";

export const metadata = { title: "従業員・給与" };

export default async function HR({ searchParams }: { searchParams: SP }) {
  const s = await requireAdmin();
  const sp = await searchParams;
  const m = lastMonths(1)[0].key, today = todayStr();
  const [emps, runs] = await Promise.all([
    db.employee.findMany({ where: { companyId: s.cid, active: true }, orderBy: { code: "asc" }, include: { attendances: { where: { workDate: { startsWith: m } } }, user: true } }),
    db.payrollRun.findMany({ where: { companyId: s.cid }, orderBy: { yearMonth: "desc" }, include: { payslips: true }, take: 12 }),
  ]);
  const done = runs.some((r) => r.yearMonth === m);
  return (
    <>
      <Top title="従業員・給与" lead={`${m.replace("-", "年")}月の勤怠と、給与の見込みです。`} />
      <Msg ok={one(sp.ok)} error={one(sp.error)} />
      <div className="tbl">
        <table>
          <thead><tr><th>社員番号</th><th>氏名</th><th>部署</th><th>今日</th><th className="r">今月の出勤日数</th><th className="r">残業</th><th className="r">総支給（見込み）</th><th className="r">手取り（見込み）</th></tr></thead>
          <tbody>
            {emps.map((e) => {
              const ot = overtimeMinutes(e.attendances), p = calcPay({ baseSalary: e.baseSalary, commute: e.commute, overtimeMinutes: ot });
              const t = e.attendances.find((a) => a.workDate === today);
              return (
                <tr key={e.id}>
                  <td>{e.code}</td><td><b>{e.name}</b>{!e.user && <div className="small mut">アカウント未発行</div>}</td><td>{e.department}</td>
                  <td>{t?.clockOut ? <Badge>退勤済み</Badge> : t?.clockIn ? <Badge tone="ok">勤務中</Badge> : <Badge tone="warn">未出勤</Badge>}</td>
                  <td className="r">{e.attendances.filter((a) => a.clockIn).length}日</td>
                  <td className="r">{Math.floor(ot / 60)}時間{ot % 60}分</td>
                  <td className="r">{yen(p.gross)}</td><td className="r"><b>{yen(p.net)}</b></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!emps.length && <div className="empty">まだ従業員がいません。</div>}
      </div>
      <p className="small mut">保険料と税額はフェーズ1の概算です（料率は lib/payroll.ts で一元管理）。正式な料率表・税額表への置き換えは次の段階で行います。</p>
      <div className="grid" style={{ marginTop: 16 }}>
        <section className="card">
          <h2>給与の確定</h2>
          {done ? <p><Badge tone="ok">{m} は確定済み</Badge></p> : (
            <form action={runPayroll} className="form">
              <input type="hidden" name="ym" value={m} />
              <label className="f">支給日<input type="date" name="payDate" defaultValue={today} /></label>
              <div><button className="btn pri">{m} の給与を確定する</button></div>
              <p className="small mut" style={{ margin: 0 }}>確定すると全員の給与明細と、給与手当・預り金・現金預金の仕訳ができます。</p>
            </form>
          )}
          <h2 style={{ marginTop: 20 }}>これまでの給与</h2>
          <ul className="list">{runs.map((r) => <li key={r.id}><span>{r.yearMonth}（{r.payslips.length}人）</span><span className="nw">総支給 {yen(r.payslips.reduce((a, p) => a + p.gross, 0))}</span></li>)}</ul>
          {!runs.length && <p className="mut">まだありません。</p>}
        </section>
        <section className="card">
          <h2>従業員を追加</h2>
          <form action={addEmployee} className="form">
            <div className="cols">
              <label className="f"><span className="req">社員番号</span><input name="code" required /></label>
              <label className="f"><span className="req">氏名</span><input name="name" required /></label>
            </div>
            <div className="cols">
              <label className="f">部署<input name="department" /></label>
              <label className="f">入社日<input name="hiredOn" type="date" /></label>
            </div>
            <div className="cols">
              <label className="f"><span className="req">基本給（月額）</span><input name="baseSalary" type="number" min={1} required /></label>
              <label className="f">通勤手当（月額）<input name="commute" type="number" min={0} defaultValue={0} /></label>
            </div>
            <div><button className="btn pri">追加する</button></div>
          </form>
        </section>
      </div>
      <p className="small mut">最終更新：{ymd(new Date())}</p>
    </>
  );
}
