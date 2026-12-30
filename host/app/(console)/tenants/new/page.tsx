import { requireOp } from "@/lib/auth";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/setting";
import { createTenant } from "@/app/actions/tenants";
import { TenantFields } from "@/components/TenantFields";
import { Msg, one, Top, type SP } from "@/components/ui";

export const metadata = { title: "契約企業を登録" };

export default async function NewTenant({ searchParams }: { searchParams: SP }) {
  await requireOp();
  const sp = await searchParams;
  const [plans, st] = await Promise.all([db.plan.findMany({ orderBy: { sort: "asc" } }), getSetting()]);
  return (
    <>
      <Top title="契約企業を登録" lead={`登録すると${st.trialDays}日間のお試しとして始まります。`} />
      <Msg error={one(sp.error)} />
      <form action={createTenant} className="card form">
        <TenantFields />
        <label className="f">プラン<small>お試しは、すべての機能を使えるいちばん上のプランをおすすめします</small>
          <select name="planId" defaultValue={plans.at(-1)?.id}>{plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <div><button className="btn pri">登録する</button></div>
      </form>
    </>
  );
}
