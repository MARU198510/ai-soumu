"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const I: Record<string, string> = {
  home: "M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  people: "M16 11a4 4 0 1 0-8 0M4 21a8 8 0 0 1 16 0M12 7a3 3 0 1 0 0-.01",
  cart: "M3 4h2l2.4 11h11L21 8H7M9 20a1 1 0 1 0 0-.01M18 20a1 1 0 1 0 0-.01",
  doc: "M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h7",
  box: "M3 7l9-4 9 4-9 4zM3 7v10l9 4 9-4V7M12 11v10",
  book: "M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 19V5M9 7h6",
  badge: "M4 6h16v13H4zM9 11a2 2 0 1 0 0-.01M6 17a3 3 0 0 1 6 0M14 10h4M14 14h4",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2",
  key: "M15 7a4 4 0 1 1-3.9 5H3v3h3v-3M12 12",
  list: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
  out: "M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10",
};

type Item = { href: string; label: string; icon: string; group?: string };
export const ADMIN_NAV: Item[] = [
  { href: "/dashboard", label: "ホーム", icon: "home" },
  { href: "/customers", label: "顧客", icon: "people", group: "営業" },
  { href: "/orders", label: "受注", icon: "cart", group: "営業" },
  { href: "/invoices", label: "請求書", icon: "doc", group: "営業" },
  { href: "/inventory", label: "在庫", icon: "box", group: "在庫" },
  { href: "/accounting", label: "会計", icon: "book", group: "経理" },
  { href: "/hr", label: "従業員・給与", icon: "badge", group: "人事" },
  { href: "/me", label: "自分の勤怠", icon: "clock", group: "人事" },
  { href: "/admin/users", label: "アカウント", icon: "key", group: "管理" },
  { href: "/admin/audit", label: "操作の記録", icon: "list", group: "管理" },
];
export const EMP_NAV: Item[] = [{ href: "/me", label: "勤怠と給与", icon: "clock" }];

export function Nav({ role }: { role: "ADMIN" | "EMPLOYEE" }) {
  const path = usePathname();
  const items = role === "ADMIN" ? ADMIN_NAV : EMP_NAV;
  let g: string | undefined;
  return (
    <nav className="nav" aria-label="メニュー">
      {items.map((it) => {
        const head = it.group && it.group !== g ? <div className="nav-g" key={"g" + it.group}>{it.group}</div> : null;
        g = it.group;
        const on = path === it.href || path.startsWith(it.href + "/");
        return [
          head,
          <Link key={it.href} href={it.href} className={on ? "on" : ""} aria-current={on ? "page" : undefined}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={I[it.icon]} /></svg>
            {it.label}
          </Link>,
        ];
      })}
    </nav>
  );
}
