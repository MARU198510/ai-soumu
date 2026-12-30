import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOp } from "@/lib/auth";
import { db } from "@/lib/db";
import { hm, ymd } from "@/lib/format";
import { addTicketNote } from "@/app/actions/service";
import { Badge, Msg, one, TICKET_LABEL, Top, type SP } from "@/components/ui";

export const metadata = { title: "問い合わせ" };

export default async function TicketPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  await requireOp();
  const { id } = await params, sp = await searchParams;
  const t = await db.ticket.findUnique({ where: { id }, include: { tenant: true, notes: { orderBy: { createdAt: "asc" } } } });
  if (!t) notFound();
  return (
    <>
      <Top title={t.title} lead={`${t.channel}・${ymd(t.createdAt)} 受付`}><Badge tone={TICKET_LABEL[t.status][1]}>{TICKET_LABEL[t.status][0]}</Badge></Top>
      <Msg ok={one(sp.ok)} error={one(sp.error)} />
      <p><Link href={`/tenants/${t.tenantId}`}>{t.tenant.name}</Link>{t.tenant.phone && `　電話 ${t.tenant.phone}`}{t.tenant.email && `　${t.tenant.email}`}</p>
      <div className="stack" style={{ maxWidth: 760 }}>
        {t.notes.map((n) => <section className="card" key={n.id}><div className="small mut">{n.author}・{ymd(n.createdAt)} {hm(n.createdAt)}</div><div className="pre">{n.body}</div></section>)}
        <form action={addTicketNote.bind(null, id)} className="card form">
          <label className="f">対応の内容<textarea name="body" /></label>
          <label className="f">状態<select name="status" defaultValue={t.status === "OPEN" ? "DOING" : t.status}><option value="OPEN">未対応</option><option value="DOING">対応中</option><option value="DONE">完了</option></select></label>
          <div><button className="btn pri">記録する</button></div>
        </form>
      </div>
    </>
  );
}
