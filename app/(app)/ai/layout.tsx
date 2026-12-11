import { requireAdmin } from "@/lib/auth";
import { aiEnabled } from "@/lib/ai";
import { AiTabs } from "@/components/AiTabs";

export default async function AiLayout({ children }: { children: React.ReactNode }) {
  await requireAdmin();
  return (
    <>
      <AiTabs />
      {!aiEnabled() && (
        <div className="alert warn" role="status">
          AI機能はまだ使えません。サーバーの環境変数 <code>ANTHROPIC_API_KEY</code> にAnthropicのAPIキーを設定すると使えるようになります（設定方法はREADMEを参照）。
        </div>
      )}
      {children}
    </>
  );
}
