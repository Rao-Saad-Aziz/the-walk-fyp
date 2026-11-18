import { useEffect, useRef, useState } from "react";
import { animate, splitText, stagger } from "animejs";
import { api } from "../lib/api";
import { chipMatches, FINISHED, isUnpaid, POLL_MS, STORE } from "../lib/constants";
import { FoodFloaters, FoodWord } from "../components/FoodHeadline";
import type { CartLine, Item, Notify, Order, QuickFilter, Restaurant, Table } from "../lib/types";
import { mediaUrl } from "../lib/api";
import { pkr, readStored, removeStored, writeStored } from "../lib/utils";
import { bump, revealOnScroll, staggerIn, useAnimeScope } from "../lib/motion";
import AnimatedNumber from "../components/AnimatedNumber";
import { RatingBadge } from "../components/Stars";
import { useOrderTracking } from "../hooks/useOrderTracking";
import { RestaurantCard } from "../components/Common";
import BillBox from "../components/BillBox";
import MenuModal, { matchesQuery } from "../components/MenuModal";
import TableModal from "../components/TableModal";
import TrackCard from "../components/TrackCard";

type Props = {
  active: boolean; // false while staff are looking at their panel (state is kept, polling pauses)
  restaurants: Restaurant[];
  items: Item[];
  tables: Table[];
  quickFilters: QuickFilter[]; // the food chips under the search bar, in order (edited by the admin)
  refreshCatalog: () => void; // reload menus (e.g. after an order fails because something sold out)
  notify: Notify;
};

/** The table id saved on this device. Older versions saved it as plain text ("5"), newer as JSON, so accept both. */
function savedTableId(): string {
  const value = readStored<string | number>(STORE.table, "");
  return value === null || value === undefined ? "" : String(value);
}

/** The customer side: pick a table, browse restaurants, build a cart, order and track. */
export default function CustomerView({ active, restaurants, items, tables, quickFilters, refreshCatalog, notify }: Props) {
  const [tableId, setTableId] = useState<string>(savedTableId);
  const [showTableModal, setShowTableModal] = useState(() => !savedTableId());
  const [chosen, setChosen] = useState<Restaurant | null>(null);
  const [menuQuery, setMenuQuery] = useState(""); // search to pre-fill when a menu opens
  const [search, setSearch] = useState(""); // home-page search across all restaurants
  const [food, setFood] = useState<number | null>(null); // id of the picked food chip (burgers, drinks …)
  const [cart, setCart] = useState<CartLine[]>([]);
  const [orderNote, setOrderNote] = useState(""); // one note sent with every order in this checkout
  const [placing, setPlacing] = useState(false);
  const tracking = useOrderTracking(active, notify);
  const mainRef = useRef<HTMLElement>(null);
  const headlineRef = useRef<HTMLHeadingElement>(null);
  const cartIconRef = useRef<HTMLSpanElement>(null);

  // Home-page entrance, played whenever the customer screen is shown with menus loaded: the headline arrives word by
  // word, and each row of dishes/restaurants pops in when it scrolls into view. Everything runs inside
  // one anime.js scope (useAnimeScope), so leaving the page cleans it all up in one go.
  const ready = active && restaurants.length > 0;
  useAnimeScope(mainRef, () => {
    if (!ready || !headlineRef.current) return;
    const split = splitText(headlineRef.current, { words: true });
    animate(split.words, {
      opacity: [0, 1],
      translateY: ["0.5em", "0em"],
      rotate: [4, 0],
      duration: 700,
      delay: stagger(90),
      ease: "outExpo",
      onComplete: () => split.revert(), // put the plain text back afterwards
    });
    mainRef.current?.querySelectorAll(".dish-strip, .grid").forEach(group =>
      revealOnScroll(group, ".dish-card, .restaurant-card"));
  }, [ready]);

  const currentTable = tables.find(t => String(t.id) === tableId);

  // Forget a remembered table that has since been removed or switched off.
  useEffect(() => {
    if (!tableId || tables.length === 0) return;
    if (!tables.some(t => String(t.id) === tableId && t.active)) {
      setTableId("");
      removeStored(STORE.table);
      setShowTableModal(true);
    }
  }, [tables, tableId]);

  // Escape closes whichever pop-up is open.
  useEffect(() => {
    if (!active) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      setShowTableModal(false);
      setChosen(null);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active]);

  // Why each cart line can't be ordered right now (sold out, restaurant closed...), using the latest menu.
  const problems: Record<number, string> = {};
  for (const line of cart) {
    const fresh = items.find(i => i.id === line.item.id);
    const restaurant = restaurants.find(r => r.id === line.item.restaurant);
    if (!fresh || !restaurant) problems[line.item.id] = "no longer on the menu";
    else if (fresh.sold_out) problems[line.item.id] = "sold out";
    else if (!restaurant.is_open) problems[line.item.id] = `${restaurant.name} is closed`;
  }

  /** Open a restaurant's menu, optionally already searching for one dish. */
  function openMenu(restaurant: Restaurant, query = "") {
    setMenuQuery(query);
    setChosen(restaurant);
  }

  function chooseTable(id: string) {
    setTableId(id);
    writeStored(STORE.table, id);
    setShowTableModal(false);
    notify.flash(`Seated at Table ${tables.find(t => String(t.id) === id)?.number ?? ""}`);
  }

  function addToCart(item: Item) {
    requestAnimationFrame(() => bump(cartIconRef.current)); // cart bar icon bounces (when it's showing)
    setCart(old => old.some(l => l.item.id === item.id)
      ? old.map(l => (l.item.id === item.id ? { ...l, qty: l.qty + 1 } : l))
      : [...old, { item, qty: 1, note: "" }]);
  }

  function changeQty(itemId: number, delta: number) {
    setCart(old => old
      .map(l => (l.item.id === itemId ? { ...l, qty: l.qty + delta } : l))
      .filter(l => l.qty > 0));
  }

  function changeNote(itemId: number, note: string) {
    setCart(old => old.map(l => (l.item.id === itemId ? { ...l, note } : l)));
  }

  async function placeOrder() {
    if (placing) return;
    try {
      if (!tableId) {
        setShowTableModal(true);
        throw new Error("Please select your table first before placing an order.");
      }
      if (!cart.length) throw new Error("Add at least one item to your cart.");
      const blocked = cart.filter(l => problems[l.item.id]);
      if (blocked.length) {
        throw new Error(`Please remove ${blocked.map(l => `${l.item.name} (${problems[l.item.id]})`).join(", ")} from your cart first.`);
      }
      setPlacing(true);
      // Each restaurant receives its own order, so a cart can mix items from several restaurants.
      const restaurantIds = [...new Set(cart.map(l => l.item.restaurant))];
      const placed: string[] = [];
      for (const rid of restaurantIds) {
        const lines = cart.filter(l => l.item.restaurant === rid);
        const order = await api<Order>("/orders/", undefined, {
          method: "POST",
          body: JSON.stringify({
            table: Number(tableId),
            restaurant: rid,
            note: orderNote,
            items: lines.map(l => ({ menu_item: l.item.id, quantity: l.qty, note: l.note })),
          }),
        });
        placed.push(`#${order.id} (${restaurants.find(r => r.id === rid)?.name || "restaurant"})`);
        tracking.addOrder(order);
        setCart(old => old.filter(l => l.item.restaurant !== rid)); // keep what's left if a later order fails
      }
      setOrderNote("");
      notify.flash(`Order${placed.length > 1 ? "s" : ""} ${placed.join(", ")} placed for Table ${currentTable?.number ?? tableId}. Track progress under "Your orders" below.`);
      setChosen(null);
    } catch (e) {
      notify.fail(e);
      refreshCatalog(); // something may have sold out or closed since the menu was loaded
    } finally {
      setPlacing(false);
    }
  }

  const cartCount = cart.reduce((sum, l) => sum + l.qty, 0);
  const cartTotal = cart.reduce((sum, l) => sum + Number(l.item.price) * l.qty, 0);

  // Home page lists. Only show dishes from restaurants that are listed (active).
  const sponsored = restaurants.filter(r => r.sponsored);
  const others = restaurants.filter(r => !r.sponsored);
  const restaurantOf = (item: Item) => restaurants.find(r => r.id === item.restaurant);
  const listedItems = items.filter(i => i.available && restaurantOf(i));
  const featuredDishes = listedItems.filter(i => i.featured);
  const searching = search.trim() !== "";
  const matchedRestaurants = searching ? restaurants.filter(r => r.name.toLowerCase().includes(search.trim().toLowerCase())) : [];
  const matchedDishes = searching ? listedItems.filter(i => matchesQuery(i, search)) : [];
  // Only chips that have at least one dish to show right now.
  const chips = quickFilters.filter(chip => listedItems.some(item => chipMatches(chip, item)));
  const foodShortcut = chips.find(chip => chip.id === food);
  const foodDishes = foodShortcut ? listedItems.filter(item => chipMatches(foodShortcut, item)) : [];

  /** Show one kind of food (from a chip or the headline); scrolls the results into view. */
  function pickFood(key: number | null) {
    setFood(key);
    setSearch("");
    if (key) requestAnimationFrame(() => {
      const results = mainRef.current?.querySelector(".food-chips");
      results?.scrollIntoView({ behavior: "smooth", block: "start" });
      staggerIn(mainRef.current?.querySelectorAll(".search-results .dish-card") ?? [], { step: 40, distance: 12 });
    });
  }

  /** A small dish card; tapping it opens that restaurant's menu at the dish. */
  const dishCard = (item: Item) => {
    const r = restaurantOf(item)!;
    return (
      <button key={item.id} className={`dish-card ${item.sold_out || !r.is_open ? "unavailable" : ""}`} onClick={() => openMenu(r, item.name)}>
        {item.image ? <img src={mediaUrl(item.image)} alt="" /> : <span className="dish-card-placeholder">🍽️</span>}
        <span className="dish-card-text">
          <b>{item.name}</b>
          <small>{r.name}{item.rating_count > 0 && <> · <RatingBadge avg={item.avg_rating} count={item.rating_count} /></>}</small>
          <span>{pkr(item.price)}{item.sold_out ? " · Sold out" : !r.is_open ? " · Closed" : ""}</span>
        </span>
      </button>
    );
  };

  return (
    <main hidden={!active} ref={mainRef}>
      {active && showTableModal && (
        <TableModal tables={tables} currentTableId={tableId} onConfirm={chooseTable} onClose={() => setShowTableModal(false)} />
      )}

      <div className="hero">
        <p className="eyebrow">THE WALK · FOOD STREET</p>
        <FoodFloaters running={active} />
        {/* Only the fixed part is split into words for the entrance; the food word animates itself. */}
        <h1><span ref={headlineRef}>Your table. Your</span> <FoodWord running={active} chips={chips} onPick={pickFood} /></h1>
        <p>Explore food from the food street without leaving your seat.</p>
        <div className="table-active-indicator">
          {tableId ? (
            <>
              <span>📍 Current Table: <strong>Table {currentTable?.number}</strong></span>
              <button className="btn-change-table" onClick={() => setShowTableModal(true)}>Change Table</button>
            </>
          ) : (
            <>
              <span>⚠️ No table selected</span>
              <button className="btn-change-table" onClick={() => setShowTableModal(true)}>Select Table</button>
            </>
          )}
        </div>
      </div>

      {tracking.myOrders.length > 0 && (
        <section className="panel track-panel">
          <div className="section-head">
            <h2>Your orders</h2>
            {tracking.myOrders.some(o => FINISHED.includes(o.status) && !isUnpaid(o)) && <button onClick={tracking.clearFinished}>Clear finished</button>}
          </div>
          {tracking.myOrders.map((o, i) => (
            <TrackCard key={o.id} order={o} index={i} onReviewed={stars => {
              tracking.updateOrder(o.id, { review_rating: stars });
              notify.flash(`⭐ Thanks for reviewing ${o.restaurant_name}!`);
              refreshCatalog(); // so the restaurant's new average shows straight away
            }} />
          ))}
          <BillBox orders={tracking.myOrders} onRequest={tracking.requestBill} />
          <small className="sub">Updates automatically every {POLL_MS / 1000} seconds.</small>
        </section>
      )}

      <input
        type="search"
        className="home-search"
        value={search}
        placeholder="🔍 Search dishes or restaurants — e.g. burger, biryani, chai"
        aria-label="Search dishes or restaurants"
        onChange={e => { setSearch(e.target.value); setFood(null); }}
      />

      <div className="food-chips" role="group" aria-label="Quick food filters">
        {chips.map(f => (
          <button key={f.id} type="button" className={food === f.id ? "active" : ""} aria-pressed={food === f.id}
            onClick={e => { pickFood(food === f.id ? null : f.id); bump(e.currentTarget, 1.12); }}>
            {f.emoji && <span aria-hidden="true">{f.emoji}</span>} {f.label}
          </button>
        ))}
      </div>

      {foodShortcut ? (
        <section className="search-results">
          <div className="section-head">
            <h2>{foodShortcut.emoji} {foodShortcut.label} ({foodDishes.length})</h2>
            <button type="button" className="link-btn" onClick={() => pickFood(null)}>Show everything</button>
          </div>
          <div className="dish-grid">{foodDishes.map(dishCard)}</div>
        </section>
      ) : searching ? (
        <section className="search-results">
          {matchedRestaurants.length > 0 && (
            <>
              <h2>Restaurants</h2>
              <div className="grid">
                {matchedRestaurants.map(r => <RestaurantCard key={r.id} restaurant={r} onClick={() => openMenu(r)} />)}
              </div>
            </>
          )}
          <h2>Dishes ({matchedDishes.length})</h2>
          {matchedDishes.length === 0 ? (
            <p className="sub">No dishes match “{search}”.</p>
          ) : (
            <div className="dish-grid">{matchedDishes.map(dishCard)}</div>
          )}
        </section>
      ) : (
        <>
          {featuredDishes.length > 0 && (
            <>
              <h2>⭐ Featured dishes</h2>
              <div className="dish-strip">{featuredDishes.map(dishCard)}</div>
            </>
          )}

          {/* Sponsored restaurants get their own row at the top, so they're left out of the list below
              (they used to appear twice). */}
          {sponsored.length > 0 && (
            <>
              <h2>Sponsored restaurants</h2>
              <div className="grid">
                {sponsored.map(r => <RestaurantCard key={r.id} restaurant={r} onClick={() => openMenu(r)} />)}
              </div>
            </>
          )}

          {others.length > 0 && (
            <>
              <h2>{sponsored.length ? "More restaurants" : "All restaurants"}</h2>
              <div className="grid">
                {others.map(r => <RestaurantCard key={r.id} restaurant={r} onClick={() => openMenu(r)} />)}
              </div>
            </>
          )}
        </>
      )}

      {active && chosen && (
        <MenuModal
          key={chosen.id}
          restaurant={restaurants.find(r => r.id === chosen.id) ?? chosen}
          items={items.filter(i => i.restaurant === chosen.id && i.available)}
          cart={cart}
          problems={problems}
          restaurants={restaurants}
          initialQuery={menuQuery}
          tableNumber={currentTable?.number}
          orderNote={orderNote}
          placing={placing}
          onAdd={addToCart}
          onChangeQty={changeQty}
          onChangeNote={changeNote}
          onChangeOrderNote={setOrderNote}
          onPlaceOrder={placeOrder}
          onClose={() => setChosen(null)}
        />
      )}

      {active && cart.length > 0 && !chosen && (
        <div className="sticky-cart-bar">
          <span><span ref={cartIconRef} className="cart-icon">🛒</span> <strong>{cartCount} items</strong> · <AnimatedNumber value={cartTotal} format={pkr} /></span>
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={() => {
              const first = restaurants.find(r => r.id === cart[0]?.item.restaurant);
              if (first) openMenu(first);
            }}>View Menu / Cart</button>
            <button style={{ background: "#111", color: "#fff", border: "1px solid #555" }} onClick={placeOrder} disabled={placing}>Place Order</button>
          </div>
        </div>
      )}
    </main>
  );
}
