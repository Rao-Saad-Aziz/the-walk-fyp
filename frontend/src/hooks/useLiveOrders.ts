import { useEffect, useRef, useState } from "react";
import { animate } from "animejs";
import { api, ApiError } from "../lib/api";
import { FINISHED, isUnpaid, POLL_MS, STATUS_LABEL, STORE } from "../lib/constants";
import type { LiveStatus, Notify, Order, User } from "../lib/types";
import { playChime, readStored, reduceMotion, writeStored } from "../lib/utils";

/**
 * Live order feed for restaurant/admin users: loads orders, checks for new ones every
 * POLL_MS, plays a chime and shows a message when one arrives, and changes order status.
 */
export function useLiveOrders(user: User | null, notify: Notify) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [lastSync, setLastSync] = useState<Date | null>(null);
  const [offline, setOffline] = useState(false);
  const [soundOn, setSoundOn] = useState<boolean>(() => readStored(STORE.sound, true));

  // Order ids we've already seen; null until the first load (so the first load never "alerts").
  const seenIds = useRef<Set<number> | null>(null);
  // Same idea for bill requests: orders whose bill request we've already announced.
  const seenBills = useRef<Set<number> | null>(null);
  // The polling timer keeps the first version of `refresh`, so read changing values through refs.
  const soundRef = useRef(soundOn);
  soundRef.current = soundOn;
  const userRef = useRef(user);
  userRef.current = user;

  function receive(list: Order[]) {
    const seen = seenIds.current;
    if (seen) {
      const fresh = list.filter(o => !seen.has(o.id));
      if (fresh.length) {
        if (soundRef.current) playChime();
        const latest = fresh[0];
        const where = userRef.current?.role === "admin" ? ` (${latest.restaurant_name})` : "";
        notify.flash(fresh.length === 1
          ? `🔔 New order #${latest.id} from Table ${latest.table_number}${where}`
          : `🔔 ${fresh.length} new orders received`);
      }
    }
    seenIds.current = new Set(list.map(o => o.id));

    const billed = list.filter(o => o.bill_requested_at && isUnpaid(o));
    if (seenBills.current) {
      const tables = [...new Set(billed.filter(o => !seenBills.current!.has(o.id)).map(o => o.table_number))];
      if (tables.length) {
        if (soundRef.current) playChime();
        notify.flash(`💳 Table ${tables.join(", ")} asked for the bill`);
      }
    }
    seenBills.current = new Set(billed.map(o => o.id));
    setOrders(list);
    setLastSync(new Date());
    setOffline(false);
  }

  async function refresh() {
    const current = userRef.current;
    if (!current) return;
    try {
      receive(await api<Order[]>("/orders/", current.token));
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) notify.fail(e); // signed out → back to login
      else setOffline(true); // stay quiet; the indicator shows we're offline and the next poll retries
    }
  }

  // Start (or restart) the feed whenever a different user signs in.
  useEffect(() => {
    seenIds.current = null;
    seenBills.current = null;
    setOrders([]);
    setLastSync(null);
    setOffline(false);
    if (!user) return;
    refresh();
    const timer = setInterval(refresh, POLL_MS);
    return () => clearInterval(timer);
  }, [user?.token]);

  /** Move an order to a new status; finished orders slide out of the Active list first. */
  async function changeStatus(order: Order, status: string) {
    if (!user) return;
    try {
      await api(`/orders/${order.id}/set_status/`, user.token, { method: "POST", body: JSON.stringify({ status }) });
      const row = document.querySelector<HTMLElement>(`.orders-active [data-order-id="${order.id}"]`);
      if (row && FINISHED.includes(status) && !reduceMotion()) {
        row.style.overflow = "hidden";
        await new Promise<void>(done => animate(row, {
          opacity: [1, 0],
          translateX: [0, status === "CANCELLED" ? -50 : 50],
          height: [row.offsetHeight, 0],
          paddingTop: 0,
          paddingBottom: 0,
          duration: 450,
          ease: "inOutQuad",
          onComplete: () => done(),
        }));
      }
      await refresh();
      notify.flash(`Order #${order.id}: ${STATUS_LABEL[status] || status}`);
    } catch (e) {
      notify.fail(e);
    }
  }

  /**
   * Mark orders as paid once the money is collected (one order, or a table's whole bill).
   * `celebrate` (optional) plays an animation after the server has accepted, before the list refreshes.
   */
  async function markPaid(orders: Order[], celebrate?: () => Promise<void>) {
    if (!user || !orders.length) return;
    try {
      await api("/orders/mark_paid/", user.token, { method: "POST", body: JSON.stringify({ ids: orders.map(o => o.id) }) });
      // Never wait more than 3 s: if the card vanishes mid-animation (e.g. another device paid it), carry on.
      if (celebrate) await Promise.race([celebrate(), new Promise(done => setTimeout(done, 3000))]);
      await refresh();
      notify.flash(orders.length === 1 ? `Order #${orders[0].id} marked as paid.` : `${orders.length} orders marked as paid.`);
    } catch (e) {
      notify.fail(e);
    }
  }

  function toggleSound() {
    const next = !soundOn;
    setSoundOn(next);
    writeStored(STORE.sound, next);
    if (next) playChime();
  }

  const live: LiveStatus = { lastSync, offline, soundOn, toggleSound };
  const newCount = user ? orders.filter(o => o.status === "NEW").length : 0;
  return { orders, live, newCount, refresh, changeStatus, markPaid };
}
