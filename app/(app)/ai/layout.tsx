import { requireAdmin } from "@/lib/auth";
import { aiSetupMessage, aiStatus } from "@/lib/ai";
import { AiTabs } from "@/components/AiTabs";

export default async function AiLayout({ children }: { children: React.ReactNode }) {
  await requireAdmin();
  const st = await aiStatus();
  return (
    <>
      <AiTabs />
      {!st.enabled && <div className="alert warn" role="status">{aiSetupMessage(st)}</div>}
      {st.provider === "ollama" && st.state.ok && (
        <p className="small mut">このPCの中で動く無料のAI（{st.state.model}）を使っています。入力した内容は外部に送られません。答えが出るまで数十秒から数分かかることがあります。</p>
      )}
      {children}
    </>
  );
}
