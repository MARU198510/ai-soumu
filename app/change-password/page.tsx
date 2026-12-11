import { changePassword } from "@/app/actions/auth";
import { Msg, one, type SP } from "@/components/ui";

export const metadata = { title: "パスワードの変更" };

export default async function ChangePassword({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  return (
    <div className="auth">
      <form action={changePassword} className="card">
        <h1 style={{ fontSize: 22 }}>パスワードの変更</h1>
        <p className="mut" style={{ margin: 0 }}>安全のため、はじめてのログインではパスワードの変更が必要です。</p>
        <Msg error={one(sp.error)} />
        <label className="f">今のパスワード<input name="current" type="password" autoComplete="current-password" required /></label>
        <label className="f">新しいパスワード<small>10文字以上、英字と数字を含めてください</small><input name="next" type="password" autoComplete="new-password" required /></label>
        <label className="f">新しいパスワード（確認）<input name="again" type="password" autoComplete="new-password" required /></label>
        <button className="btn pri">変更する</button>
      </form>
    </div>
  );
}
