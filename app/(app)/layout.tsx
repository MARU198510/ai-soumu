import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { Nav } from "@/components/Nav";
import { logout } from "@/app/actions/auth";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const s = await requireUser();
  const c = await db.company.findUnique({ where: { id: s.cid }, select: { name: true } });
  return (
    <div className="shell">
      <aside className="side">
        <Link href="/" className="logo"><span>AI</span>AI総務</Link>
        <div className="co">{c?.name}<br />{s.name}（{s.role === "ADMIN" ? "会社アカウント" : "従業員"}）</div>
        <Nav role={s.role} />
        <form action={logout} style={{ padding: "16px 4px 0" }}>
          <button className="btn sm" style={{ width: "100%" }}>ログアウト</button>
        </form>
      </aside>
      <main className="main">{children}</main>
    </div>
  );
}
