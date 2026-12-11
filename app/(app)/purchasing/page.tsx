import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { ymd, yen } from "@/lib/format";
import { autoReorder } from "@/app/actions/purchasing";
import { PoStatus } from "@/components/PoStatus";
import { Msg, one, Top, type SP } from "@/components/ui";

export const metadata = { title: "発注" };

export default async function Purchasing({ searchParams }: { searchParams: SP }) {
  const s = await requireAdmin();
  const sp = await searchParams;
  const pos = await db.purchaseOrder.findMany({ where: { companyId: s.cid }, include: { supplier: true, warehouse: true, lines: true }, orderBy: [{ createdAt: "desc" }], take: 200 });
  const ap = pos.reduce((a, p) => a + p.receivedAmount - p.paidAmount, 0);
  const now = new Date();
  return (
    <>
      <Top title="発注" lead={`仕入先への発注と入荷を管理します。仕入先への未払い：${yen(ap)}`}>
        <form action={autoReorder}><button className="btn pri">在庫不足の商品を自動で発注書に</button></form>
        <Link className="btn" href="/purchasing/new">発注書を作る</Link>
        <Link className="btn" href="/suppliers">仕入先</Link>
      </Top>
      <Msg ok={one(sp.ok)} error={one(sp.error)} />
      <div className="tbl">
        <table>
          <thead><tr><th>発注番号</th><th>発注日</th><th>入荷予定</th><th>仕入先</th><th>納品先</th><th className="r">金額（税抜）</th><th>状態</th><th className="r">未払い</th></tr></thead>
          <tbody>
            {pos.map((p) => {
              const late = (p.status === "ORDERED" || p.status === "PARTIAL") && p.expectedDate && p.expectedDate < now;
              return (
                <tr key={p.id}>
                  <td className="nw"><Link href={`/purchasing/${p.id}`}><b>{p.number}</b></Link></td>
                  <td className="nw">{ymd(p.orderDate)}</td>
                  <td className="nw">{p.expectedDate ? ymd(p.expectedDate) : "-"}{late && <span className="badge ng" style={{ marginLeft: 6 }}>遅れ</span>}</td>
                  <td>{p.supplier.name}</td><td>{p.warehouse.name}</td>
                  <td className="r">{yen(p.lines.reduce((a, l) => a + l.qty * l.unitCost, 0))}</td>
                  <td><PoStatus s={p.status} /></td>
                  <td className="r">{p.receivedAmount - p.paidAmount ? yen(p.receivedAmount - p.paidAmount) : "-"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!pos.length && <div className="empty">まだ発注書がありません。</div>}
      </div>
    </>
  );
}
