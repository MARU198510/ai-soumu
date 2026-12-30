"use client";
import { useActionState } from "react";
import { addAdmin, type AddAdminResult } from "@/app/actions/users";

/** 会社アカウント（管理者）の追加。仮パスワードは URL や履歴に残らないよう、この画面の中だけに出す */
export function AdminForm() {
  const [r, action, busy] = useActionState(async (_: AddAdminResult | null, f: FormData) => addAdmin(f), null);
  const keep = r && !r.ok ? r : null; // エラーのときは入力を残す
  return (
    <form action={action} className="form">
      {r && !r.ok && <div className="alert ng" role="alert" style={{ margin: 0 }}>{r.error}</div>}
      {r?.ok && <div className="alert ok" role="status" style={{ margin: 0 }}>{r.name}さんを管理者に追加しました。<br />メールアドレス：{r.email}<br />仮パスワード：<code>{r.password}</code><br /><span className="small">この画面を離れると表示されません。本人に伝えてください。</span></div>}
      <div className="cols">
        <label className="f"><span className="req">名前</span><input name="name" defaultValue={keep?.name} required /></label>
        <label className="f"><span className="req">メールアドレス</span><input name="email" type="email" defaultValue={keep?.email} required /></label>
      </div>
      <div><button className="btn pri" disabled={busy}>管理者を追加する</button></div>
      <p className="small mut" style={{ margin: 0 }}>管理者は、会計・給与・アカウントを含むすべての機能を使えます。はじめてのログインで、仮パスワードの変更が求められます。</p>
    </form>
  );
}
