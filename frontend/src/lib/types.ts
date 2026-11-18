export type Role = "admin" | "restaurant";

export type User = {
  token: string;
  role: Role;
  username: string;
  restaurant_id?: number;
  restaurant_name?: string;
};

export type Restaurant = {
  id: number;
  name: string;
  username?: string; // only sent to admins
  banner?: string | null;
  sponsored: boolean;
  ranking: number;
  active: boolean;
  is_open: boolean; // false = closed for orders right now (still listed)
  avg_rating: number | null; // from customer reviews, e.g. 4.8 (null = no reviews yet)
  rating_count: number;
};

export type Item = {
  id: number;
  restaurant: number;
  name: string;
  category: string;
  description: string;
  price: string;
  image?: string | null;
  featured: boolean;
  available: boolean; // false = hidden from customers
  sold_out: boolean; // shown, but can't be ordered right now
  kind: "food" | "drink"; // drinks get their own section ("Drinks & extras") and their own panel for restaurants
  avg_rating: number | null; // from dish stars in reviews
  rating_count: number;
};

export type Table = { id: number; number: number; active: boolean };

/** A quick-filter chip under the customer search bar ("🍔 Burgers"), managed by the admin. */
export type QuickFilter = {
  id: number;
  label: string;
  emoji: string;
  keywords: string; // "burger, zinger": a dish matches if its name or category contains one of these
  drinks: boolean; // true = matches every drink instead of keywords
  position: number;
};

export type OrderLine = {
  id: number;
  menu_item: number;
  menu_item_name?: string;
  quantity: number;
  unit_price: string;
  note: string;
};

export type Order = {
  id: number;
  table: number;
  table_number: number;
  restaurant: number;
  restaurant_name: string;
  status: string;
  next_statuses: string[];
  total: string;
  note: string;
  created_at: string;
  tracking_code?: string; // only returned to the customer who placed the order
  items: OrderLine[];
  bill_requested_at: string | null; // set when the customer asked for the bill
  paid: boolean;
  paid_at: string | null;
  review_rating: number | null; // stars the customer gave this order, null = not reviewed yet
};

export type CartLine = { item: Item; qty: number; note: string };

/** Shared way for any screen to show a success message or an error. */
export type Notify = {
  flash: (message: string) => void;
  fail: (error: unknown) => void;
};

/** State of the live order feed shown in the Orders panel. */
export type LiveStatus = {
  lastSync: Date | null;
  offline: boolean;
  soundOn: boolean;
  toggleSound: () => void;
};

/** GET /api/reports/sales/ (admin only). Money values are strings like "1499.00". */
export type SalesReport = {
  range_days: number; // 0 = all time
  time_zone: string;
  summary: { orders: number; revenue: string; collected: string; outstanding: string; average_order: string; cancelled: number };
  by_day: { date: string; orders: number; revenue: string }[];
  by_restaurant: { restaurant: string; orders: number; revenue: string }[];
  best_sellers: { item: string; restaurant: string; quantity: number; revenue: string }[];
  busy_hours: { hour: number; orders: number }[];
};

/** One customer review. Staff-only fields are present when loaded with ?manage=1. */
export type Review = {
  id: number;
  rating: number;
  comment: string;
  name: string;
  photo: string | null;
  created_at: string;
  verified: boolean;
  dishes: { name: string; rating: number }[];
  reply: string;
  reply_at: string | null;
  hidden?: boolean;
  order?: number;
  restaurant?: number;
  restaurant_name?: string;
};

/** GET /api/reviews/ — a page of reviews plus the overall summary. */
export type ReviewPage = {
  summary: { average: number | null; count: number; distribution: Record<string, number> };
  results: Review[];
  has_more: boolean;
  page: number;
};
