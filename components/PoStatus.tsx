const M: Record<string, [string, string]> = { DRAFT: ["下書き", ""], ORDERED: ["発注済み", "pri"], PARTIAL: ["一部入荷", "warn"], RECEIVED: ["入荷済み", "ok"], CANCELLED: ["取消", ""] };
export function PoStatus({ s }: { s: string }) {
  const [l, t] = M[s] ?? [s, ""];
  return <span className={`badge ${t}`}>{l}</span>;
}
