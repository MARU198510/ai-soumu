"use client";
import { useState } from "react";

type Note = { summary: string; points: { tone: "good" | "caution" | "risk"; text: string }[]; actions: string[] };
const TONE = { good: "よい点", caution: "注意", risk: "要対応" };

/** 予測の数字をAIに読み解いてもらう */
export function ForecastAi({ enabled, query }: { enabled: boolean; query: string }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [note, setNote] = useState<Note | null>(null);
  async function go() {
    setBusy(true); setErr(""); setNote(null);
    try {
      const res = await fetch("/api/ai/forecast", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ query }) });
      const j = await res.json().catch(() => ({ error: "通信に失敗しました。" }));
      if (res.ok) setNote(j); else setErr(j.error ?? "解説を作れませんでした。");
    } catch { setErr("通信に失敗しました。"); } finally { setBusy(false); }
  }
  return (
    <section className="card">
      <div className="top" style={{ marginBottom: 8 }}>
        <div><h2 style={{ margin: 0 }}>AIの解説</h2><p className="small mut" style={{ margin: 0 }}>上の予測（「もしも」の条件を含む）をAIが読み解き、気づいた点と打ち手をまとめます。</p></div>
        <div className="actions"><button className="btn pri" onClick={go} disabled={!enabled || busy}>{busy ? "読み解いています…" : note ? "もう一度" : "AIに解説してもらう"}</button></div>
      </div>
      {!enabled && <div className="alert warn" role="status" style={{ marginBottom: 0 }}>AIの解説を使うには、サーバーの環境変数 <code>ANTHROPIC_API_KEY</code> を設定してください。予測そのものはAIなしで使えます。</div>}
      {err && <div className="alert ng" role="alert" style={{ marginBottom: 0 }}>{err}</div>}
      {note && (
        <div aria-live="polite">
          <p style={{ marginTop: 0 }}>{note.summary}</p>
          <ul className="ai-points">{note.points.map((p, i) => <li key={i} className={p.tone}><b>{TONE[p.tone]}：</b>{p.text}</li>)}</ul>
          <h3 style={{ fontSize: 16, margin: "0 0 6px" }}>今からできること</h3>
          <ol style={{ margin: 0, paddingLeft: 22 }}>{note.actions.map((x, i) => <li key={i}>{x}</li>)}</ol>
          <p className="small mut" style={{ marginBottom: 0 }}>AIの解説は参考です。大事な判断の前には、税理士や金融機関にもご相談ください。</p>
        </div>
      )}
    </section>
  );
}
