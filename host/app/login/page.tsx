import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { login } from "@/app/actions/auth";
import { Msg, one, type SP } from "@/components/ui";

export const metadata = { title: "ログイン" };
export const dynamic = "force-dynamic";

export default async function Login({ searchParams }: { searchParams: SP }) {
  if (!(await db.operator.count())) redirect("/setup");
  const sp = await searchParams;
  return (
    <div className="auth">
      <form action={login} className="card">
        <div className="logo"><span>AI</span>AI総務 運営管理</div>
        <p className="mut" style={{ margin: 0 }}>契約企業・ライセンス・料金を管理する、運営者用の画面です。</p>
        <Msg error={one(sp.error)} ok={one(sp.ok)} />
        <label className="f">メールアドレス<input name="email" type="email" autoComplete="username" required /></label>
        <label className="f">パスワード<input name="password" type="password" autoComplete="current-password" required /></label>
        <button className="btn pri">ログイン</button>
      </form>
    </div>
  );
}
