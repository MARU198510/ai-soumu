"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

type Turn = { role: "user" | "assistant"; text: string; links?: { label: string; href: string }[]; error?: boolean };

const EXAMPLES = [
  "今月の売上を前月と比べて教えて",
  "入金が遅れている請求書は？",
  "在庫が少ない商品と仕入先を一覧にして",
  "最新の給与の総額と残業の多い人は？",
  "直近6か月の利益はいくら？",
  "売上が2割減ったら資金繰りは大丈夫？",
  "株式会社みらい建設（担当 佐藤様、建設業）を顧客に登録して",
];

/** 簡単なMarkdown（表・箇条書き・太字）を表示する */
function Md({ text }: { text: string }) {
  const blocks: React.ReactNode[] = [];
  const lines = text.split("\n");
  const inline = (s: string, k: number) =>
    s.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.startsWith("**") && p.endsWith("**") ? <b key={`${k}-${i}`}>{p.slice(2, -2)}</b> : p));
  for (let i = 0; i < lines.length; ) {
    const l = lines[i];
    if (l.trim().startsWith("|")) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        const cells = lines[i].trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
        if (!cells.every((c) => /^:?-{2,}:?$/.test(c))) rows.push(cells);
        i++;
      }
      const [h, ...body] = rows;
      const num = (c: string) => /^[-¥\d,.%円万件人時間+\s]+$/.test(c) && /\d/.test(c);
      blocks.push(
        <div className="tbl" key={i}><table>
          <thead><tr>{h.map((c, j) => <th key={j}>{inline(c, j)}</th>)}</tr></thead>
          <tbody>{body.map((r, ri) => <tr key={ri}>{r.map((c, j) => <td key={j} className={num(c) ? "r" : ""}>{inline(c, j)}</td>)}</tr>)}</tbody>
        </table></div>,
      );
    } else if (/^\s*[-・*]\s+/.test(l)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-・*]\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*[-・*]\s+/, ""));
      blocks.push(<ul key={i}>{items.map((t, j) => <li key={j}>{inline(t, j)}</li>)}</ul>);
    } else if (l.trim()) {
      blocks.push(<p key={i}>{inline(l.replace(/^#+\s*/, ""), i)}</p>);
      i++;
    } else i++;
  }
  return <>{blocks}</>;
}

export function AiChat({ enabled }: { enabled: boolean }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight, behavior: "smooth" }); }, [turns, busy]);

  async function send(text: string) {
    const t = text.trim();
    if (!t || busy) return;
    const next: Turn[] = [...turns, { role: "user", text: t }];
    setTurns(next); setQ(""); setBusy(true);
    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ messages: next.filter((m) => !m.error).map(({ role, text }) => ({ role, text })) }),
      });
      const j = await res.json().catch(() => ({ error: "通信に失敗しました。" }));
      setTurns([...next, res.ok ? { role: "assistant", text: j.text, links: j.links } : { role: "assistant", text: j.error ?? "エラーが起きました。", error: true }]);
    } catch {
      setTurns([...next, { role: "assistant", text: "通信に失敗しました。", error: true }]);
    } finally { setBusy(false); }
  }

  return (
    <>
      <div className="chat" ref={box} aria-live="polite">
        {turns.length === 0 && (
          <div>
            <p style={{ marginTop: 0 }}>会社のデータについて、ふだんの言葉で聞いてください。売上・入金・顧客・在庫・給与・損益を調べて答えます。顧客の登録や対応履歴の記録もできます。</p>
            <div className="chips">{EXAMPLES.map((e) => <button key={e} className="chip" onClick={() => send(e)} disabled={!enabled}>{e}</button>)}</div>
          </div>
        )}
        {turns.map((t, i) => (
          <div key={i} className={`bub ${t.role === "user" ? "u" : t.error ? "e" : "a"}`}>
            {t.role === "user" || t.error ? t.text : <Md text={t.text} />}
            {t.links?.length ? <div className="actions" style={{ marginTop: 8 }}>{t.links.map((l) => <Link key={l.href} className="btn sm" href={l.href}>{l.label}</Link>)}</div> : null}
          </div>
        ))}
        {busy && <div className="bub a dots" />}
      </div>
      <form className="ask" onSubmit={(e) => { e.preventDefault(); send(q); }}>
        <label htmlFor="q" className="sr" style={{ position: "absolute", left: -9999 }}>質問</label>
        <textarea id="q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="例：先月いちばん売上が多かった顧客は？"
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(q); } }} disabled={!enabled} />
        <button className="btn pri" disabled={!enabled || busy || !q.trim()}>送信</button>
        {turns.length > 0 && <button type="button" className="btn" onClick={() => setTurns([])} disabled={busy}>新しい会話</button>}
      </form>
      <p className="small mut">Enterで送信、Shift+Enterで改行。AIの答えは間違えることがあります。大事な数字は各画面でも確かめてください。</p>
    </>
  );
}
