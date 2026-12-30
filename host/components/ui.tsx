
export function Badge({ tone = "", children }: { tone?: string; children: React.ReactNode }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}
export function Msg({ ok, error }: { ok?: string; error?: string }) {
  if (error) return <div className="alert ng" role="alert">{error}</div>;
  if (ok) return <div className="alert ok" role="status">{ok}</div>;
  return null;
}
export function Top({ title, lead, children }: { title: string; lead?: string; children?: React.ReactNode }) {
  return (
    <div className="top">
      <div><h1>{title}</h1>{lead && <p className="lead">{lead}</p>}</div>
      {children && <div className="actions">{children}</div>}
    </div>
  );
}
export type SP = Promise<Record<string, string | string[] | undefined>>;
export const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
export const BILL_LABEL = { DRAFT: ["下書き", ""], ISSUED: ["未入金", "warn"], PAID: ["入金済み", "ok"], VOID: ["無効", ""], OVERDUE: ["期限超過", "ng"] } as const;
export function BillBadge({ s, due }: { s: "DRAFT" | "ISSUED" | "PAID" | "VOID"; due: Date }) {
  const [l, tone] = BILL_LABEL[s === "ISSUED" && Date.now() > due.getTime() + 86400000 ? "OVERDUE" : s];
  return <Badge tone={tone}>{l}</Badge>;
}
export const TICKET_LABEL = { OPEN: ["未対応", "ng"], DOING: ["対応中", "warn"], DONE: ["完了", "ok"] } as const;
