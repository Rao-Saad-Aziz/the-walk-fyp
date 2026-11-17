import { useRef } from "react";
import { animate, createDrawable } from "animejs";
import { isUnpaid } from "../lib/constants";
import type { Order } from "../lib/types";
import { pkr } from "../lib/utils";
import { useAnimeScope } from "../lib/motion";

/**
 * The customer's running bill for everything ordered from this device, across restaurants,
 * with a button to ask staff to bring the bill.
 */
export default function BillBox({ orders, onRequest }: { orders: Order[]; onRequest: () => void }) {
  const billable = orders.filter(o => o.status !== "CANCELLED");

  const unpaid = billable.filter(isUnpaid);
  const allPaid = unpaid.length === 0;
  const requested = unpaid.length > 0 && unpaid.every(o => o.bill_requested_at);
  const stillCooking = unpaid.some(o => o.status !== "SERVED");

  // One line per restaurant: what you owe each of them.
  const perRestaurant = new Map<string, number>();
  for (const o of unpaid) perRestaurant.set(o.restaurant_name, (perRestaurant.get(o.restaurant_name) || 0) + Number(o.total));
  const total = unpaid.reduce((sum, o) => sum + Number(o.total), 0);

  if (!billable.length) return null;
  if (allPaid) return <PaidMessage />;

  return (
    <div className={`bill-box ${requested ? "requested" : ""}`}>
      <b>Your bill</b>
      <ul className="bill-lines">
        {[...perRestaurant.entries()].map(([name, amount]) => (
          <li key={name}><span>{name}</span><span>{pkr(amount)}</span></li>
        ))}
        <li className="bill-total"><span>Total to pay</span><span>{pkr(total)}</span></li>
      </ul>
      {requested ? (
        <p className="sub">💳 Bill requested — a staff member is on the way. Ordered more since? Ask again to add it.</p>
      ) : (
        <>
          {stillCooking && <small className="sub">Some food is still on its way — you can still ask for the bill now.</small>}
          <button className="primary full" onClick={onRequest}>Request the bill</button>
        </>
      )}
      {requested && unpaid.some(o => !o.bill_requested_at) && <button onClick={onRequest}>Add new orders to the bill</button>}
    </div>
  );
}

/** "All paid" with a green tick that draws itself (anime.js SVG line drawing). */
function PaidMessage() {
  const ref = useRef<HTMLDivElement>(null);
  useAnimeScope(ref, () => {
    const box = ref.current!;
    // Selectors inside a scope only look inside its root (this box).
    const [circle, tick] = createDrawable(".paid-tick circle, .paid-tick path");
    animate(box, { scale: [0.96, 1], opacity: [0, 1], duration: 400, ease: "outQuad" });
    animate(circle, { draw: ["0 0", "0 1"], duration: 600, ease: "inOutQuad" });
    animate(tick, { draw: ["0 0", "0 1"], duration: 400, delay: 500, ease: "outQuad" });
  });
  return (
    <div className="bill-box paid" ref={ref}>
      <svg className="paid-tick" viewBox="0 0 40 40" width="34" height="34" aria-hidden="true">
        <circle cx="20" cy="20" r="17" />
        <path d="M12 21 l6 6 l11 -13" />
      </svg>
      <span>All paid — thank you for visiting THE WALK!</span>
    </div>
  );
}
