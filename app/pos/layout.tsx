import Link from "next/link";
import { requirePos } from "@/lib/auth";

export const metadata = { title: "レジ" };

export default async function PosLayout({ children }: { children: React.ReactNode }) {
  const s = await requirePos();
  return (
    <div className="pos-shell">
      <header className="pos-head">
        <Link href="/pos" className="logo" style={{ padding: 0 }}><span>AI</span>AI総務 レジ</Link>
        <nav className="pos-links">
          {s.role === "ADMIN" && <Link href="/pos/sales">売上の集計</Link>}
          <Link href={s.role === "ADMIN" ? "/dashboard" : "/me"}>メニューに戻る</Link>
          <span className="mut small">担当：{s.name}</span>
        </nav>
      </header>
      <main className="pos-main">{children}</main>
    </div>
  );
}
