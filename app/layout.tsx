import "./globals.css";
import type { Metadata } from "next";

export const metadata: Metadata = { title: { default: "AI総務", template: "%s | AI総務" }, description: "中小企業の総務・経理・営業をひとつにまとめる業務システム" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ja">
      <body>{children}</body>
    </html>
  );
}
