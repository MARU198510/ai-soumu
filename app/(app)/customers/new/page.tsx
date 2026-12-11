import { requireAdmin } from "@/lib/auth";
import { createCustomer } from "@/app/actions/customers";
import { CustomerFields } from "@/components/CustomerFields";
import { Msg, one, Top, type SP } from "@/components/ui";

export const metadata = { title: "顧客を追加" };

export default async function NewCustomer({ searchParams }: { searchParams: SP }) {
  await requireAdmin();
  const sp = await searchParams;
  return (
    <>
      <Top title="顧客を追加" />
      <Msg error={one(sp.error)} />
      <form action={createCustomer} className="card form">
        <CustomerFields />
        <div><button className="btn pri">追加する</button></div>
      </form>
    </>
  );
}
