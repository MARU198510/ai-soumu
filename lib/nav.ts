/** メニューの定義（画面とライセンスの確認の両方で使う） */
export type Item = { href: string; label: string; icon: string; group?: string };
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
  { href: "/license", label: "ライセンス", icon: "badge", group: "管理" },
];
export const EMP_NAV: Item[] = [{ href: "/me", label: "勤怠と給与", icon: "clock" }];
