import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { ymd, yen } from "@/lib/format";
import { fixedWage } from "@/lib/payroll";
import { healthGrade } from "@/lib/rates";
import { one, Top, type SP } from "@/components/ui";

export const metadata = { title: "社会保険" };

export default async function Insurance({ searchParams }: { searchParams: SP }) {
  const s = await requireAdmin();
  const year = Number(one((await searchParams).y)) || new Date().getFullYear();
  const months = [`${year}-04`, `${year}-05`, `${year}-06`];
  const emps = await db.employee.findMany({ where: { companyId: s.cid }, orderBy: { code: "asc" }, include: { payslips: { include: { run: true }, where: { run: { yearMonth: { in: months } } } } } });
  const rows = emps.filter((e) => e.socialIns).map((e) => {
    const valid = e.payslips.filter((p) => p.workDays >= 17);
    const avg = valid.length ? Math.floor(valid.reduce((a, p) => a + p.gross, 0) / valid.length) : 0;
    const cur = e.stdMonthly ?? healthGrade(fixedWage(e)).std;
    const next = avg ? healthGrade(avg) : null;
    return { e, valid, avg, cur, next };
  });
  return (
    <>
      <Top title="社会保険の手続き" lead="届出の作成に使うデータです。電子申請や届書の作成は、この内容をもとに行ってください。">
        <Link className="btn" href={`/hr/insurance?y=${year - 1}`}>{year - 1}年</Link>
        <Link className="btn" href={`/hr/insurance?y=${year + 1}`}>{year + 1}年</Link>
      </Top>
      <section className="card" style={{ marginBottom: 16 }}>
        <h2>算定基礎届（{year}年4〜6月の報酬）</h2>
        <p className="small mut">支払基礎日数17日以上の月の報酬（通勤手当を含む総支給）の平均から、9月からの標準報酬月額を求めます。</p>
        <div className="tbl"><table>
          <thead><tr><th>氏名</th>{months.map((m) => <th key={m} className="r">{Number(m.slice(5))}月</th>)}<th className="r">平均</th><th className="r">今の標準報酬</th><th className="r">新しい標準報酬</th></tr></thead>
          <tbody>{rows.map(({ e, avg, cur, next }) => (
            <tr key={e.id}><td>{e.name}</td>{months.map((m) => { const p = e.payslips.find((x) => x.run.yearMonth === m); return <td key={m} className="r">{p ? `${yen(p.gross)}（${p.workDays}日）` : "-"}</td>; })}
              <td className="r">{avg ? yen(avg) : "-"}</td><td className="r">{yen(cur)}</td><td className="r">{next ? <b>{yen(next.std)}（{next.grade}級）</b> : "給与データなし"}</td></tr>
          ))}</tbody>
        </table></div>
      </section>
      <section className="card">
        <h2>資格の取得・喪失</h2>
        <p className="small mut">入社日・退職日を入れると一覧に出ます。取得届は入社から5日以内、喪失届は退職の翌日から5日以内に提出します。</p>
        <div className="tbl"><table>
          <thead><tr><th>氏名</th><th>手続き</th><th>日付</th><th>提出期限</th><th className="r">標準報酬月額</th><th>生年月日</th></tr></thead>
          <tbody>{emps.flatMap((e) => [
            e.hiredOn && <tr key={e.id + "in"}><td>{e.name}</td><td>資格取得届</td><td>{ymd(e.hiredOn)}</td><td>{ymd(new Date(e.hiredOn.getTime() + 5 * 86400000))}</td><td className="r">{yen(e.stdMonthly ?? healthGrade(fixedWage(e)).std)}</td><td>{e.birthDate ? ymd(e.birthDate) : "未入力"}</td></tr>,
            e.leftOn && <tr key={e.id + "out"}><td>{e.name}</td><td>資格喪失届</td><td>{ymd(new Date(e.leftOn.getTime() + 86400000))}（喪失日）</td><td>{ymd(new Date(e.leftOn.getTime() + 6 * 86400000))}</td><td></td><td></td></tr>,
          ]).filter(Boolean)}</tbody>
        </table></div>
      </section>
    </>
  );
}
