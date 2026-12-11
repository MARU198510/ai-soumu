"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
const T = [["/ai", "AIに質問・登録"], ["/ai/read", "請求書の読み取り"], ["/ai/mail", "メール文面の作成"]];
export function AiTabs() {
  const p = usePathname();
  return <nav className="tabs">{T.map(([h, l]) => <Link key={h} href={h} className={p === h ? "on" : ""}>{l}</Link>)}</nav>;
}
