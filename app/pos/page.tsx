import { requirePos } from "@/lib/auth";
import { db } from "@/lib/db";
import { saleRate, taxIncluded } from "@/lib/tax";
import { activeGateway } from "@/lib/pay/ops";
import { Register } from "@/components/Register";

export const dynamic = "force-dynamic";

export default async function PosPage() {
  const s = await requirePos();
  const [prods, whs, gateway] = await Promise.all([
    db.product.findMany({ where: { companyId: s.cid }, orderBy: { code: "asc" }, include: { levels: true } }),
    db.warehouse.findMany({ where: { companyId: s.cid }, orderBy: [{ isDefault: "asc" }, { createdAt: "asc" }] }), // 店舗（標準倉庫以外）を先に
    activeGateway(s.cid),
  ]);
  return (
    <Register
      online={!!gateway}
      warehouses={whs.map((w) => ({ id: w.id, name: w.name }))}
      products={prods.map((p) => ({ id: p.id, code: p.code, name: p.name, price: taxIncluded(p.unitPrice, p.taxRate), priceIn: taxIncluded(p.unitPrice, saleRate(p.taxRate, true)), taxRate: p.taxRate, stock: Object.fromEntries(p.levels.map((l) => [l.warehouseId, l.qty])) }))}
    />
  );
}
