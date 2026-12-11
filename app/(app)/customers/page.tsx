import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { yen } from "@/lib/format";
import { one, Top, type SP } from "@/components/ui";

export const metadata = { title: "顧客" };

export default async function Customers({ searchParams }: { searchParams: SP }) {
  const s = await requireAdmin();
  const q = one((await searchParams).q).trim();
  const list = await db.customer.findMany({
    where: { companyId: s.cid, ...(q ? { OR: ["name", "contact", "industry", "phone"].map((k) => ({ [k]: { contains: q, mode: "insensitive" as const } })) } : {}) },
    include: { invoices: { where: { status: { in: ["ISSUED", "PARTIAL", "PAID"] } }, select: { subtotal: true, total: true, paid: true } } },
    orderBy: { name: "asc" },
  });
  return (
    <>
      <Top title="顧客" lead="会社名をクリックすると、取引の履歴をまとめて見られます。">
        <Link className="btn pri" href="/customers/new">顧客を追加</Link>
        <a className="btn" href="/customers/export">CSVで書き出す</a>
      </Top>
      <form className="inline" style={{ marginBottom: 16, maxWidth: 520 }}>
        <input name="q" defaultValue={q} placeholder="会社名・担当者・業種・電話番号で探す" aria-label="検索" />
        <button className="btn">探す</button>
      </form>
      <div className="tbl">
        <table>
          <thead><tr><th>会社名</th><th>担当者</th><th>業種</th><th>電話番号</th><th className="r">売上の合計（税抜）</th><th className="r">未入金</th></tr></thead>
          <tbody>
            {list.map((c) => {
              const sales = c.invoices.reduce((a, i) => a + i.subtotal, 0), due = c.invoices.reduce((a, i) => a + i.total - i.paid, 0);
              return (
                <tr key={c.id}>
                  <td><Link href={`/customers/${c.id}`}><b>{c.name}</b></Link></td>
                  <td>{c.contact}</td><td>{c.industry}</td><td className="nw">{c.phone}</td>
                  <td className="r">{yen(sales)}</td><td className="r">{due ? <b className="down">{yen(due)}</b> : yen(0)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!list.length && <div className="empty">{q ? `「${q}」に当てはまる顧客はいません。` : "まだ顧客がいません。「顧客を追加」から登録してください。"}</div>}
      </div>
    </>
  );
}
