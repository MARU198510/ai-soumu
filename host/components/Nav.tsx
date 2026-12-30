"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

type Item = { href: string; label: string; group?: string; admin?: boolean };
const NAV: Item[] = [
  { href: "/", label: "ホーム" },
  { href: "/tenants", label: "契約企業", group: "お客さま" },
  { href: "/tickets", label: "問い合わせ", group: "お客さま" },
  { href: "/notices", label: "お知らせ", group: "お客さま" },
  { href: "/billing", label: "料金の請求", group: "料金", admin: true },
  { href: "/plans", label: "プランと料金", group: "料金", admin: true },
  { href: "/releases", label: "版の配布", group: "運営", admin: true },
  { href: "/admin/operators", label: "担当者", group: "運営", admin: true },
  { href: "/admin/audit", label: "操作の記録", group: "運営", admin: true },
  { href: "/settings", label: "設定", group: "運営", admin: true },
];

export function Nav({ admin }: { admin: boolean }) {
  const path = usePathname();
  let g: string | undefined;
  return (
    <nav className="nav" aria-label="メニュー">
      {NAV.filter((i) => admin || !i.admin).map((i) => {
        const head = i.group && i.group !== g ? <div className="nav-g" key={i.group}>{i.group}</div> : null;
        g = i.group;
        const on = i.href === "/" ? path === "/" : path.startsWith(i.href);
        return [head, <Link key={i.href} href={i.href} className={on ? "on" : ""} aria-current={on ? "page" : undefined}>{i.label}</Link>];
      })}
    </nav>
  );
}
