import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { hm, lastMonths, ymd, yen } from "@/lib/format";
import { hmm } from "@/lib/hr-data";
import { PrintButton } from "@/components/PrintButton";
import { one, Top, type SP } from "@/components/ui";

export const metadata = { title: "法定帳簿" };

export default async function Ledgers({ searchParams }: { searchParams: SP }) {
  const s = await requireAdmin();
  const sp = await searchParams;
  const kind = one(sp.k) || "roster";
  const emps = await db.employee.findMany({ where: { companyId: s.cid }, orderBy: { code: "asc" } });
  const eid = one(sp.e) || emps[0]?.id;
  const year = Number(one(sp.y)) || new Date().getFullYear();
  const month = one(sp.m) || lastMonths(1)[0].key;
  const T = [["roster", "労働者名簿"], ["wage", "賃金台帳"], ["attendance", "出勤簿"]];
  let body: React.ReactNode = null;
  if (kind === "roster") {
    body = <div className="tbl"><table><thead><tr><th>氏名</th><th>生年月日</th><th>性別</th><th>住所</th><th>業務の種類</th><th>雇入れ日</th><th>退職日</th></tr></thead>
      <tbody>{emps.map((e) => <tr key={e.id}><td>{e.name}</td><td>{e.birthDate ? ymd(e.birthDate) : ""}</td><td>{e.gender}</td><td>{e.address}</td><td>{[e.department, e.jobTitle].filter(Boolean).join("・")}</td><td>{e.hiredOn ? ymd(e.hiredOn) : ""}</td><td>{e.leftOn ? ymd(e.leftOn) : ""}</td></tr>)}</tbody></table></div>;
  } else if (kind === "wage" && eid) {
    const slips = await db.payslip.findMany({ where: { employeeId: eid, run: { yearMonth: { startsWith: String(year) } } }, include: { run: true }, orderBy: { run: { yearMonth: "asc" } } });
    const R: [string, (p: (typeof slips)[number]) => number | string][] = [["労働日数", (p) => p.workDays], ["時間外労働", (p) => hmm(p.overtimeMin)], ["深夜労働", (p) => hmm(p.lateNightMin)], ["休日労働", (p) => hmm(p.holidayMin)], ["基本給", (p) => p.base], ["手当", (p) => p.allowances], ["時間外等手当", (p) => p.overtimePay], ["通勤手当", (p) => p.commute], ["総支給", (p) => p.gross], ["健康保険", (p) => p.healthIns], ["介護保険", (p) => p.careIns], ["子ども・子育て支援金", (p) => p.childSupport], ["厚生年金", (p) => p.pension], ["雇用保険", (p) => p.employmentIns], ["所得税", (p) => p.incomeTax], ["住民税", (p) => p.residentTax], ["差引支給", (p) => p.net]];
    body = <div className="tbl"><table><thead><tr><th>項目</th>{slips.map((p) => <th key={p.id} className="r">{Number(p.run.yearMonth.slice(5))}月</th>)}</tr></thead>
      <tbody>{R.map(([k, f]) => <tr key={k}><td className="nw">{k}</td>{slips.map((p) => { const v = f(p); return <td key={p.id} className="r">{typeof v === "number" && k !== "労働日数" ? yen(v) : v}</td>; })}</tr>)}</tbody></table>{!slips.length && <div className="empty">この年の給与はありません。</div>}</div>;
  } else if (kind === "attendance" && eid) {
    const days = await db.attendance.findMany({ where: { employeeId: eid, workDate: { startsWith: month } }, orderBy: { workDate: "asc" } });
    body = <div className="tbl"><table><thead><tr><th>日付</th><th>出勤</th><th>退勤</th><th className="r">休憩</th></tr></thead><tbody>{days.map((d) => <tr key={d.id}><td>{d.workDate}</td><td>{hm(d.clockIn)}</td><td>{hm(d.clockOut)}</td><td className="r">{d.breakMin}分</td></tr>)}</tbody></table>{!days.length && <div className="empty">記録はありません。</div>}</div>;
  }
  return (
    <>
      <Top title="法定帳簿" lead="労働基準法で作成・保存が必要な帳簿です（保存期間は5年、当分のあいだ3年）。"><PrintButton /></Top>
      <nav className="tabs noprint">{T.map(([k, l]) => <Link key={k} href={`/hr/ledgers?k=${k}`} className={kind === k ? "on" : ""}>{l}</Link>)}</nav>
      {kind !== "roster" && (
        <form className="inline noprint" style={{ maxWidth: 640, marginBottom: 16 }}>
          <input type="hidden" name="k" value={kind} />
          <label className="f">従業員<select name="e" defaultValue={eid}>{emps.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
          {kind === "wage" ? <label className="f">年<input name="y" type="number" defaultValue={year} /></label> : <label className="f">月<input name="m" type="month" defaultValue={month} /></label>}
          <button className="btn">表示</button>
        </form>
      )}
      {body}
    </>
  );
}
