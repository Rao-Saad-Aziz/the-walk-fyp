import { useEffect, useRef } from "react";
import { animate, createTimeline } from "animejs";
import { isUnpaid } from "../lib/constants";
import type { LiveStatus, Order } from "../lib/types";
import { pkr } from "../lib/utils";
import { useAnimeScope } from "../lib/motion";

type MarkPaid = (orders: Order[], celebrate?: () => Promise<void>) => void;

/**
 * Tables waiting for their bill. Orders the customer asked to pay are grouped by table, so
 * one table's food from several restaurants shows as a single combined bill.
 * The admin sees (and settles) the whole bill; a restaurant only sees its own share,
 * because the server only ever sends a restaurant its own orders.
 */
export default function BillsPanel({ orders, markPaid, live, showRestaurant = false }: {
  orders: Order[];
  markPaid: MarkPaid;
  live: LiveStatus;
  showRestaurant?: boolean;
}) {
  const waiting = orders.filter(o => o.bill_requested_at && isUnpaid(o));

  // Group by table number, oldest request first.
  const byTable = new Map<number, Order[]>();
  for (const o of [...waiting].sort((a, b) => a.bill_requested_at!.localeCompare(b.bill_requested_at!))) {
    byTable.set(o.table_number, [...(byTable.get(o.table_number) || []), o]);
  }
  const groupKey = (table: number, list: Order[]) => `${table}:${list[0].id}`;

  // Bills already waiting when the panel first synced appear quietly; ones requested later drop in
  // with a glow. (This component stays mounted even while it shows nothing, so the memory survives.)
  const seen = useRef<Set<string> | null>(null);
  const keys = [...byTable.entries()].map(([table, list]) => groupKey(table, list));
  if (seen.current === null && live.lastSync) seen.current = new Set(keys);
  useEffect(() => { keys.forEach(k => seen.current?.add(k)); });

  if (!waiting.length) return null;

  return (
    <section className="panel bills-panel">
      <div className="section-head">
        <h2>💳 Bills requested</h2>
        <span>{byTable.size} table{byTable.size === 1 ? "" : "s"} waiting</span>
      </div>
      {[...byTable.entries()].map(([table, list]) => {
        const key = groupKey(table, list);
        return (
          <BillCard key={key} table={table} list={list} showRestaurant={showRestaurant} markPaid={markPaid}
            arrivedLive={seen.current !== null && !seen.current.has(key)} />
        );
      })}
    </section>
  );
}

function BillCard({ table, list, arrivedLive, showRestaurant, markPaid }: {
  table: number;
  list: Order[];
  arrivedLive: boolean;
  showRestaurant: boolean;
  markPaid: MarkPaid;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const total = list.reduce((sum, o) => sum + Number(o.total), 0);
  const since = new Date(list[0].bill_requested_at!).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  const scope = useAnimeScope(ref, self => {
    const card = ref.current!;
    if (arrivedLive) {
      animate(card, { opacity: [0, 1], translateY: [-24, 0], duration: 650, ease: "outBack(1.6)" });
      animate(card, {
        backgroundColor: ["#ffe27a", "#ffffff"],
        duration: 1800,
        ease: "outQuad",
        onComplete: () => card.style.removeProperty("background-color"),
      });
    }
    // A timeline runs steps in order: the PAID stamp lands, the card turns green, a short pause, then it folds away.
    self.add("stampAndFold", () => new Promise<void>(done => {
      createTimeline({ onComplete: () => done() })
        .add(card.querySelector(".paid-stamp")!, { opacity: [0, 1], scale: [2.6, 1], rotate: [-30, -12], duration: 420, ease: "outBack(1.7)" })
        .add(card, { backgroundColor: "#f2fbf4", borderColor: "#bfe5c8", duration: 300, ease: "outQuad" }, "<<") // same time as the stamp
        .add(card, {
          height: [card.offsetHeight, 0],
          opacity: [1, 0],
          paddingTop: 0,
          paddingBottom: 0,
          marginTop: 0,
          duration: 450,
          ease: "inOutQuad",
          onBegin: () => { card.style.overflow = "hidden"; },
        }, "+=650"); // pause so the stamp can be read
    }));
  });

  function pay() {
    if (!confirm(`Collected ${pkr(total)} from Table ${table}? Mark as paid.`)) return;
    // Without the method (e.g. "reduce motion" is on) we skip straight to refreshing the list.
    const stamp = scope.current?.methods.stampAndFold as (() => Promise<void>) | undefined;
    markPaid(list, stamp);
  }

  return (
    <div className="bill-card" ref={ref}>
      <span className="paid-stamp" aria-hidden="true">PAID</span>
      <div className="bill-card-head">
        <b>Table {table}</b>
        <small className="sub">asked at {since}</small>
      </div>
      <ul className="bill-lines">
        {list.map(o => (
          <li key={o.id}>
            <span>Order #{o.id}{showRestaurant && ` · ${o.restaurant_name}`}{o.status !== "SERVED" && <small className="sub-inline"> (not served yet)</small>}</span>
            <span>{pkr(o.total)}</span>
          </li>
        ))}
      </ul>
      <div className="bill-card-foot">
        <b>Total {pkr(total)}</b>
        <button className="primary" onClick={pay}>💵 Mark paid</button>
      </div>
    </div>
  );
}
