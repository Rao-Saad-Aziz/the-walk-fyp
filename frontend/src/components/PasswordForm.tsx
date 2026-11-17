import { useState } from "react";
import { api } from "../lib/api";
import type { Notify, User } from "../lib/types";

/** Change the signed-in user's password. The server returns a new token, which replaces the old one. */
export default function PasswordForm({ user, onTokenChange, notify }: {
  user: User;
  onTokenChange: (token: string) => void;
  notify: Notify;
}) {
  const [oldPass, setOldPass] = useState("");
  const [newPass, setNewPass] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await api<{ token: string }>("/auth/change-password/", user.token, {
        method: "POST",
        body: JSON.stringify({ old_password: oldPass, new_password: newPass }),
      });
      onTokenChange(res.token);
      setOldPass("");
      setNewPass("");
      notify.flash("Password changed.");
    } catch (err) {
      notify.fail(err);
    }
  }

  return (
    <section className="panel">
      <h2>Change password</h2>
      <form className="form-grid" onSubmit={submit}>
        <label>Current password<input type="password" value={oldPass} onChange={e => setOldPass(e.target.value)} autoComplete="current-password" required /></label>
        <label>New password (8+ characters, not too common)<input type="password" minLength={8} value={newPass} onChange={e => setNewPass(e.target.value)} autoComplete="new-password" required /></label>
        <button className="primary">Update password</button>
      </form>
    </section>
  );
}
