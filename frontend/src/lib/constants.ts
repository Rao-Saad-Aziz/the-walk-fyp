export const STATUS_LABEL: Record<string, string> = {
  NEW: "New",
  WAITER: "Waiter sent",
  CONFIRMED: "Confirmed",
  PREPARING: "Preparing",
  READY: "Ready",
  SERVED: "Served",
  CANCELLED: "Cancelled",
};

// Button text for moving an order into each status. The backend decides which moves
// are allowed (order.next_statuses), so the UI never offers an invalid step.
export const ACTION_LABEL: Record<string, string> = {
  WAITER: "Send waiter",
  CONFIRMED: "Confirm",
  PREPARING: "Start preparing",
  READY: "Mark ready",
  SERVED: "Mark served",
  CANCELLED: "Cancel",
};

export const FINISHED = ["SERVED", "CANCELLED"];

/** An order still owed: not cancelled and not yet paid. */
export const isUnpaid = (o: { status: string; paid: boolean }) => o.status !== "CANCELLED" && !o.paid;

// Steps the customer sees while tracking. "Waiter sent" counts as still being at the first step.
export const TRACK_STEPS: [label: string, statuses: string[]][] = [
  ["Placed", ["NEW", "WAITER"]],
  ["Confirmed", ["CONFIRMED"]],
  ["Preparing", ["PREPARING"]],
  ["Ready", ["READY"]],
  ["Served", ["SERVED"]],
];

/** How often the order panels and customer tracking check for updates. */
export const POLL_MS = 10_000;
/** How often the customer screen reloads menus (sold-out items, open/closed). */
export const CATALOG_REFRESH_MS = 30_000;
/** Finished orders drop off the customer's "Your orders" list after this long. */
export const TRACK_MAX_AGE_MS = 12 * 60 * 60 * 1000;

// localStorage keys
export const STORE = {
  user: "walk-user",
  table: "walk-table",
  trackedOrders: "walk-orders",
  sound: "walk-sound",
} as const;

/**
 * Does a dish belong under a quick-filter chip? (The chips themselves come from the API and
 * are edited by the admin.) Drinks chips match by the item's type; others by keyword in the
 * dish's name or category, so "Zinger Burger" or anything in the "Burgers" category → 🍔 Burgers.
 */
export function chipMatches(chip: { keywords: string; drinks: boolean }, item: { name: string; category: string; kind: string }) {
  if (chip.drinks) return item.kind === "drink";
  const text = `${item.name} ${item.category}`.toLowerCase();
  return chip.keywords.split(",").map(w => w.trim()).some(w => w && text.includes(w));
}
