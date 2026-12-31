"use client";
import { useState } from "react";
import { registerReadInvoice } from "@/app/actions/ai";
import { prepareForLocalAi } from "@/components/prepareInvoice";

type Read = {
  vendor: string; registration_number: string; invoice_number: string; issue_date: string; due_date: string;
  subtotal: number; tax: number; total: number; subtotal_reduced?: number; tax_reduced?: number; account_code: string; notes: string;
  lines: { description: string; quantity: number; unit_price: number; amount: number }[];
};

export function InvoiceReader({ enabled, local, accounts }: { enabled: boolean; local: boolean; accounts: readonly { code: string; name: string }[] }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [r, setR] = useState<Read | null>(null);
  const [note, setNote] = useState("");
  const [name, setName] = useState("");

  async function upload(file: File | undefined) {
    if (!file) return;
    setBusy(true); setErr(""); setNote(""); setR(null); setName(file.name);
    const fd = new FormData();
    try {
      if (local) {
        const p = await prepareForLocalAi(file).catch(() => null);
        if (!p) { setErr("このファイルを開けませんでした。パスワード付きのPDFや壊れたファイルでないか確かめてください。"); return; }
        p.images.forEach((b, i) => fd.append("file", b, `page${i + 1}.jpg`));
        fd.append("text", p.text);
        if (p.skipped) setNote(`このPDFは${p.skipped + p.images.length}ページあります。無料AIでは先頭の${p.images.length}ページだけを読み取ります。`);
      } else fd.append("file", file);
      const res = await fetch("/api/ai/read", { method: "POST", body: fd });
      const j = await res.json().catch(() => ({ error: "通信に失敗しました。" }));
      if (res.ok) setR(j); else setErr(j.error ?? "読み取れませんでした。");
    } catch { setErr("通信に失敗しました。"); } finally { setBusy(false); }
  }
  const sumOk = r ? r.subtotal + r.tax === r.total : true;

  return (
    <div className="grid">
      <section className="card">
        <h2>1. ファイルを選ぶ</h2>
        <label className="drop">
          <b>{busy ? `読み取っています…（${local ? "数分かかることがあります" : "10〜30秒ほど"}）` : "請求書・領収書の写真かPDFを選ぶ"}</b>
          <span className="small mut">PNG・JPEG・WebP・PDF（10MBまで）{name && `／選択中：${name}`}</span>
          <input type="file" accept="image/png,image/jpeg,image/webp,application/pdf" style={{ display: "none" }} disabled={!enabled || busy}
            onChange={(e) => upload(e.target.files?.[0])} />
        </label>
        {note && <div className="alert warn" role="status" style={{ marginTop: 12 }}>{note}</div>}
        {err && <div className="alert ng" role="alert" style={{ marginTop: 12 }}>{err}</div>}
        {r && r.lines.length > 0 && (
          <div className="tbl" style={{ marginTop: 16 }}>
            <table>
              <thead><tr><th>明細</th><th className="r">数量</th><th className="r">単価</th><th className="r">金額</th></tr></thead>
              <tbody>{r.lines.map((l, i) => <tr key={i}><td>{l.description}</td><td className="r">{l.quantity}</td><td className="r">{l.unit_price.toLocaleString()}</td><td className="r">{l.amount.toLocaleString()}</td></tr>)}</tbody>
            </table>
          </div>
        )}
      </section>
      <section className="card">
        <h2>2. 内容を確かめて登録</h2>
        {!r ? <p className="mut">ファイルを読み取ると、ここに発行元・日付・金額が入ります。間違いがあれば直してから登録してください。</p> : (
          <form action={registerReadInvoice} className="form" key={name}>
            {r.notes && <div className="alert warn">AIからの注意：{r.notes}</div>}
            {!sumOk && <div className="alert ng">税抜＋消費税が合計と合っていません。金額を確かめてください。</div>}
            <label className="f">発行元<input name="vendor" defaultValue={r.vendor} required /></label>
            <div className="cols">
              <label className="f">日付（発行日）<input name="date" type="date" defaultValue={r.issue_date} required /></label>
              <label className="f">請求書番号<input name="number" defaultValue={r.invoice_number} /></label>
            </div>
            {r.registration_number && <p className="small mut" style={{ margin: 0 }}>登録番号：{r.registration_number}{r.due_date && `／支払期限：${r.due_date}`}</p>}
            <div className="cols">
              <label className="f">税抜<input name="subtotal" inputMode="numeric" defaultValue={r.subtotal} required /></label>
              <label className="f">消費税<input name="tax" inputMode="numeric" defaultValue={r.tax} required /></label>
              <label className="f">合計<input name="total" inputMode="numeric" defaultValue={r.total} required /></label>
            </div>
            <div className="cols">
              <label className="f">税抜のうち軽減8%の分<input name="subtotal8" inputMode="numeric" defaultValue={r.subtotal_reduced ?? 0} /></label>
              <label className="f">消費税のうち軽減8%の分<input name="tax8" inputMode="numeric" defaultValue={r.tax_reduced ?? 0} /></label>
            </div>
            <label className="f">勘定科目
              <select name="account" defaultValue={r.account_code}>{accounts.map((a) => <option key={a.code} value={a.code}>{a.code} {a.name}</option>)}</select>
            </label>
            <label className="f">支払い
              <select name="paid" defaultValue="no"><option value="no">まだ払っていない（未払金・買掛金）</option><option value="yes">支払済み（現金預金）</option></select>
            </label>
            <button className="btn pri">会計に登録する</button>
          </form>
        )}
      </section>
    </div>
  );
}
