import { aiEnabled } from "@/lib/ai";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { isPastDue, ymd } from "@/lib/format";
import { Top } from "@/components/ui";
import { MailDrafter } from "@/components/MailDrafter";

export const metadata = { title: "メール文面の作成" };

export default async function MailPage() {
  const s = await requireAdmin();
  const now = new Date();
  const [customers, invoices] = await Promise.all([
    db.customer.findMany({ where: { companyId: s.cid }, orderBy: { name: "asc" }, select: { id: true, name: true, contact: true, email: true } }),
    db.invoice.findMany({ where: { companyId: s.cid, status: { in: ["ISSUED", "PARTIAL"] } }, orderBy: { dueDate: "asc" } }),
  ]);
  return (
    <>
      <Top title="メール文面の作成" lead="取引先へのメールの下書きをAIが作ります。請求書を選ぶと、金額や期限を正しく入れられます。" />
      <MailDrafter enabled={await aiEnabled()} customers={customers}
        invoices={invoices.map((i) => ({ number: i.number, customerId: i.customerId, total: i.total, unpaid: i.total - i.paid, issueDate: ymd(i.issueDate), dueDate: ymd(i.dueDate), overdue: isPastDue(i.dueDate, now) }))} />
    </>
  );
}
