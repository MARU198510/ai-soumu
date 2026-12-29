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
  truck: "M3 6h11v10H3zM14 10h4l3 3v3h-7M7 19a2 2 0 1 0 0-.01M17 19a2 2 0 1 0 0-.01",
  factory: "M3 21V10l6 3V10l6 3V6h6v15zM7 17h2M12 17h2M17 17h2",
  check: "M9 4h6v3H9zM6 5H5v16h14V5h-1M8 13l3 3 5-6",
  register: "M4 10h16v10H4zM7 4h10v6H7zM8 14h2M12 14h2M16 14h0M8 17h8",
  trend: "M3 17l6-6 4 4 8-8M15 7h6v6",
  chart: "M4 20V10M10 20V4M16 20v-7M2 20h20",
  spark: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  bank: "M3 10l9-6 9 6M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 21h18",
  card: "M3 6h18v12H3zM3 10h18M7 15h4",
  phone: "M7 2h10v20H7zM11 19h2M10 8h4M10 11h4",
  gear: "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1",
};

type Item = { href: string; label: string; icon: string; group?: string };
export const ADMIN_NAV: Item[] = [
  { href: "/dashboard", label: "ホーム", icon: "home" },
  { href: "/ai", label: "AIアシスタント", icon: "spark" },
  { href: "/customers", label: "顧客", icon: "people", group: "営業" },
  { href: "/orders", label: "受注", icon: "cart", group: "営業" },
  { href: "/invoices", label: "請求書", icon: "doc", group: "営業" },
  { href: "/inventory", label: "在庫", icon: "box", group: "在庫" },
  { href: "/inventory/plan", label: "在庫の最適化", icon: "trend", group: "在庫" },
  { href: "/purchasing", label: "発注", icon: "truck", group: "在庫" },
  { href: "/suppliers", label: "仕入先", icon: "factory", group: "在庫" },
  { href: "/stocktake", label: "棚卸", icon: "check", group: "在庫" },
  { href: "/pos", label: "レジ", icon: "register", group: "店舗" },
  { href: "/pos/sales", label: "レジ売上", icon: "chart", group: "店舗" },
  { href: "/settings/smaregi", label: "スマレジ連携", icon: "link", group: "店舗" },
  { href: "/accounting", label: "会計", icon: "book", group: "経理" },
  { href: "/bank", label: "銀行明細", icon: "bank", group: "経理" },
  { href: "/cards", label: "カード明細", icon: "card", group: "経理" },
  { href: "/payments", label: "オンライン決済", icon: "phone", group: "経理" },
  { href: "/forecast", label: "売上・資金繰り予測", icon: "trend", group: "経理" },
  { href: "/hr", label: "人事・給与", icon: "badge", group: "人事" },
  { href: "/me", label: "自分の勤怠", icon: "clock", group: "人事" },
  { href: "/admin/users", label: "アカウント", icon: "key", group: "管理" },
  { href: "/admin/audit", label: "操作の記録", icon: "list", group: "管理" },
  { href: "/settings", label: "会社の設定", icon: "gear", group: "管理" },
];
export const EMP_NAV: Item[] = [{ href: "/me", label: "勤怠と給与", icon: "clock" }];

export function Nav({ role, pos }: { role: "ADMIN" | "EMPLOYEE"; pos?: boolean }) {
  const path = usePathname();
  const items = role === "ADMIN" ? ADMIN_NAV : pos ? [...EMP_NAV, { href: "/pos", label: "レジ", icon: "register" }] : EMP_NAV;
  let g: string | undefined;
  return (
    <nav className="nav" aria-label="メニュー">
      {items.map((it) => {
        const head = it.group && it.group !== g ? <div className="nav-g" key={"g" + it.group}>{it.group}</div> : null;
        g = it.group;
        const on = path === it.href || (path.startsWith(it.href + "/") && !items.some((x) => x.href !== it.href && x.href.startsWith(it.href) && path.startsWith(x.href)));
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
