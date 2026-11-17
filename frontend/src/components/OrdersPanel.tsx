import { useEffect, useRef } from "react";
import { animate, stagger } from "animejs";
import { ACTION_LABEL, FINISHED, isUnpaid, STATUS_LABEL } from "../lib/constants";
import type { LiveStatus, Order } from "../lib/types";
import { pkr, reduceMotion } from "../lib/utils";

type ChangeStatus = (order: Order, status: string) => void;
type MarkPaid = (orders: Order[]) => void;

/** The restaurant/admin list of orders, split into Active and Finished, with a live-update indicator. */
export default function OrdersPanel({ orders, changeStatus, markPaid, live, showRestaurant = false }: {
  orders: Order[];
  changeStatus: ChangeStatus;
  markPaid: MarkPaid;
  live: LiveStatus;
  showRestaurant?: boolean;
}) {
  const active = orders.filter(o => !FINISHED.includes(o.status));
  const finished = orders.filter(o => FINISHED.includes(o.status));

  // Orders present at the first successful sync are the "initial" list (they stagger in);
  // any order not in that list arrived while the panel was open (it flashes in).
  // Decided from the data, not effect timing, so React's dev-mode double effects can't confuse it.
  const initialIds = useRef<Set<number> | null>(null);
  if (initialIds.current === null && live.lastSync) initialIds.current = new Set(orders.map(o => o.id));
  const arrivedLive = (o: Order) => initialIds.current !== null && !initialIds.current.has(o.id);

  // Pop the Active count when it goes up.
  const countRef = useRef<HTMLSpanElement>(null);
  const prevActive = useRef(active.length);
  useEffect(() => {
    if (countRef.current && active.length > prevActive.current && !reduceMotion()) {
      animate(countRef.current, { scale: [1, 1.4, 1], duration: 500, ease: "outBack(3)" });
    }
    prevActive.current = active.length;
  }, [active.length]);

  const row = (o: Order, i: number) => (
    <OrderRow key={o.id} order={o} index={i} arrivedLive={arrivedLive(o)} changeStatus={changeStatus} markPaid={markPaid} showRestaurant={showRestaurant} />
  );

  return (
    <section className="panel">
      <div className="section-head">
        <h2>Orders</h2>
        <div className="live-bar">
          <span className={`live-dot ${live.offline ? "offline" : ""}`} />
          <span>{live.offline ? "Offline — retrying" : live.lastSync ? `Live · updated ${live.lastSync.toLocaleTimeString()}` : "Connecting…"}</span>
          <button onClick={live.toggleSound} title="Play a sound when a new order arrives">{live.soundOn ? "🔔 Sound on" : "🔕 Sound off"}</button>
        </div>
      </div>

      <h3 className="order-group">Active (<span ref={countRef} className="order-count">{active.length}</span>)</h3>
      <div className="orders-active">
        {active.length === 0 ? <p className="sub">No active orders right now.</p> : active.map(row)}
      </div>

      {finished.length > 0 && (
        <details>
          <summary className="order-group">Finished ({finished.length})</summary>
          {finished.map(row)}
        </details>
      )}
    </section>
  );
}

function OrderRow({ order: o, index, arrivedLive, changeStatus, markPaid, showRestaurant }: {
  order: Order;
  index: number;
  arrivedLive: boolean;
  changeStatus: ChangeStatus;
  markPaid: MarkPaid;
  showRestaurant: boolean;
}) {
  const forward = o.next_statuses.filter(s => s !== "CANCELLED");
  const rowRef = useRef<HTMLDivElement>(null);
  const prevStatus = useRef(o.status);

  // Entrance: stagger on first load; a bright drop-in flash for orders that arrive live.
  useEffect(() => {
    const el = rowRef.current;
    if (!el || reduceMotion()) return;
    if (!arrivedLive) {
      const a = animate(el, { opacity: [0, 1], translateY: [14, 0], duration: 500, delay: Math.min(index, 8) * 60, ease: "outCubic" });
      return () => { a.revert(); };
    }
    if (FINISHED.includes(o.status)) {
      const a = animate(el, { opacity: [0, 1], duration: 300, ease: "outQuad" });
      return () => { a.revert(); };
    }
    const drop = animate(el, { opacity: [0, 1], translateY: [-24, 0], duration: 650, ease: "outBack(1.6)" });
    const glow = animate(el, {
      backgroundColor: ["#ffe27a", "#fffbea"],
      duration: 1800,
      ease: "outQuad",
      onComplete: () => el.style.removeProperty("background-color"), // hand colour back to the CSS class
    });
    return () => { drop.revert(); glow.revert(); };
  }, []);

  // Status change: pop the status pill and slide the new action buttons in.
  useEffect(() => {
    if (prevStatus.current === o.status) return;
    prevStatus.current = o.status;
    const el = rowRef.current;
    if (!el || reduceMotion()) return;
    const pill = el.querySelector(".status-pill");
    if (pill) animate(pill, { scale: [0.6, 1.25, 1], duration: 650, ease: "outElastic(1,.5)" });
    const buttons = el.querySelectorAll(".order-actions button");
    if (buttons.length) animate(buttons, { opacity: [0, 1], translateX: [-10, 0], duration: 350, delay: stagger(60), ease: "outQuad" });
  }, [o.status]);

  return (
    <div ref={rowRef} data-order-id={o.id} className={`order ${o.status === "NEW" ? "order-new" : ""}`}>
      <div>
        <b>Order #{o.id} · Table {o.table_number}</b>
        {showRestaurant && <small className="sub">{o.restaurant_name}</small>}
        <ul className="order-items">
          {o.items.map(i => (
            <li key={i.id}>
              {i.quantity} × {i.menu_item_name || `item #${i.menu_item}`}
              {i.note && <span className="item-note"> — {i.note}</span>}
            </li>
          ))}
        </ul>
        {o.note && <p className="order-note">📝 {o.note}</p>}
        <small>
          {new Date(o.created_at).toLocaleString()} ·{" "}
          <b className={`status-pill status-${o.status.toLowerCase()}`}>{STATUS_LABEL[o.status] || o.status}</b>
          {o.paid && <span className="paid-pill">Paid</span>}
          {o.bill_requested_at && isUnpaid(o) && <span className="bill-pill">💳 Bill requested</span>}
        </small>
        <h3>{pkr(o.total)}</h3>
      </div>
      <div className="order-actions">
        {o.next_statuses.length === 0 && !isUnpaid(o) && <span className="sub">Finished — no further actions.</span>}
        {forward.map((s, idx) => (
          // The last forward step is the "main" action, so it gets the dark button.
          <button key={s} className={idx === forward.length - 1 && s !== "WAITER" ? "primary" : ""} onClick={() => changeStatus(o, s)}>
            {ACTION_LABEL[s] || s}
          </button>
        ))}
        {o.next_statuses.includes("CANCELLED") && (
          <button className="danger" onClick={() => { if (confirm(`Cancel order #${o.id}?`)) changeStatus(o, "CANCELLED"); }}>Cancel</button>
        )}
        {isUnpaid(o) && (
          <button onClick={() => { if (confirm(`Mark order #${o.id} (${pkr(o.total)}) as paid?`)) markPaid([o]); }}>💵 Mark paid</button>
        )}
      </div>
    </div>
  );
}
