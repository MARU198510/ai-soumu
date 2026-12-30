import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { lastMonths, todayStr, yen } from "@/lib/format";
import { calcMonthly, employedIn, overtimeAlert, summarize } from "@/lib/payroll";
import { companyPay, hmm } from "@/lib/hr-data";
import { addEmployee, runPayroll } from "@/app/actions/hr";
import { Badge, Msg, one, Top, type SP } from "@/components/ui";

export const metadata = { title: "従業員・給与" };

export default async function HR({ searchParams }: { searchParams: SP }) {
  const s = await requireAdmin();
  const sp = await searchParams;
  const m = lastMonths(1)[0].key, today = todayStr();
  const { co, cp } = await companyPay(s.cid);
  const [emps, runs] = await Promise.all([
    db.employee.findMany({ where: { companyId: s.cid, active: true }, orderBy: { code: "asc" }, include: { attendances: { where: { workDate: { startsWith: m } } }, user: true } }),
    db.payrollRun.findMany({ where: { companyId: s.cid }, orderBy: { yearMonth: "desc" }, include: { payslips: { include: { employee: true } } }, take: 12 }),
  ]);
  const done = runs.some((r) => r.yearMonth === m);
  const rows = emps.filter((e) => employedIn(e, m)).map((e) => { const a = summarize(e.attendances); return { e, a, p: calcMonthly(e, m, cp, a), alert: overtimeAlert(a.overtimeMin, a.holidayMin) }; });
  const alerts = rows.filter((r) => r.alert);
  return (
    <>
      <Top title="従業員・給与" lead={`${m.replace("-", "年")}月の勤怠と給与の見込みです（健康保険：${co.kenpoPref} ${Number(co.healthRate)}%）。`}>
        <Link className="btn" href="/settings">料率の設定</Link>
      </Top>
      <Msg ok={one(sp.ok)} error={one(sp.error)} />
      {alerts.map((r) => <div key={r.e.id} className={`alert ${r.alert!.level === "ng" ? "ng" : ""}`} style={r.alert!.level === "warn" ? { background: "var(--warn-l)", color: "var(--warn)" } : undefined}>{r.e.name}さん：時間外・休日労働が{r.alert!.text}</div>)}
      <div className="tbl">
        <table>
          <thead><tr><th>氏名</th><th>今日</th><th className="r">出勤</th><th className="r">時間外</th><th className="r">深夜</th><th className="r">休日</th><th className="r">標準報酬</th><th className="r">総支給</th><th className="r">控除</th><th className="r">差引支給</th></tr></thead>
          <tbody>
            {rows.map(({ e, a, p }) => {
              const t = e.attendances.find((x) => x.workDate === today);
              return (
                <tr key={e.id}>
                  <td><Link href={`/hr/employees/${e.id}`}><b>{e.name}</b></Link><div className="small mut">{e.code}・{e.department}{!e.user && "・アカウント未発行"}</div></td>
                  <td>{t?.clockOut ? <Badge>退勤済み</Badge> : t?.clockIn ? <Badge tone="ok">勤務中</Badge> : <Badge tone="warn">未出勤</Badge>}</td>
                  <td className="r">{a.workDays}日</td><td className="r">{hmm(a.overtimeMin)}</td><td className="r">{hmm(a.lateNightMin)}</td><td className="r">{hmm(a.holidayMin)}</td>
                  <td className="r">{yen(p.stdMonthly)}</td><td className="r">{yen(p.gross)}</td><td className="r">{yen(p.deductions)}</td><td className="r"><b>{yen(p.net)}</b></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!rows.length && <div className="empty">まだ従業員がいません。</div>}
      </div>
      <p className="small mut">社会保険料は標準報酬月額×料率（50銭以下切り捨て）、源泉所得税は令和8年分の月額表（電子計算機の特例）で計算しています。時間外は1日8時間超、休日は日曜日の労働です。</p>
      <div className="grid" style={{ marginTop: 16 }}>
        <section className="card">
          <h2>給与の確定</h2>
          {done ? <p><Badge tone="ok">{m} は確定済み</Badge></p> : (
            <form action={runPayroll} className="form">
              <input type="hidden" name="ym" value={m} />
              <label className="f">支給日<input type="date" name="payDate" defaultValue={`${m}-${String(co.payDay).padStart(2, "0")}`} /></label>
              <div><button className="btn pri">{m} の給与を確定する</button></div>
              <p className="small mut" style={{ margin: 0 }}>全員の給与明細と、給与・預り金・会社負担の社会保険料の仕訳ができます。</p>
            </form>
          )}
          <h2 style={{ marginTop: 20 }}>給与明細</h2>
          {runs.map((r) => (
            <details key={r.id} style={{ borderBottom: "1px solid var(--line)", padding: "8px 0" }}>
              <summary style={{ cursor: "pointer" }}>{r.yearMonth}（{r.payslips.length}人・総支給 {yen(r.payslips.reduce((a, p) => a + p.gross, 0))}）</summary>
              <ul className="list">{r.payslips.map((p) => <li key={p.id}><Link href={`/hr/payslip/${p.id}`}>{p.employee.name}</Link><span className="nw">{yen(p.net)}</span></li>)}</ul>
            </details>
          ))}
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
            <p className="small mut" style={{ margin: 0 }}>生年月日・手当・扶養人数・住民税などは、追加したあと従業員の画面で入力します。</p>
          </form>
        </section>
      </div>
    </>
  );
}
