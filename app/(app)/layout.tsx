import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { Nav } from "@/components/Nav";
import { ADMIN_NAV, EMP_NAV } from "@/lib/nav";
import { logout } from "@/app/actions/auth";
import { getLicense, hiddenMenus, licenseBanner } from "@/lib/license";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const s = await requireUser();
  const [c, u] = await Promise.all([
    db.company.findUnique({ where: { id: s.cid }, select: { name: true } }),
    db.user.findUnique({ where: { id: s.uid }, select: { canUsePos: true } }),
  ]);
  const lic = await getLicense();
  const banner = s.role === "ADMIN" ? await licenseBanner() : null;
  return (
    <div className="shell">
      <aside className="side">
        <Link href="/" className="logo"><span>AI</span>AI総務</Link>
        <div className="co">{c?.name}<br />{s.name}（{s.role === "ADMIN" ? "会社アカウント" : "従業員"}）</div>
        <Nav role={s.role} pos={u?.canUsePos} hidden={hiddenMenus(lic, [...ADMIN_NAV, ...EMP_NAV].map((i) => i.href))} />
        <form action={logout} style={{ padding: "16px 4px 0" }}>
          <button className="btn sm" style={{ width: "100%" }}>ログアウト</button>
        </form>
      </aside>
      <main className="main">{banner && <div className={`alert ${banner.tone} noprint`}>{banner.text} <Link href="/license">くわしく見る</Link></div>}{children}</main>
    </div>
  );
}
