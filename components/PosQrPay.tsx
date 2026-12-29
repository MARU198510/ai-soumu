"use client";
import { useEffect, useRef, useState } from "react";
import { posPayCancel, posPayCheck, type PosPay } from "@/app/actions/payments";

type Start = Extract<PosPay, { ok: true }>;
/** レジ：お客さまのスマホで読み取るQRコードを出し、支払いが済むまで確認する */
export function PosQrPay({ start, onPaid, onCancel }: { start: Start; onPaid: (p: Start) => void; onCancel: (message?: string) => void }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const ended = useRef(false);
  const cb = useRef({ onPaid, onCancel });
  cb.current = { onPaid, onCancel };

  const handle = (r: PosPay) => {
    if (ended.current) return;
    if (!r.ok) { setNote(r.error); return; }
    setNote("");
    if (r.status === "PAID") { ended.current = true; cb.current.onPaid(r); }
    else if (r.status === "CLOSED") { ended.current = true; cb.current.onCancel("支払いの受付を終了しました"); }
  };

  useEffect(() => {
    let stop = false, timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try { const r = await posPayCheck(start.id); if (!stop) handle(r); } catch { if (!stop) setNote("支払いを確認できません。通信を確かめています…"); }
      if (!stop && !ended.current) timer = setTimeout(tick, 3000);
    };
    timer = setTimeout(tick, 3000);
    return () => { stop = true; clearTimeout(timer); };
  }, [start.id]);

  const cancel = async () => {
    setBusy(true);
    try { handle(await posPayCancel(start.id)); } catch { setNote("止められませんでした。もう一度押してください。"); }
    setBusy(false);
  };

  return (
    <div className="card done" style={{ maxWidth: 480, margin: "24px auto", textAlign: "center" }}>
      <h1>スマホでお支払いください</h1>
      <p style={{ margin: 0 }}>お客さまのスマホのカメラで、QRコードを読み取ってもらってください。</p>
      <div className="total" style={{ justifyContent: "center", gap: 12 }}>合計 <b>{"¥" + start.amount.toLocaleString("ja-JP")}</b></div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={start.qr} alt="お支払い用のQRコード" style={{ width: "min(280px,100%)", margin: "0 auto", display: "block" }} />
      <p className="mut" role="status" style={{ margin: 0 }}>{note || "お支払いを待っています…（自動で切り替わります）"}</p>
      <div className="actions" style={{ justifyContent: "center" }}><button className="btn" onClick={cancel} disabled={busy}>{busy ? "確認中…" : "やめて会計に戻る"}</button></div>
    </div>
  );
}
