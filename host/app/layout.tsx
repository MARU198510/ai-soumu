import "./globals.css";
import type { Metadata } from "next";

export const metadata: Metadata = { title: { default: "AI総務 運営管理", template: "%s | AI総務 運営管理" }, robots: { index: false, follow: false } };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="ja"><body>{children}</body></html>;
}
