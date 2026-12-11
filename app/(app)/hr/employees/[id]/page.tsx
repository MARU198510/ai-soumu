import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { ymd, yen } from "@/lib/format";
import { fixedWage } from "@/lib/payroll";
import { healthGrade } from "@/lib/rates";
import { leaveStatus } from "@/lib/hr-ops";
import { updateEmployee } from "@/app/actions/hr";
import { Msg, one, Top, type SP } from "@/components/ui";

const d = (x?: Date | null) => (x ? ymd(x) : "");

export default async function EmployeePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const s = await requireAdmin();
  const { id } = await params;
  const sp = await searchParams;
  const e = await db.employee.findFirst({ where: { id, companyId: s.cid }, include: { payslips: { include: { run: true }, orderBy: { run: { yearMonth: "desc" } }, take: 12 }, bonusSlips: { include: { run: true } }, leaveGrants: true, leaveRequests: { where: { status: "承認" } } } });
  if (!e) notFound();
  const auto = healthGrade(fixedWage(e));
  const lv = leaveStatus(e.leaveGrants, e.leaveRequests);
  const N = (name: keyof typeof e, label: string, hint?: string) => <label className="f">{label}{hint && <small>{hint}</small>}<input name={name} type="number" min={0} defaultValue={String(e[name] ?? 0)} /></label>;
  return (
    <>
      <Top title={e.name} lead={`${e.code}・${e.department ?? ""}　有給の残り ${lv.remaining}日`}><Link className="btn" href="/hr">一覧に戻る</Link></Top>
      <Msg ok={one(sp.ok)} error={one(sp.error)} />
      <form action={updateEmployee.bind(null, e.id)} className="card form" style={{ maxWidth: 900 }}>
        <h2>基本情報</h2>
        <div className="cols">
          <label className="f"><span className="req">氏名</span><input name="name" defaultValue={e.name} required /></label>
          <label className="f">部署<input name="department" defaultValue={e.department ?? ""} /></label>
          <label className="f">役職・職種<input name="jobTitle" defaultValue={e.jobTitle ?? ""} /></label>
        </div>
        <div className="cols">
          <label className="f">生年月日<small>介護保険（40〜64歳）の判定に使います</small><input name="birthDate" type="date" defaultValue={d(e.birthDate)} /></label>
          <label className="f">性別<select name="gender" defaultValue={e.gender ?? ""}><option value="">-</option><option>男性</option><option>女性</option><option>その他</option></select></label>
          <label className="f">入社日<input name="hiredOn" type="date" defaultValue={d(e.hiredOn)} /></label>
          <label className="f">退職日<input name="leftOn" type="date" defaultValue={d(e.leftOn)} /></label>
        </div>
        <label className="f">住所<input name="address" defaultValue={e.address ?? ""} /></label>
        <div className="cols">
          <label className="f">緊急連絡先<input name="emergencyContact" defaultValue={e.emergencyContact ?? ""} /></label>
          <label className="f">給与の振込口座<input name="bankAccount" defaultValue={e.bankAccount ?? ""} placeholder="銀行・支店・種別・口座番号" /></label>
        </div>
        <h2 style={{ marginTop: 8 }}>給与</h2>
        <div className="cols">
          <label className="f"><span className="req">基本給</span><input name="baseSalary" type="number" min={1} defaultValue={e.baseSalary} required /></label>
          {N("commute", "通勤手当", "月15万円まで非課税")}
          {N("positionAllowance", "役職手当")}
          {N("housingAllowance", "住宅手当", "割増賃金の基礎から除く")}
          {N("familyAllowance", "家族手当", "割増賃金の基礎から除く")}
          {N("fixedOvertimePay", "固定残業代", "超えた分は追加で支給")}
        </div>
        <div className="cols">
          {N("dependents", "扶養親族等の数", "源泉控除対象の配偶者を含む")}
          {N("residentTaxMonthly", "住民税（月額）", "特別徴収の通知書の金額")}
          <label className="f">標準報酬月額<small>空欄なら固定的賃金から自動（今は {yen(auto.std)}・{auto.grade}級）</small><input name="stdMonthly" type="number" min={0} defaultValue={e.stdMonthly ?? ""} /></label>
        </div>
        <div style={{ display: "flex", gap: 24, flexWrap: "wrap" }}>
          <label style={{ display: "flex", gap: 8, alignItems: "center" }}><input type="checkbox" name="socialIns" defaultChecked={e.socialIns} style={{ width: 22, minHeight: 22 }} />健康保険・厚生年金に加入</label>
          <label style={{ display: "flex", gap: 8, alignItems: "center" }}><input type="checkbox" name="employmentInsured" defaultChecked={e.employmentInsured} style={{ width: 22, minHeight: 22 }} />雇用保険に加入</label>
        </div>
        <div><button className="btn pri">保存する</button></div>
      </form>
      <div className="grid" style={{ marginTop: 16 }}>
        <section className="card"><h2>給与明細</h2><ul className="list">{e.payslips.map((p) => <li key={p.id}><Link href={`/hr/payslip/${p.id}`}>{p.run.yearMonth}</Link><span>{yen(p.net)}</span></li>)}</ul>{!e.payslips.length && <p className="mut">まだありません。</p>}</section>
        <section className="card"><h2>賞与</h2><ul className="list">{e.bonusSlips.map((b) => <li key={b.id}><span>{b.run.name}（{ymd(b.run.paidOn)}）</span><span>{yen(b.net)}</span></li>)}</ul>{!e.bonusSlips.length && <p className="mut">まだありません。</p>}</section>
      </div>
    </>
  );
}
