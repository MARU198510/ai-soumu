"use client";
import { useMemo, useState } from "react";

type C = { id: string; name: string; contact: string | null; email: string | null };
type I = { number: string; customerId: string; total: number; unpaid: number; issueDate: string; dueDate: string; overdue: boolean };
const PURPOSES = ["お支払いのお願い（入金の確認）", "請求書送付のご案内", "ご注文へのお礼", "お見積りのご案内", "納期遅れのお詫び", "打ち合わせ日程のご相談", "その他"];

export function MailDrafter({ enabled, customers, invoices }: { enabled: boolean; customers: C[]; invoices: I[] }) {
  const [purpose, setPurpose] = useState(PURPOSES[0]);
  const [tone, setTone] = useState("丁寧");
  const [cid, setCid] = useState("");
  const [inv, setInv] = useState("");
  const [facts, setFacts] = useState("");
  const [request, setRequest] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [out, setOut] = useState<{ subject: string; body: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const c = customers.find((x) => x.id === cid);
  const invs = useMemo(() => invoices.filter((i) => i.customerId === cid), [invoices, cid]);

  function pickInvoice(no: string) {
    setInv(no);
    const i = invoices.find((x) => x.number === no);
    if (i) setFacts(`請求書番号: ${i.number}\n発行日: ${i.issueDate}\nお支払期限: ${i.dueDate}${i.overdue ? "（期限を過ぎています）" : ""}\nご請求額（税込）: ${i.total.toLocaleString()}円\n未入金額: ${i.unpaid.toLocaleString()}円`);
  }
  async function go() {
    setBusy(true); setErr(""); setOut(null); setCopied(false);
    const to = c ? `${c.name}${c.contact ? ` ${c.contact}様` : " ご担当者様"}` : "";
    try {
      const res = await fetch("/api/ai/mail", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ purpose, tone, to, facts, request }) });
      const j = await res.json().catch(() => ({ error: "通信に失敗しました。" }));
      if (res.ok) setOut(j); else setErr(j.error ?? "作れませんでした。");
    } catch { setErr("通信に失敗しました。"); } finally { setBusy(false); }
  }
  const mailto = out && c?.email ? `mailto:${c.email}?subject=${encodeURIComponent(out.subject)}&body=${encodeURIComponent(out.body)}` : "";

  return (
    <div className="grid">
      <section className="card">
        <h2>1. 何のメールか選ぶ</h2>
        <div className="form">
          <label className="f">目的<select value={purpose} onChange={(e) => setPurpose(e.target.value)}>{PURPOSES.map((p) => <option key={p}>{p}</option>)}</select></label>
          <label className="f">文体<select value={tone} onChange={(e) => setTone(e.target.value)}><option>丁寧</option><option>とても丁寧（目上・初めての相手）</option><option>やわらかめ（付き合いの長い相手）</option></select></label>
          <label className="f">宛先の顧客<select value={cid} onChange={(e) => { setCid(e.target.value); setInv(""); }}><option value="">選ばない</option>{customers.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
          {cid && invs.length > 0 && (
            <label className="f">関係する請求書<small>選ぶと金額や期限を下の欄に入れます</small>
              <select value={inv} onChange={(e) => pickInvoice(e.target.value)}><option value="">選ばない</option>{invs.map((i) => <option key={i.number} value={i.number}>{i.number}（未入金 {i.unpaid.toLocaleString()}円{i.overdue ? "・期限切れ" : ""}）</option>)}</select>
            </label>
          )}
          <label className="f">メールに入れる事実<small>金額・日付・番号など。AIはここに書いたことだけを使います</small><textarea value={facts} onChange={(e) => setFacts(e.target.value)} rows={5} /></label>
          <label className="f">その他の要望<small>例：「来週中にお電話する旨を添えて」</small><textarea value={request} onChange={(e) => setRequest(e.target.value)} rows={2} /></label>
          <button className="btn pri" onClick={go} disabled={!enabled || busy}>{busy ? "作っています…" : "文面を作る"}</button>
        </div>
      </section>
      <section className="card">
        <h2>2. 文面を確かめて使う</h2>
        {err && <div className="alert ng" role="alert">{err}</div>}
        {!out ? <p className="mut">ここに件名と本文ができます。送る前に必ず読み直してください。【 】の部分は手で埋めてください。</p> : (
          <div className="form">
            <label className="f">件名<input value={out.subject} onChange={(e) => setOut({ ...out, subject: e.target.value })} /></label>
            <label className="f">本文<textarea value={out.body} onChange={(e) => setOut({ ...out, body: e.target.value })} rows={16} /></label>
            <div className="actions">
              <button className="btn pri" onClick={async () => { await navigator.clipboard.writeText(`件名：${out.subject}\n\n${out.body}`); setCopied(true); }}>{copied ? "コピーしました" : "件名と本文をコピー"}</button>
              {mailto && <a className="btn" href={mailto}>メールソフトで開く</a>}
              <button className="btn" onClick={go} disabled={busy}>作り直す</button>
            </div>
            <p className="small mut" style={{ margin: 0 }}>このシステムからは送信しません。メールソフトで送ってください。</p>
          </div>
        )}
      </section>
    </div>
  );
}
