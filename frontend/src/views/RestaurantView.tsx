import { useState } from "react";
import { api, mediaUrl } from "../lib/api";
import type { Item, LiveStatus, Notify, Order, QuickFilter, Restaurant, User } from "../lib/types";
import { checkImage, IMAGE_ACCEPT, pkr } from "../lib/utils";
import { ImageUploadButton, Stat } from "../components/Common";
import MenuItemRow from "../components/MenuItemRow";
import DrinksPanel from "../components/DrinksPanel";
import BillsPanel from "../components/BillsPanel";
import OrdersPanel from "../components/OrdersPanel";
import PasswordForm from "../components/PasswordForm";
import ReviewsPanel from "../components/ReviewsPanel";
import { flip } from "../lib/motion";
import { chipMatches } from "../lib/constants";

type Props = {
  user: User;
  restaurant?: Restaurant;
  items: Item[];
  quickFilters: QuickFilter[]; // the admin's food chips; offered as category suggestions
  orders: Order[];
  live: LiveStatus;
  changeStatus: (order: Order, status: string) => void;
  markPaid: (orders: Order[], celebrate?: () => Promise<void>) => void;
  reload: () => Promise<void>;
  onTokenChange: (token: string) => void;
  notify: Notify;
};

/** A restaurant's own workspace: open/closed, banner, menu, orders. It only ever sees its own data. */
export default function RestaurantView({ user, restaurant, items, quickFilters, orders, live, changeStatus, markPaid, reload, onTokenChange, notify }: Props) {
  const [itemName, setItemName] = useState("");
  const [itemPrice, setItemPrice] = useState("");
  const [itemCategory, setItemCategory] = useState("Main");
  const [itemDesc, setItemDesc] = useState("");
  const [itemImage, setItemImage] = useState<File | null>(null);
  const [itemPreview, setItemPreview] = useState<string | null>(null);

  /** Run an API change, then reload. Returns whether it worked. */
  async function run(action: () => Promise<unknown>, success?: string) {
    try {
      await action();
      await reload();
      if (success) notify.flash(success);
      return true;
    } catch (e) {
      notify.fail(e);
      return false;
    }
  }

  const call = (path: string, method: string, body?: unknown) =>
    api(path, user.token, { method, body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body) });

  const isOpen = restaurant?.is_open ?? true;

  function toggleOpen() {
    if (!user.restaurant_id) return;
    if (isOpen && !confirm("Close for orders? Customers will still see your menu but can't order until you reopen.")) return;
    run(() => call(`/restaurants/${user.restaurant_id}/`, "PATCH", { is_open: !isOpen }),
      isOpen ? "You're now closed for orders." : "You're open — customers can order again.");
  }

  function uploadBanner(file: File) {
    if (!user.restaurant_id) return;
    run(async () => {
      checkImage(file);
      const form = new FormData();
      form.append("banner", file);
      await call(`/restaurants/${user.restaurant_id}/`, "PATCH", form);
    }, "Restaurant banner updated.");
  }

  function pickNewItemImage(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] || null;
    e.target.value = "";
    if (!file) return;
    try {
      checkImage(file);
    } catch (err) {
      notify.fail(err);
      return;
    }
    if (itemPreview) URL.revokeObjectURL(itemPreview);
    setItemImage(file);
    setItemPreview(URL.createObjectURL(file));
  }

  function clearNewItemImage() {
    if (itemPreview) URL.revokeObjectURL(itemPreview);
    setItemImage(null);
    setItemPreview(null);
  }

  function addItem(e: React.FormEvent) {
    e.preventDefault();
    run(async () => {
      const form = new FormData();
      form.append("name", itemName);
      form.append("price", itemPrice);
      form.append("category", itemCategory);
      form.append("description", itemDesc);
      form.append("available", "true");
      form.append("featured", "false");
      if (itemImage) form.append("image", itemImage);
      await call("/menu-items/", "POST", form);
      setItemName("");
      setItemPrice("");
      setItemDesc("");
      clearNewItemImage();
    }, "Menu item added.");
  }

  const updateItem = (item: Item, changes: Partial<Item>, success?: string) =>
    run(() => call(`/menu-items/${item.id}/`, "PATCH", changes), success);

  function uploadItemPic(item: Item, file: File) {
    run(async () => {
      checkImage(file);
      const form = new FormData();
      form.append("image", file);
      await call(`/menu-items/${item.id}/`, "PATCH", form);
    }, "Picture updated.");
  }

  function deleteItem(item: Item) {
    if (!confirm(`Delete ${item.name}?`)) return;
    run(() => call(`/menu-items/${item.id}/`, "DELETE"), "Menu item deleted.");
  }

  // Food and drinks are managed in separate panels.
  const foods = items.filter(i => i.kind !== "drink");
  const drinks = items.filter(i => i.kind === "drink");
  const pending = orders.filter(o => o.status === "NEW" || o.status === "WAITER").length;
  const sales = orders.filter(o => o.status !== "CANCELLED").reduce((sum, o) => sum + Number(o.total), 0);
  const visibleItems = items.filter(i => i.available);
  const soldOutCount = visibleItems.filter(i => i.sold_out).length;
  // Category suggestions: the admin's chip names first, then categories this restaurant already uses.
  const categorySuggestions = [...new Set([...quickFilters.filter(c => !c.drinks).map(c => c.label), ...foods.map(i => i.category)])];
  // Which customer chips the dish being typed will show under, e.g. "🍛 Biryani".
  const newItemChips = itemName || itemCategory
    ? quickFilters.filter(c => chipMatches(c, { name: itemName, category: itemCategory, kind: "food" }))
    : [];

  return (
    <main>
      <div className="title">
        <p className="eyebrow">RESTAURANT WORKSPACE</p>
        <h1>{user.restaurant_name}</h1>
        <p>Signed in as @{user.username}. Your data is isolated from other restaurants.</p>
      </div>

      <section className={`panel open-toggle ${isOpen ? "is-open" : "is-closed"}`}>
        <div>
          <b>{isOpen ? "🟢 Open — taking orders" : "🔴 Closed — not taking orders"}</b>
          <small className="sub">{isOpen ? "Customers can order from your menu now." : "Customers can still browse your menu, but ordering is switched off."}</small>
        </div>
        <button className={isOpen ? "" : "primary"} onClick={toggleOpen}>{isOpen ? "Close for orders" : "Open for orders"}</button>
      </section>

      <div className="stats">
        <Stat title="Your orders" value={String(orders.length)} />
        <Stat title="Pending" value={String(pending)} />
        <Stat title="Sales (non-cancelled)" value={pkr(sales)} />
      </div>

      {visibleItems.length > 0 && (
        <section className="panel">
          <div className="section-head">
            <h2>Quick stock</h2>
            <span>{soldOutCount ? `${soldOutCount} sold out` : "Everything in stock"}</span>
          </div>
          <p className="sub" style={{ marginTop: 0 }}>Running out of something? Tap it to mark it sold out; tap again when it's back.</p>
          <div className="stock-chips">
            {visibleItems.map(item => (
              <button
                key={item.id}
                className={`stock-chip ${item.sold_out ? "sold" : ""}`}
                aria-pressed={item.sold_out}
                onClick={e => { flip(e.currentTarget); updateItem(item, { sold_out: !item.sold_out }, item.sold_out ? `${item.name} is back in stock.` : `${item.name} marked sold out.`); }}
              >
                {item.sold_out ? "⛔" : "✅"} {item.name}
              </button>
            ))}
          </div>
        </section>
      )}

      <BillsPanel orders={orders} markPaid={markPaid} live={live} />
      <OrdersPanel orders={orders} changeStatus={changeStatus} markPaid={markPaid} live={live} />
      <ReviewsPanel user={user} notify={notify} />

      <section className="panel">
        <div className="section-head">
          <h2>Your menu</h2>
          <span>{foods.length} items</span>
        </div>
        {foods.map(item => (
          <MenuItemRow
            key={item.id}
            item={item}
            onSave={changes => updateItem(item, changes, `${changes.name || item.name} updated.`)}
            onToggle={(field, value) => updateItem(item, { [field]: value })}
            onUploadPic={file => uploadItemPic(item, file)}
            onDelete={() => deleteItem(item)}
          />
        ))}
      </section>

      <DrinksPanel
        drinks={drinks}
        create={form => run(() => call("/menu-items/", "POST", form), `${form.get("name")} added to your drinks.`)}
        actions={{
          onSave: (item, changes) => updateItem(item, changes, `${changes.name || item.name} updated.`),
          onToggle: (item, field, value) => updateItem(item, { [field]: value }),
          onUploadPic: uploadItemPic,
          onDelete: deleteItem,
        }}
        onError={message => notify.fail(new Error(message))}
      />

      <section className="panel">
        <h2>Add menu item</h2>
        <form className="form-grid" onSubmit={addItem}>
          <label>Item name<input value={itemName} onChange={e => setItemName(e.target.value)} required placeholder="Special Burger" /></label>
          <label>Price (PKR)<input type="number" min="1" step="0.01" value={itemPrice} onChange={e => setItemPrice(e.target.value)} required placeholder="750" /></label>
          <label>Category<input list="category-suggestions" value={itemCategory} onChange={e => setItemCategory(e.target.value)} required placeholder="Burgers" /></label>
          <label>Description<input value={itemDesc} onChange={e => setItemDesc(e.target.value)} placeholder="Juicy patty with cheese" /></label>
          <label>
            Item picture
            <div className="file-upload-label">
              <span>📷 {itemImage ? itemImage.name : "Upload picture..."}</span>
              <input type="file" accept={IMAGE_ACCEPT} onChange={pickNewItemImage} />
            </div>
            {itemPreview && (
              <div className="preview-container">
                <img src={itemPreview} alt="Preview" className="preview-img" />
                <button type="button" className="btn-remove-preview" onClick={clearNewItemImage}>Remove pic</button>
              </div>
            )}
          </label>
          <button className="primary">Add menu item</button>
        </form>
        <p className="sub">
          {newItemChips.length
            ? <>Customers will also find it under the {newItemChips.map(c => `${c.emoji} ${c.label}`.trim()).join(", ")} quick filter.</>
            : <>Tip: pick a category from the suggestions (e.g. {quickFilters.filter(c => !c.drinks).slice(0, 3).map(c => c.label).join(", ") || "Burgers"}) so the dish also shows under that quick filter on the customer page.</>}
        </p>
        {/* Shared by this form and the "Edit" form on each menu row. */}
        <datalist id="category-suggestions">
          {categorySuggestions.map(c => <option key={c} value={c} />)}
        </datalist>
      </section>

      <section className="panel">
        <h2>Restaurant Banner</h2>
        <p style={{ margin: "4px 0 0", color: "#777", fontSize: 13 }}>Upload a banner image to represent your brand on customer food street cards and menu headers.</p>
        <div className="restaurant-panel-banner" style={{ marginTop: 16 }}>
          {restaurant?.banner ? (
            <img src={mediaUrl(restaurant.banner)} alt={user.restaurant_name} className="restaurant-panel-banner-img" />
          ) : (
            <div className="banner-empty-msg">
              <span>🖼️ No banner uploaded yet</span>
              <small>Upload a vibrant photo to attract more customers</small>
            </div>
          )}
          <div className="banner-overlay-controls">
            <ImageUploadButton
              label={restaurant?.banner ? "Change Banner" : "Upload Banner"}
              onFile={uploadBanner}
              className="upload-btn-compact primary"
              style={{ background: "#111", color: "#fff", borderColor: "#111" }}
            />
          </div>
        </div>
      </section>

      <PasswordForm user={user} onTokenChange={onTokenChange} notify={notify} />
      <button onClick={() => reload()}>Refresh data</button>
    </main>
  );
}
