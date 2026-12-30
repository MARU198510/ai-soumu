import Link from "next/link";
import { requireOp } from "@/lib/auth";
import { Nav } from "@/components/Nav";
import { logout } from "@/app/actions/auth";

export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  const s = await requireOp();
  return (
    <div className="shell">
      <aside className="side">
        <Link href="/" className="logo"><span>AI</span>運営管理</Link>
        <div className="co">AI総務<br />{s.name}（{s.role === "ADMIN" ? "管理者" : "担当者"}）</div>
        <Nav admin={s.role === "ADMIN"} />
        <div style={{ padding: "16px 4px 0", display: "grid", gap: 8 }}>
          <Link className="btn sm" href="/change-password">パスワードの変更</Link>
          <form action={logout}><button className="btn sm" style={{ width: "100%" }}>ログアウト</button></form>
        </div>
      </aside>
      <main className="main">{children}</main>
    </div>
  );
}
