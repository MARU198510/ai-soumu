import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { hm, lastMonths, todayStr, ymd, yen } from "@/lib/format";
import { calcMonthly, summarize } from "@/lib/payroll";
import { companyPay, hmm, openNightShift } from "@/lib/hr-data";
import { leaveStatus } from "@/lib/hr-ops";
import { clockIn, clockOut, requestLeave } from "@/app/actions/hr";
import { Badge, Msg, one, Top, type SP } from "@/components/ui";

export const metadata = { title: "勤怠と給与" };

export default async function Me({ searchParams }: { searchParams: SP }) {
  const s = await requireUser();
  const sp = await searchParams;
  const u = await db.user.findUnique({ where: { id: s.uid } });
  const m = lastMonths(1)[0].key, today = todayStr();
  const e = u?.employeeId
    ? await db.employee.findUnique({ where: { id: u.employeeId }, include: {
        attendances: { where: { workDate: { startsWith: m } }, orderBy: { workDate: "desc" } },
        payslips: { include: { run: true }, orderBy: { run: { yearMonth: "desc" } }, take: 12 },
        bonusSlips: { include: { run: true }, orderBy: { run: { paidOn: "desc" } } },
        leaveGrants: true, leaveRequests: { orderBy: { date: "desc" } }, yearEnd: { where: { finalizedAt: { not: null } }, orderBy: { year: "desc" } },
      } })
    : null;
  if (!e) return (<><Top title="勤怠と給与" /><div className="card">このアカウントは従業員情報とつながっていません。会社の管理者に連絡してください。</div></>);
  const { cp } = await companyPay(s.cid);
  const t = e.attendances.find((a) => a.workDate === today);
  const night = await openNightShift(e.id);
  const att = summarize(e.attendances);
  const p = calcMonthly(e, m, cp, att);
  const lv = leaveStatus(e.leaveGrants, e.leaveRequests.filter((r) => r.status === "承認"));
  return (
    <>
      <Top title={`${e.name}さん`} lead="自分の勤怠・給与・有給休暇だけが表示されます。">{u?.canUsePos && <a className="btn pri" href="/pos">レジを開く</a>}</Top>
      <Msg ok={one(sp.ok)} error={one(sp.error)} />
      <div className="grid">
        <section className="card" style={{ textAlign: "center" }}>
          <h2>今日（{today}）</h2>
          <div className="big">{t?.clockOut ? "退勤済み" : t?.clockIn ? "勤務中" : night ? "勤務中（昨日から）" : "まだ出勤していません"}</div>
          <p className="mut">出勤 {hm((t?.clockIn ? t : night)?.clockIn)}　／　退勤 {hm(t?.clockOut)}</p>
          <div style={{ display: "flex", gap: 12, justifyContent: "center" }}>
            <form action={clockIn}><button className="btn pri" style={{ minHeight: 60, minWidth: 140, fontSize: 18 }} disabled={!!t?.clockIn}>出勤</button></form>
            <form action={clockOut}><button className="btn" style={{ minHeight: 60, minWidth: 140, fontSize: 18 }} disabled={!night && (!t?.clockIn || !!t?.clockOut)}>退勤</button></form>
          </div>
        </section>
        <section className="card">
          <h2>今月の見込み</h2>
          <table><tbody>
            <tr><td>出勤日数</td><td className="r">{att.workDays}日</td></tr>
            <tr><td>時間外／深夜／休日</td><td className="r">{hmm(att.overtimeMin)}／{hmm(att.lateNightMin)}／{hmm(att.holidayMin)}</td></tr>
            <tr><td>総支給（見込み）</td><td className="r">{yen(p.gross)}</td></tr>
            <tr><td><b>手取り（見込み）</b></td><td className="r"><b>{yen(p.net)}</b></td></tr>
          </tbody></table>
        </section>
        <section className="card">
          <h2>有給休暇　残り <span style={{ fontSize: 26 }}>{lv.remaining}日</span></h2>
          {lv.duty && <p className="small">年5日の取得：{lv.duty.taken}日取得済み（{ymd(lv.duty.to)}まで）{lv.duty.ok ? <Badge tone="ok">達成</Badge> : <Badge tone="warn">あと{5 - lv.duty.taken}日</Badge>}</p>}
          <form action={requestLeave} className="inline">
            <label className="f">日付<input name="date" type="date" defaultValue={today} required /></label>
            <label className="f">日数<select name="days"><option value="1">1日</option><option value="0.5">半日</option></select></label>
            <button className="btn pri">申請</button>
          </form>
          <ul className="list" style={{ marginTop: 8 }}>{e.leaveRequests.slice(0, 5).map((r) => <li key={r.id}><span>{r.date}（{r.days === 1 ? "1日" : "半日"}）</span><Badge tone={r.status === "承認" ? "ok" : r.status === "却下" ? "ng" : "warn"}>{r.status}</Badge></li>)}</ul>
        </section>
        <section className="card">
          <h2>給与明細</h2>
          <ul className="list">{e.payslips.map((x) => <li key={x.id}><Link href={`/hr/payslip/${x.id}`}>{x.run.yearMonth.replace("-", "年")}月分</Link><span>{yen(x.net)}</span></li>)}</ul>
          {!e.payslips.length && <p className="mut">まだありません。</p>}
          {e.bonusSlips.length > 0 && <><h2 style={{ marginTop: 16 }}>賞与</h2><ul className="list">{e.bonusSlips.map((b) => <li key={b.id}><span>{b.run.name}（{ymd(b.run.paidOn)}）</span><span>{yen(b.net)}</span></li>)}</ul></>}
          {e.yearEnd.length > 0 && <><h2 style={{ marginTop: 16 }}>源泉徴収票</h2><ul className="list">{e.yearEnd.map((y) => <li key={y.id}><Link href={`/hr/withholding/${y.id}`}>{y.year}年分</Link><span>{y.difference >= 0 ? `還付 ${yen(y.difference)}` : `徴収 ${yen(-y.difference)}`}</span></li>)}</ul></>}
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
