import { useLayoutEffect, useRef, useState } from "react";
import { mediaUrl } from "../lib/api";
import type { CartLine, Item, Restaurant } from "../lib/types";
import { pkr } from "../lib/utils";
import { bump, flyToCart, playFlip, recordPositions, staggerIn, useAnimeScope } from "../lib/motion";
import AnimatedNumber from "./AnimatedNumber";
import ReviewsList from "./ReviewsList";
import { RatingBadge } from "./Stars";
import { CloseButton } from "./Common";

type Props = {
  restaurant: Restaurant;
  items: Item[]; // this restaurant's items that are shown on the menu
  cart: CartLine[];
  problems: Record<number, string>; // item id → why it can't be ordered right now
  restaurants: Restaurant[]; // to name other restaurants in a mixed cart
  initialQuery?: string; // e.g. the dish the customer searched for on the home page
  tableNumber?: number;
  orderNote: string;
  placing: boolean;
  onAdd: (item: Item) => void;
  onChangeQty: (itemId: number, delta: number) => void;
  onChangeNote: (itemId: number, note: string) => void;
  onChangeOrderNote: (note: string) => void;
  onPlaceOrder: () => void;
  onClose: () => void;
};

/** Does this item match what the customer typed? Checks name, category and description. */
export function matchesQuery(item: Item, query: string) {
  const q = query.trim().toLowerCase();
  return !q || [item.name, item.category, item.description].some(text => text.toLowerCase().includes(q));
}

/** Group items by category, keeping categories in the order the restaurant first used them. */
function groupByCategory(items: Item[]) {
  const groups = new Map<string, Item[]>();
  for (const item of items) groups.set(item.category, [...(groups.get(item.category) || []), item]);
  return [...groups.entries()];
}

/** A restaurant's menu in a pop-up, with the cart (and notes for the kitchen) at the bottom. */
export default function MenuModal(props: Props) {
  const { restaurant, items, cart, problems, restaurants, tableNumber, orderNote, placing } = props;
  const [noteOpen, setNoteOpen] = useState<Record<number, boolean>>({});
  const [query, setQuery] = useState(props.initialQuery || "");
  const bodyRef = useRef<HTMLDivElement>(null);
  const modalRef = useRef<HTMLDivElement>(null);
  const beforeSearch = useRef<Map<string, DOMRect> | null>(null);

  // All of the menu's animations live in one anime.js scope, cleaned up when the menu closes.
  // Opening: dishes appear one after another. "flip" is a scope method used when searching (below).
  const scope = useAnimeScope(modalRef, self => {
    if (bodyRef.current) staggerIn(bodyRef.current.querySelectorAll(".menu-section h3, .menu-item, .drink-row"));
    self.add("flip", (before: Map<string, DOMRect>) => playFlip(bodyRef.current, ".menu-item, .drink-row", before));
  });

  // Searching: remember where each dish was, then (after React re-renders) glide them to their new spots.
  function changeQuery(next: string) {
    beforeSearch.current = recordPositions(bodyRef.current, ".menu-item, .drink-row");
    setQuery(next);
  }
  useLayoutEffect(() => {
    if (!beforeSearch.current) return;
    scope.current?.methods.flip?.(beforeSearch.current); // not there when "reduce motion" is on
    beforeSearch.current = null;
  }, [query]);

  /** Add to cart, and fly the dish (or drink) picture into the cart summary at the bottom. */
  function addWithFlight(item: Item, button: HTMLElement) {
    const picture = button.closest(".menu-item, .drink-row, .upsell-drink")?.querySelector(".menu-item-media, .drink-thumb") ?? null;
    props.onAdd(item);
    // Wait a frame so the cart footer exists (it appears with the first item). The flying copy lives
    // outside the menu and removes itself on landing, so it's deliberately not part of the scope.
    requestAnimationFrame(() => {
      const modal = modalRef.current;
      flyToCart(picture, modal?.querySelector(".cart-inline-summary") ?? null);
      bump(modal?.querySelector(".cart-inline-summary b"), 1.12);
    });
  }

  // Featured dishes get their own section at the top; while searching, everything is shown by category.
  // Drinks are kept apart from the food in their own "Drinks & extras" section.
  const searching = query.trim() !== "";
  const matching = items.filter(item => matchesQuery(item, query));
  const foods = matching.filter(item => item.kind !== "drink");
  const drinks = matching.filter(item => item.kind === "drink");
  const featured = searching ? [] : foods.filter(item => item.featured);
  const categories = groupByCategory(searching ? foods : foods.filter(item => !item.featured));

  // "Add a drink?" in the cart: shown once there's food from this restaurant in the cart but no drink yet.
  const orderableDrinks = restaurant.is_open ? items.filter(item => item.kind === "drink" && !item.sold_out) : [];
  const mine = cart.filter(line => line.item.restaurant === restaurant.id);
  const offerDrinks = orderableDrinks.length > 0 && mine.some(line => line.item.kind !== "drink") && !mine.some(line => line.item.kind === "drink");

  function jumpTo(sectionId: string) {
    bodyRef.current?.querySelector(`#${sectionId}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function renderItem(item: Item) {
    const inCart = cart.find(line => line.item.id === item.id)?.qty || 0;
    const canOrder = restaurant.is_open && !item.sold_out;
    return (
      <div className={`menu-item ${item.sold_out ? "sold-out" : ""}`} key={item.id} data-flip-id={item.id}>
        <div className="menu-item-media">
          {item.image ? <img src={mediaUrl(item.image)} alt={item.name} className="menu-item-pic" /> : <span className="menu-item-placeholder">🍽️</span>}
        </div>
        <div className="menu-item-details">
          <b>{item.featured && <span title="Featured" aria-label="Featured">⭐ </span>}{item.name}</b>
          <p>{item.category}{item.rating_count > 0 && <> · <RatingBadge avg={item.avg_rating} count={item.rating_count} /></>}{item.sold_out && <span className="sold-out-badge">Sold out</span>}</p>
          {item.description && <p className="item-desc">{item.description}</p>}
          <strong>{pkr(item.price)}</strong>
        </div>
        <button onClick={e => addWithFlight(item, e.currentTarget)} disabled={!canOrder}>
          {item.sold_out ? "Sold out" : !restaurant.is_open ? "Closed" : inCart > 0 ? `+ Add (${inCart})` : "Add"}
        </button>
      </div>
    );
  }

  /** A drink: compact row with a quantity stepper, in its own section below the food. */
  function renderDrink(item: Item) {
    const inCart = cart.find(line => line.item.id === item.id)?.qty || 0;
    const canOrder = restaurant.is_open && !item.sold_out;
    return (
      <div className={`drink-row ${item.sold_out ? "sold-out" : ""}`} key={item.id} data-flip-id={item.id}>
        <span className="drink-thumb">{item.image ? <img src={mediaUrl(item.image)} alt="" /> : "🥤"}</span>
        <span className="drink-info">
          <b>{item.name}</b>
          {item.description && <small>{item.description}</small>}
          {item.sold_out && <span className="sold-out-badge">Sold out</span>}
        </span>
        <strong className="drink-price">{pkr(item.price)}</strong>
        {inCart > 0 ? (
          <span className="cart-qty">
            <button type="button" className="cart-chip-qty-btn" onClick={() => props.onChangeQty(item.id, -1)} aria-label={`Remove one ${item.name}`}>-</button>
            <b>{inCart}</b>
            <button type="button" className="cart-chip-qty-btn" onClick={e => addWithFlight(item, e.currentTarget)} disabled={!canOrder} aria-label={`Add one ${item.name}`}>+</button>
          </span>
        ) : (
          <button type="button" onClick={e => addWithFlight(item, e.currentTarget)} disabled={!canOrder}>
            {item.sold_out ? "Sold out" : !restaurant.is_open ? "Closed" : "+ Add"}
          </button>
        )}
      </div>
    );
  }

  const cartCount = cart.reduce((sum, line) => sum + line.qty, 0);
  const cartTotal = cart.reduce((sum, line) => sum + Number(line.item.price) * line.qty, 0);
  const restaurantCount = new Set(cart.map(line => line.item.restaurant)).size;
  const hasProblems = cart.some(line => problems[line.item.id]);
  const tableLabel = `Table ${tableNumber ?? "not selected"}`;

  return (
    <div className="modal-overlay" onClick={props.onClose}>
      <div className="menu-modal" ref={modalRef} onClick={e => e.stopPropagation()} role="dialog" aria-label={`${restaurant.name} menu`}>
        {restaurant.banner ? (
          <div className="menu-modal-banner">
            <img src={mediaUrl(restaurant.banner)} alt={restaurant.name} className="menu-modal-banner-img" />
            <div className="menu-modal-banner-overlay">
              {restaurant.sponsored && <span className="sponsored-tag">SPONSORED</span>}
              <h2>{restaurant.name}</h2>
              <p>{tableLabel} • Fresh Food Street Menu {restaurant.rating_count > 0 && <RatingBadge avg={restaurant.avg_rating} count={restaurant.rating_count} onClick={() => jumpTo("cat-reviews")} />}</p>
            </div>
            <CloseButton onClick={props.onClose} label="Close menu" />
          </div>
        ) : (
          <div className="menu-modal-header-simple">
            <div>
              <h2>{restaurant.name}</h2>
              <small style={{ color: "#777" }}>{tableLabel} {restaurant.rating_count > 0 && <RatingBadge avg={restaurant.avg_rating} count={restaurant.rating_count} onClick={() => jumpTo("cat-reviews")} />}</small>
            </div>
            <CloseButton onClick={props.onClose} label="Close menu" style={{ position: "static" }} />
          </div>
        )}

        {!restaurant.is_open && (
          <div className="closed-notice">🔴 {restaurant.name} isn't taking orders right now. You can still look at the menu.</div>
        )}

        {items.length > 0 && (
          <div className="menu-tools">
            <input
              type="search"
              className="menu-search"
              value={query}
              placeholder={`Search ${restaurant.name}'s menu…`}
              aria-label="Search this menu"
              onChange={e => changeQuery(e.target.value)}
            />
            {!searching && (
              <div className="category-chips">
                {featured.length > 0 && <button type="button" onClick={() => jumpTo("cat-featured")}>⭐ Featured</button>}
                {categories.map(([name], i) => <button type="button" key={name} onClick={() => jumpTo(`cat-${i}`)}>{name}</button>)}
                {drinks.length > 0 && <button type="button" onClick={() => jumpTo("cat-drinks")}>🥤 Drinks</button>}
                <button type="button" onClick={() => jumpTo("cat-reviews")}>★ Reviews</button>
              </div>
            )}
          </div>
        )}

        <div className="menu-modal-body" ref={bodyRef}>
          {items.length === 0 ? (
            <div className="empty-menu-msg">🍽️ No available menu items found for this restaurant yet.</div>
          ) : matching.length === 0 ? (
            <div className="empty-menu-msg">🔍 Nothing on this menu matches “{query}”. <button type="button" className="link-btn" onClick={() => changeQuery("")}>Show full menu</button></div>
          ) : (
            <>
              {featured.length > 0 && (
                <section className="menu-section featured" id="cat-featured">
                  <h3>⭐ Featured</h3>
                  <div className="menu-modal-grid">{featured.map(renderItem)}</div>
                </section>
              )}
              {categories.map(([name, list], i) => (
                <section className="menu-section" id={`cat-${i}`} key={name}>
                  <h3>{name} <small>({list.length})</small></h3>
                  <div className="menu-modal-grid">{list.map(renderItem)}</div>
                </section>
              ))}
              {drinks.length > 0 && (
                <section className="menu-section drinks-section" id="cat-drinks">
                  <h3>🥤 Drinks &amp; extras <small>({drinks.length})</small></h3>
                  <div className="drink-list">{drinks.map(renderDrink)}</div>
                </section>
              )}
            </>
          )}
          {!searching && (
            <section className="menu-section menu-reviews" id="cat-reviews">
              <h3>★ Customer reviews</h3>
              <ReviewsList restaurantId={restaurant.id} emptyText="No reviews yet — order, enjoy, and be the first to rate it!" />
            </section>
          )}
        </div>

        {cart.length > 0 && (
          <div className="menu-modal-footer">
            <div className="cart-inline-summary">
              <b>Your Cart ({cartCount} items)</b>
              <span style={{ fontSize: 15, fontWeight: 700 }}>Total: <AnimatedNumber value={cartTotal} format={pkr} /></span>
            </div>

            <div className="cart-lines">
              {cart.map(line => {
                const problem = problems[line.item.id];
                const showNote = noteOpen[line.item.id] || !!line.note;
                return (
                  <div className={`cart-line ${problem ? "has-problem" : ""}`} key={line.item.id}>
                    <div className="cart-line-main">
                      <span className="cart-line-name">
                        {line.item.name}
                        {restaurantCount > 1 && <small> · {restaurants.find(r => r.id === line.item.restaurant)?.name}</small>}
                        {problem && <small className="cart-line-problem"> — {problem}</small>}
                      </span>
                      {!showNote && (
                        <button type="button" className="link-btn" onClick={() => setNoteOpen({ ...noteOpen, [line.item.id]: true })}>+ note</button>
                      )}
                      <span className="cart-qty">
                        <button type="button" className="cart-chip-qty-btn" onClick={() => props.onChangeQty(line.item.id, -1)} aria-label={`Remove one ${line.item.name}`}>-</button>
                        <b>{line.qty}</b>
                        <button type="button" className="cart-chip-qty-btn" onClick={() => props.onChangeQty(line.item.id, 1)} disabled={!!problem} aria-label={`Add one ${line.item.name}`}>+</button>
                      </span>
                    </div>
                    {showNote && (
                      <input
                        className="cart-line-note"
                        value={line.note}
                        maxLength={140}
                        placeholder={`Note for ${line.item.name}, e.g. no onions`}
                        onChange={e => props.onChangeNote(line.item.id, e.target.value)}
                        autoFocus={noteOpen[line.item.id] && !line.note}
                      />
                    )}
                  </div>
                );
              })}
            </div>

            {offerDrinks && (
              <div className="upsell" aria-label="Add a drink">
                <span className="upsell-title">🥤 Add a drink?</span>
                <div className="upsell-list">
                  {orderableDrinks.map(drink => (
                    <button type="button" key={drink.id} className="upsell-drink" onClick={e => addWithFlight(drink, e.currentTarget)}>
                      <span className="drink-thumb">{drink.image ? <img src={mediaUrl(drink.image)} alt="" /> : "🥤"}</span>
                      <span>{drink.name}<small>{pkr(drink.price)}</small></span>
                      <b aria-hidden="true">+</b>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <textarea
              className="order-note-input"
              value={orderNote}
              maxLength={300}
              rows={2}
              placeholder="Anything else the kitchen should know? (allergies, spice level…)"
              onChange={e => props.onChangeOrderNote(e.target.value)}
            />

            {restaurantCount > 1 && (
              <small style={{ color: "#666" }}>Your cart has items from {restaurantCount} restaurants — each restaurant will receive its own order.</small>
            )}
            {hasProblems && <small className="cart-line-problem">Some items can't be ordered right now — remove them to continue.</small>}
            <div style={{ display: "flex", gap: 10 }}>
              <button className="primary full" onClick={props.onPlaceOrder} disabled={hasProblems || placing}>
                {placing ? "Placing order…" : `${restaurantCount > 1 ? `Place ${restaurantCount} orders` : "Place order"} for Table ${tableNumber ?? "?"}`}
              </button>
              <button type="button" onClick={props.onClose}>Close</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
