"use client";
import { useActionState } from "react";
import { addOperator } from "@/app/actions/master";

export function OperatorForm() {
  const [r, action, busy] = useActionState(async (_: Awaited<ReturnType<typeof addOperator>> | null, f: FormData) => addOperator(f), null);
  return (
    <form action={action} className="form">
      {r && <div className="alert ok" role="status" style={{ margin: 0 }}>{r.name}さんを追加しました。<br />メールアドレス：{r.email}<br />仮パスワード：<code>{r.password}</code><br /><span className="small">この画面を離れると表示されません。本人に伝えてください。</span></div>}
      <div className="cols">
        <label className="f"><span className="req">名前</span><input name="name" required /></label>
        <label className="f"><span className="req">メールアドレス</span><input name="email" type="email" required /></label>
        <label className="f">権限<select name="role"><option value="STAFF">担当者（お客さま対応）</option><option value="ADMIN">管理者（すべて）</option></select></label>
      </div>
      <div><button className="btn pri" disabled={busy}>追加する</button></div>
    </form>
  );
}
