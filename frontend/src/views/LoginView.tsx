import { useRef, useState } from "react";
import { api } from "../lib/api";
import type { Notify, User } from "../lib/types";
import { shake } from "../lib/motion";

/** Sign-in form for restaurant and admin accounts. */
export default function LoginView({ onLoggedIn, notify }: { onLoggedIn: (user: User) => void; notify: Notify }) {
  const [username, setUsername] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  const [password, setPassword] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      const user = await api<User>("/auth/login/", undefined, { method: "POST", body: JSON.stringify({ username, password }) });
      setPassword("");
      onLoggedIn(user);
    } catch (err) {
      shake(formRef.current); // the form shakes its head "no"
      notify.fail(err);
    }
  }

  return (
    <main className="login-wrap">
      <form className="panel login" onSubmit={submit} ref={formRef}>
        <p className="eyebrow">SECURE ACCESS</p>
        <h1>Welcome back</h1>
        <p>Sign in to your own restaurant workspace or admin account.</p>
        <label>Username<input value={username} onChange={e => setUsername(e.target.value)} autoComplete="username" required /></label>
        <label>Password<input type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" required /></label>
        <button className="primary full">Log in</button>
        <small>Demo admin: admin / admin123 · Restaurant: holihens / holihens123</small>
      </form>
    </main>
  );
}
