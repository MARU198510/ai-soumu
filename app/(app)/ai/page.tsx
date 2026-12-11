import { aiEnabled } from "@/lib/ai";
import { Top } from "@/components/ui";
import { AiChat } from "@/components/AiChat";

export const metadata = { title: "AIアシスタント" };

export default function AiPage() {
  return (
    <>
      <Top title="AIアシスタント" lead="質問すると、会社のデータを調べて答えます。" />
      <AiChat enabled={aiEnabled()} />
    </>
  );
}
