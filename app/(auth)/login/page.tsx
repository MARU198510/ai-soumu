import Link from "next/link";
import { login } from "@/app/actions/auth";
import { registrationOpen } from "@/lib/signup";
import { Msg, one, type SP } from "@/components/ui";

export const metadata = { title: "ログイン" };

export default async function Login({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const open = await registrationOpen();
  return (
    <form action={login} className="card">
      <div className="logo"><span>AI</span>AI総務</div>
      <p className="mut" style={{ margin: 0 }}>総務・経理・営業の仕事を、ひとつの画面で。</p>
      <Msg error={one(sp.error)} ok={one(sp.ok)} />
      <label className="f">メールアドレス<input name="email" type="email" autoComplete="username" required /></label>
      <label className="f">パスワード<input name="password" type="password" autoComplete="current-password" required /></label>
      <button className="btn pri">ログイン</button>
      {open && <p className="small mut" style={{ margin: 0 }}>はじめての会社は <Link href="/register">会社アカウントを作成</Link></p>}
    </form>
  );
}
