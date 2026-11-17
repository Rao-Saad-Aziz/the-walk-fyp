import { useEffect, useRef, useState } from "react";
import { animate, stagger } from "animejs";
import { api } from "../lib/api";
import { FINISHED, isUnpaid, POLL_MS, STORE, TRACK_MAX_AGE_MS } from "../lib/constants";
import type { Notify, Order } from "../lib/types";
import { playChime, readStored, reduceMotion, writeStored } from "../lib/utils";

/**
 * Customer order tracking. Each order placed from this device returns a secret tracking
 * code; we keep the codes in localStorage and ask the server for their status every POLL_MS.
 * `active` pauses polling while the customer screen isn't shown.
 */
export function useOrderTracking(active: boolean, notify: Notify) {
  const [codes, setCodes] = useState<string[]>(() => readStored(STORE.trackedOrders, []));
  const [myOrders, setMyOrders] = useState<Order[]>([]);
  const lastStatus = useRef<Record<number, string>>({});

  function saveCodes(update: (old: string[]) => string[]) {
    setCodes(old => {
      const next = update(old);
      writeStored(STORE.trackedOrders, next);
      return next;
    });
  }

  async function refresh(asked: string[]) {
    if (!asked.length) {
      setMyOrders([]);
      return;
    }
    try {
      const list = await api<Order[]>("/orders/track/", undefined, { method: "POST", body: JSON.stringify({ codes: asked }) });
      const now = Date.now();
      // Old finished orders drop off — but never one that still has to be paid.
      const kept = list.filter(o => isUnpaid(o) || !(FINISHED.includes(o.status) && now - new Date(o.created_at).getTime() > TRACK_MAX_AGE_MS));

      // Tell the customer when their food is ready.
      for (const o of kept) {
        const prev = lastStatus.current[o.id];
        if (prev && prev !== o.status && o.status === "READY") {
          playChime();
          notify.flash(`✅ Your order #${o.id} from ${o.restaurant_name} is ready!`);
        }
        lastStatus.current[o.id] = o.status;
      }
      setMyOrders(kept);

      // Forget codes the server no longer knows about (e.g. database reset) or that are long finished.
      // Only drop codes this request asked about, so a code added meanwhile isn't lost.
      const keptCodes = kept.map(o => o.tracking_code!).filter(Boolean);
      if (keptCodes.length !== asked.length) {
        saveCodes(old => old.filter(c => !asked.includes(c) || keptCodes.includes(c)));
      }
    } catch {
      /* ignore transient failures; the next poll retries */
    }
  }

  useEffect(() => {
    if (!active || !codes.length) return;
    refresh(codes);
    const timer = setInterval(() => refresh(codes), POLL_MS);
    return () => clearInterval(timer);
  }, [active, codes.join(",")]);

  /** Start tracking an order that was just placed. */
  function addOrder(order: Order) {
    if (!order.tracking_code) return;
    lastStatus.current[order.id] = order.status;
    saveCodes(old => [order.tracking_code!, ...old]);
    setMyOrders(old => [order, ...old]);
  }

  /** Change one order locally (e.g. after the customer reviews it), until the next refresh confirms it. */
  function updateOrder(id: number, changes: Partial<Order>) {
    setMyOrders(old => old.map(o => (o.id === id ? { ...o, ...changes } : o)));
  }

  /** Ask staff for the bill: flags all of this device's unpaid orders, across restaurants. */
  async function requestBill() {
    try {
      const list = await api<Order[]>("/orders/request_bill/", undefined, { method: "POST", body: JSON.stringify({ codes }) });
      setMyOrders(old => old.map(o => list.find(n => n.id === o.id) ?? o));
      notify.flash("💳 Bill requested — a staff member will bring it to your table.");
    } catch (e) {
      notify.fail(e);
    }
  }

  /** Remove served/cancelled orders, sliding their cards out first. Served orders stay until they're paid. */
  function clearFinished() {
    const clearable = (o: Order) => FINISHED.includes(o.status) && !isUnpaid(o);
    const remove = () => {
      const keep = myOrders.filter(o => !clearable(o)).map(o => o.tracking_code!).filter(Boolean);
      saveCodes(() => keep);
      setMyOrders(old => old.filter(o => !clearable(o)));
    };
    const cards = document.querySelectorAll(".track-card.clearable");
    if (!cards.length || reduceMotion()) return remove();
    animate(cards, { opacity: [1, 0], translateX: [0, 60], duration: 350, delay: stagger(60), ease: "inQuad", onComplete: remove });
  }

  return { myOrders, addOrder, clearFinished, requestBill, updateOrder };
}
