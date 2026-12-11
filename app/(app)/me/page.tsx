import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { hm, lastMonths, todayStr, yen } from "@/lib/format";
import { calcPay, overtimeMinutes } from "@/lib/payroll";
import { clockIn, clockOut } from "@/app/actions/hr";
import { Msg, one, Top, type SP } from "@/components/ui";

export const metadata = { title: "勤怠と給与" };

export default async function Me({ searchParams }: { searchParams: SP }) {
  const s = await requireUser();
  const sp = await searchParams;
  const u = await db.user.findUnique({ where: { id: s.uid } });
  const m = lastMonths(1)[0].key, today = todayStr();
  const e = u?.employeeId
    ? await db.employee.findUnique({ where: { id: u.employeeId }, include: { attendances: { where: { workDate: { startsWith: m } }, orderBy: { workDate: "desc" } }, payslips: { include: { run: true }, orderBy: { run: { yearMonth: "desc" } }, take: 6 } } })
    : null;
  if (!e) return (<><Top title="勤怠と給与" /><div className="card">このアカウントは従業員情報とつながっていません。会社の管理者に連絡してください。</div></>);
  const t = e.attendances.find((a) => a.workDate === today);
  const p = calcPay({ baseSalary: e.baseSalary, commute: e.commute, overtimeMinutes: overtimeMinutes(e.attendances) });
  const last = e.payslips[0];
  const rows: [string, number][] = last ? [["基本給", last.base], ["通勤手当", last.commute], ["残業手当", last.overtimePay], ["健康保険", -last.healthIns], ["厚生年金", -last.pension], ["雇用保険", -last.employmentIns], ["所得税", -last.incomeTax], ["住民税", -last.residentTax]] : [];
  return (
    <>
      <Top title={`${e.name}さん`} lead="自分の勤怠と給与だけが表示されます。">{u?.canUsePos && <a className="btn pri" href="/pos">レジを開く</a>}</Top>
      <Msg ok={one(sp.ok)} error={one(sp.error)} />
      <div className="grid">
        <section className="card" style={{ textAlign: "center" }}>
          <h2>今日（{today}）</h2>
          <div className="big">{t?.clockOut ? "退勤済み" : t?.clockIn ? "勤務中" : "まだ出勤していません"}</div>
          <p className="mut">出勤 {hm(t?.clockIn)}　／　退勤 {hm(t?.clockOut)}</p>
          <div style={{ display: "flex", gap: 12, justifyContent: "center" }}>
            <form action={clockIn}><button className="btn pri" style={{ minHeight: 60, minWidth: 140, fontSize: 18 }} disabled={!!t?.clockIn}>出勤</button></form>
            <form action={clockOut}><button className="btn" style={{ minHeight: 60, minWidth: 140, fontSize: 18 }} disabled={!t?.clockIn || !!t?.clockOut}>退勤</button></form>
          </div>
        </section>
        <section className="card">
          <h2>今月の見込み</h2>
          <p style={{ margin: 0 }}>出勤 <b>{e.attendances.filter((a) => a.clockIn).length}日</b>　手取り見込み <b>{yen(p.net)}</b></p>
          <h2 style={{ marginTop: 20 }}>{last ? `${last.run.yearMonth} の給与明細` : "給与明細"}</h2>
          {last ? (
            <table><tbody>
              {rows.map(([k, v]) => <tr key={k}><td>{k}</td><td className="r">{yen(v)}</td></tr>)}
              <tr><td><b>差引支給額</b></td><td className="r"><b>{yen(last.net)}</b></td></tr>
            </tbody></table>
          ) : <p className="mut">まだ明細はありません。</p>}
        </section>
      </div>
      <section className="card" style={{ marginTop: 16 }}>
        <h2>今月の勤怠</h2>
        <ul className="list">{e.attendances.map((a) => <li key={a.id}><span>{a.workDate}</span><span className="nw">{hm(a.clockIn)} 〜 {hm(a.clockOut)}</span></li>)}</ul>
        {!e.attendances.length && <p className="mut">まだ記録がありません。</p>}
      </section>
    </>
  );
}
