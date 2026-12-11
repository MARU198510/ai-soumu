import Link from "next/link";
import { register } from "@/app/actions/auth";
import { registrationOpen } from "@/lib/signup";
import { Msg, one, type SP } from "@/components/ui";

export const metadata = { title: "会社アカウントを作成" };

export default async function Register({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  if (!(await registrationOpen())) {
    return (
      <div className="card">
        <div className="logo"><span>AI</span>AI総務</div>
        <h1 style={{ fontSize: 22 }}>新しい会社の登録は受け付けていません</h1>
        <p className="mut" style={{ margin: 0 }}>アカウントは会社の管理者が発行します。<Link href="/login">ログイン画面に戻る</Link></p>
      </div>
    );
  }
  return (
    <form action={register} className="card">
      <div className="logo"><span>AI</span>AI総務</div>
      <h1 style={{ fontSize: 22 }}>会社アカウントを作成</h1>
      <Msg error={one(sp.error)} />
      <label className="f"><span className="req">会社名</span><input name="company" required /></label>
      <label className="f"><span className="req">管理者のお名前</span><input name="name" required /></label>
      <label className="f"><span className="req">メールアドレス</span><input name="email" type="email" required /></label>
      <label className="f"><span className="req">パスワード</span><small>10文字以上、英字と数字を含めてください</small><input name="password" type="password" autoComplete="new-password" required /></label>
      <button className="btn pri">作成してはじめる</button>
      <p className="small mut" style={{ margin: 0 }}>アカウントをお持ちの方は <Link href="/login">ログイン</Link></p>
    </form>
  );
}
