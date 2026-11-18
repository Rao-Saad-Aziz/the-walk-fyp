import { useState } from "react";
import { api, mediaUrl } from "../lib/api";
import type { Item, LiveStatus, Notify, Order, QuickFilter, Restaurant, Table, User } from "../lib/types";
import { checkImage, pkr } from "../lib/utils";
import { ImageUploadButton, Stat } from "../components/Common";
import BillsPanel from "../components/BillsPanel";
import OrdersPanel from "../components/OrdersPanel";
import PasswordForm from "../components/PasswordForm";
import ReviewsPanel from "../components/ReviewsPanel";
import ReportsPanel from "../components/ReportsPanel";
import QuickFiltersPanel from "../components/QuickFiltersPanel";

type Props = {
  user: User;
  restaurants: Restaurant[];
  tables: Table[];
  quickFilters: QuickFilter[]; // food chips under the customer search bar
  publicItems: Item[]; // what customers can see, to count dishes per chip
  orders: Order[];
  live: LiveStatus;
  changeStatus: (order: Order, status: string) => void;
  markPaid: (orders: Order[], celebrate?: () => Promise<void>) => void;
  reload: () => Promise<void>; // reload panel + public data after a change
  onTokenChange: (token: string) => void;
  notify: Notify;
};

/** Admin control centre: restaurant accounts, placements, tables, all orders. */
export default function AdminView({ user, restaurants, tables, quickFilters, publicItems, orders, live, changeStatus, markPaid, reload, onTokenChange, notify }: Props) {
  const [newName, setNewName] = useState("");
  const [newUsername, setNewUsername] = useState("");
  const [newPassword, setNewPassword] = useState("");

  /** Run an API change, then reload; any error is shown to the admin. */
  async function run(action: () => Promise<unknown>, success?: string) {
    try {
      await action();
      await reload();
      if (success) notify.flash(success);
    } catch (e) {
      notify.fail(e);
    }
  }

  const call = (path: string, method: string, body?: unknown) =>
    api(path, user.token, { method, body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body) });

  function addRestaurant(e: React.FormEvent) {
    e.preventDefault();
    run(async () => {
      await call("/auth/restaurants/", "POST", { name: newName, username: newUsername, password: newPassword });
      setNewName("");
      setNewUsername("");
      setNewPassword("");
    }, "Restaurant account created.");
  }

  function removeRestaurant(r: Restaurant) {
    if (!confirm(`Remove ${r.name}? Their login stops working; past orders are kept.`)) return;
    run(() => call(`/restaurants/${r.id}/`, "DELETE"), "Restaurant removed.");
  }

  function uploadBanner(r: Restaurant, file: File) {
    run(async () => {
      checkImage(file);
      const form = new FormData();
      form.append("banner", file);
      await call(`/restaurants/${r.id}/`, "PATCH", form);
    }, "Restaurant banner updated.");
  }

  function addTable() {
    const next = Math.max(0, ...tables.map(t => t.number)) + 1;
    run(() => call("/tables/", "POST", { number: next, active: true }), `Table ${next} added`);
  }

  const sales = orders.filter(o => o.status !== "CANCELLED").reduce((sum, o) => sum + Number(o.total), 0);

  return (
    <main>
      <div className="title">
        <p className="eyebrow">ADMINISTRATOR</p>
        <h1>Control center</h1>
        <p>Manage restaurant accounts, banners, sponsored placements, quick filters, tables, orders and reporting.</p>
      </div>
      <div className="stats">
        <Stat title="Restaurants" value={String(restaurants.length)} />
        <Stat title="Orders" value={String(orders.length)} />
        <Stat title="Recorded sales" value={pkr(sales)} />
      </div>

      <section className="panel">
        <h2>Add restaurant / user</h2>
        <p>Create a unique login. The restaurant will only be able to manage its own menu, banner and orders.</p>
        <form className="form-grid" onSubmit={addRestaurant}>
          <label>Restaurant name<input value={newName} onChange={e => setNewName(e.target.value)} required placeholder="GrillX" /></label>
          <label>Username<input value={newUsername} onChange={e => setNewUsername(e.target.value)} required placeholder="grillx" /></label>
          <label>Temporary password<input type="password" minLength={8} value={newPassword} onChange={e => setNewPassword(e.target.value)} required placeholder="At least 8 characters" /></label>
          <button className="primary">Create account</button>
        </form>
      </section>

      <section className="panel">
        <h2>Restaurant management</h2>
        {restaurants.map(r => (
          <div className="row wrap" key={r.id}>
            <div className="row-item-info">
              {r.banner ? <img src={mediaUrl(r.banner)} alt={r.name} className="row-item-pic" /> : <div className="row-item-pic-placeholder">🏛️</div>}
              <div>
                <b>{r.name}</b>
                {!r.is_open && <span className="hidden-badge">Closed</span>}
                <small className="sub">Username: {r.username}</small>
              </div>
            </div>
            <ImageUploadButton label={r.banner ? "Change banner" : "Upload banner"} onFile={file => uploadBanner(r, file)} />
            <label className="inline-check" title="Whether the restaurant is taking orders right now">
              <input type="checkbox" checked={r.is_open} onChange={e => run(() => call(`/restaurants/${r.id}/`, "PATCH", { is_open: e.target.checked }))} /> Open
            </label>
            <label className="inline-check">
              <input type="checkbox" checked={r.sponsored} onChange={e => run(() => call(`/restaurants/${r.id}/`, "PATCH", { sponsored: e.target.checked }))} /> Sponsored
            </label>
            <label className="inline-check">
              Rank{" "}
              <input
                key={`${r.id}-${r.ranking}`}
                className="rank"
                type="number"
                min="0"
                defaultValue={r.ranking}
                onBlur={e => {
                  const value = Math.max(0, Math.floor(Number(e.target.value) || 0));
                  if (value !== r.ranking) run(() => call(`/restaurants/${r.id}/`, "PATCH", { ranking: value }));
                }}
                onKeyDown={e => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
              />
            </label>
            <button className="danger" onClick={() => removeRestaurant(r)}>Remove</button>
          </div>
        ))}
      </section>

      <QuickFiltersPanel chips={quickFilters} items={publicItems} call={call} run={run} />

      <section className="panel">
        <h2>Tables</h2>
        <div className="row">
          <span>{tables.length} tables configured</span>
          <button onClick={addTable}>Add table</button>
        </div>
        {tables.map(t => (
          <div className="row" key={t.id}>
            <span>Table {t.number}</span>
            <label className="inline-check">
              <input type="checkbox" checked={t.active} onChange={e => run(() => call(`/tables/${t.id}/`, "PATCH", { active: e.target.checked }))} /> Active
            </label>
          </div>
        ))}
      </section>

      <BillsPanel orders={orders} markPaid={markPaid} live={live} showRestaurant />
      {/* refreshKey: re-run the report whenever an order is added, moves on, or is paid. */}
      <ReportsPanel user={user} notify={notify} refreshKey={orders.map(o => `${o.id}:${o.status}:${o.paid}`).join(",")} />
      <OrdersPanel orders={orders} changeStatus={changeStatus} markPaid={markPaid} live={live} showRestaurant />
      <ReviewsPanel user={user} notify={notify} />
      <PasswordForm user={user} onTokenChange={onTokenChange} notify={notify} />
      <button onClick={() => reload()}>Refresh data</button>
    </main>
  );
}
