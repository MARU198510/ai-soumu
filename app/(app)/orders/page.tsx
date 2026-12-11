import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { calcTotals, ymd, yen } from "@/lib/format";
import { cancelOrder, confirm } from "@/app/actions/sales";
import { Msg, one, Status, Top, type SP } from "@/components/ui";

export const metadata = { title: "受注" };

export default async function Orders({ searchParams }: { searchParams: SP }) {
  const s = await requireAdmin();
  const sp = await searchParams;
  const orders = await db.order.findMany({ where: { companyId: s.cid }, include: { customer: true, lines: true, invoice: true }, orderBy: [{ orderDate: "desc" }, { number: "desc" }], take: 200 });
  return (
    <>
      <Top title="受注" lead="「確定」を押すと、在庫の引き当てと請求書の下書き作成が自動で行われます。">
        <Link className="btn pri" href="/orders/new">受注を登録</Link>
      </Top>
      <Msg ok={one(sp.ok)} error={one(sp.error)} />
      <div className="tbl">
        <table>
          <thead><tr><th>受注番号</th><th>受注日</th><th>顧客</th><th>内容</th><th className="r">金額（税抜）</th><th>状態</th><th></th></tr></thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.id}>
                <td className="nw">{o.number}</td><td className="nw">{ymd(o.orderDate)}</td>
                <td><Link href={`/customers/${o.customerId}`}>{o.customer.name}</Link></td>
                <td className="small">{o.lines.map((l) => `${l.description}×${l.qty}`).join("、")}</td>
                <td className="r">{yen(calcTotals(o.lines).subtotal)}</td>
                <td><Status s={o.status} /></td>
                <td className="nw">
                  {o.status === "RECEIVED" && (
                    <div className="actions">
                      <form action={confirm.bind(null, o.id)}><button className="btn pri sm">確定</button></form>
                      <form action={cancelOrder.bind(null, o.id)}><button className="btn sm danger">取消</button></form>
                    </div>
                  )}
                  {o.invoice && <Link href={`/invoices/${o.invoice.id}`}>請求書 {o.invoice.number}</Link>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!orders.length && <div className="empty">まだ受注がありません。</div>}
      </div>
    </>
  );
}
