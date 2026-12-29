"use client";
import { useState } from "react";

export function CopyButton({ text, label = "リンクをコピー" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return <button type="button" className="btn sm" onClick={async () => { try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 2000); } catch { /* 選択してコピーできるよう、リンクは画面にも出している */ } }}>{done ? "コピーしました" : label}</button>;
}
