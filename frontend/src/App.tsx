import { useEffect, useState } from "react";
import { api, ApiError, errMsg } from "./lib/api";
import { CATALOG_REFRESH_MS, STORE } from "./lib/constants";
import type { Item, Notify, QuickFilter, Restaurant, Table, User } from "./lib/types";
import { readStored, removeStored, writeStored } from "./lib/utils";
import { useLiveOrders } from "./hooks/useLiveOrders";
import Header, { type View } from "./components/Header";
import Alert from "./components/Alert";
import CustomerView from "./views/CustomerView";
import LoginView from "./views/LoginView";
import AdminView from "./views/AdminView";
import RestaurantView from "./views/RestaurantView";

/**
 * Top level of the app: who is signed in, which screen is showing, the success/error
 * banner, and the data each screen needs. The screens themselves live in ./views.
 */
export default function App() {
  const [user, setUser] = useState<User | null>(() => readStored<User | null>(STORE.user, null));
  const [view, setView] = useState<View>("customer");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  // Public catalogue for the customer screen (what any visitor sees).
  const [publicRestaurants, setPublicRestaurants] = useState<Restaurant[]>([]);
  const [publicItems, setPublicItems] = useState<Item[]>([]);
  const [publicTables, setPublicTables] = useState<Table[]>([]);
  const [quickFilters, setQuickFilters] = useState<QuickFilter[]>([]); // food chips under the search bar (admin edits them)
  // Panel data for the signed-in admin/restaurant (may include hidden or inactive things).
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [tables, setTables] = useState<Table[]>([]);

  function signOut(message: string, isError = false) {
    removeStored(STORE.user);
    setUser(null);
    setRestaurants([]);
    setItems([]);
    setTables([]);
    setView(isError ? "login" : "customer");
    setNotice(isError ? "" : message);
    setError(isError ? message : "");
  }

  const notify: Notify = {
    flash(message) {
      setError("");
      setNotice(message);
    },
    fail(e) {
      if (e instanceof ApiError && e.status === 401 && user) {
        signOut("Your session has expired. Please log in again.", true);
        return;
      }
      setNotice("");
      setError(errMsg(e));
    },
  };

  const liveOrders = useLiveOrders(user, notify);

  /** Load what customers see. `quiet` skips the error banner (used by the background refresh). */
  async function loadPublic(quiet = false) {
    try {
      const [r, i, t, q] = await Promise.all([api("/restaurants/"), api("/menu-items/"), api("/tables/"), api("/quick-filters/")]);
      setPublicRestaurants(r);
      setPublicItems(i);
      setPublicTables(t);
      setQuickFilters(q);
    } catch {
      if (!quiet) setError("Could not connect to Django. Start the backend first.");
    }
  }

  async function loadPanel(current = user) {
    if (!current) return;
    try {
      const [r, i, t] = await Promise.all([
        api("/restaurants/", current.token),
        api("/menu-items/", current.token),
        api("/tables/", current.token),
      ]);
      setRestaurants(r);
      setItems(i);
      setTables(t);
    } catch (e) {
      notify.fail(e);
    }
  }

  /** After a change in a panel: refresh the panel, its orders, and what customers see. */
  async function reloadAll() {
    await Promise.all([loadPanel(), liveOrders.refresh(), loadPublic()]);
  }

  useEffect(() => { loadPublic(); }, []);
  // Keep menus fresh for customers (sold-out items, restaurants opening/closing).
  useEffect(() => {
    if (view !== "customer") return;
    const timer = setInterval(() => loadPublic(true), CATALOG_REFRESH_MS);
    return () => clearInterval(timer);
  }, [view]);
  useEffect(() => {
    if (!user) return;
    setView(user.role === "admin" ? "admin" : "restaurant");
    loadPanel(user);
  }, [user?.token]);

  // Show the number of new orders in the browser tab title.
  useEffect(() => {
    document.title = liveOrders.newCount ? `(${liveOrders.newCount}) New orders · The Walk` : "The Walk";
  }, [liveOrders.newCount]);

  function handleLoggedIn(u: User) {
    writeStored(STORE.user, u);
    setUser(u);
    notify.flash(`Welcome, ${u.restaurant_name || u.username}`);
  }

  function handleTokenChange(token: string) {
    if (!user) return;
    const next = { ...user, token };
    writeStored(STORE.user, next);
    setUser(next);
  }

  function navigate(next: View) {
    if (next === "login") setError("");
    setView(next);
  }

  const panelProps = user && {
    user,
    orders: liveOrders.orders,
    live: liveOrders.live,
    changeStatus: liveOrders.changeStatus,
    markPaid: liveOrders.markPaid,
    reload: reloadAll,
    onTokenChange: handleTokenChange,
    notify,
  };

  return (
    <div>
      <Header view={view} user={user} newOrderCount={liveOrders.newCount} onNavigate={navigate} onLogout={() => { signOut("You have logged out."); loadPublic(); }} />

      {/* key={message}: a new message is a new banner, so it slides in again. */}
      {error && <Alert key={error} message={error} error onClose={() => setError("")} />}
      {notice && <Alert key={notice} message={notice} autoHideMs={6000} onClose={() => setNotice("")} />}

      {/* Kept mounted (just hidden) so the cart and table survive a trip to the staff panel. */}
      <CustomerView active={view === "customer"} restaurants={publicRestaurants} items={publicItems} tables={publicTables} quickFilters={quickFilters} refreshCatalog={() => loadPublic(true)} notify={notify} />

      {view === "login" && !user && <LoginView onLoggedIn={handleLoggedIn} notify={notify} />}

      {view === "admin" && panelProps && user?.role === "admin" && (
        <AdminView {...panelProps} restaurants={restaurants} tables={tables} quickFilters={quickFilters} publicItems={publicItems} />
      )}

      {view === "restaurant" && panelProps && user?.role === "restaurant" && (
        <RestaurantView
          {...panelProps}
          restaurant={restaurants.find(r => r.id === user.restaurant_id)}
          items={items.filter(i => i.restaurant === user.restaurant_id)}
          quickFilters={quickFilters}
        />
      )}
    </div>
  );
}
