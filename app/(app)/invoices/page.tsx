import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { parseYmd, todayStr, ymd, yen } from "@/lib/format";
import { invoiceDisplayStatus } from "@/lib/ops";
import { one, Status, Top, type SP } from "@/components/ui";

export const metadata = { title: "請求書" };

const FILTERS = [["", "すべて"], ["DRAFT", "下書き"], ["UNPAID", "未入金"], ["OVERDUE", "期限切れ"], ["PAID", "入金済み"]] as const;

export default async function Invoices({ searchParams }: { searchParams: SP }) {
  const s = await requireAdmin();
  const f = one((await searchParams).f);
  const now = new Date();
  const where =
    f === "DRAFT" ? { status: "DRAFT" as const } :
    f === "PAID" ? { status: "PAID" as const } :
    f === "UNPAID" ? { status: { in: ["ISSUED" as const, "PARTIAL" as const] } } :
    f === "OVERDUE" ? { status: { in: ["ISSUED" as const, "PARTIAL" as const] }, dueDate: { lt: parseYmd(todayStr()) } } : {};
  const list = await db.invoice.findMany({ where: { companyId: s.cid, ...where }, include: { customer: true }, orderBy: [{ issueDate: "desc" }, { number: "desc" }], take: 300 });
  const sum = list.reduce((a, i) => a + i.total - i.paid, 0);
  return (
    <>
      <Top title="請求書" lead="請求書は受注を確定すると自動で作られます。発行すると売上の仕訳、入金を登録すると消込の仕訳ができます。" />
      <nav className="tabs">{FILTERS.map(([k, l]) => <Link key={k} href={k ? `/invoices?f=${k}` : "/invoices"} className={f === k ? "on" : ""}>{l}</Link>)}</nav>
      {(f === "UNPAID" || f === "OVERDUE") && <p><b>残額の合計：{yen(sum)}</b></p>}
      <div className="tbl">
        <table>
          <thead><tr><th>請求番号</th><th>発行日</th><th>支払期日</th><th>顧客</th><th className="r">請求額（税込）</th><th className="r">残額</th><th>状態</th></tr></thead>
          <tbody>
            {list.map((i) => (
              <tr key={i.id}>
                <td className="nw"><Link href={`/invoices/${i.id}`}><b>{i.number}</b></Link></td>
                <td className="nw">{ymd(i.issueDate)}</td><td className="nw">{ymd(i.dueDate)}</td>
                <td>{i.customer.name}</td>
                <td className="r">{yen(i.total)}</td><td className="r">{yen(i.total - i.paid)}</td>
                <td><Status s={invoiceDisplayStatus(i, now)} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        {!list.length && <div className="empty">該当する請求書はありません。</div>}
      </div>
    </>
  );
}
