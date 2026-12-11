import { STATUS_LABEL } from "@/lib/format";

const TONE: Record<string, string> = { PAID: "ok", CONFIRMED: "ok", ISSUED: "pri", PARTIAL: "warn", OVERDUE: "ng", RECEIVED: "warn", DRAFT: "", CANCELLED: "", VOID: "" };
export function Status({ s }: { s: string }) {
  return <span className={`badge ${TONE[s] ?? ""}`}>{STATUS_LABEL[s] ?? s}</span>;
}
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
