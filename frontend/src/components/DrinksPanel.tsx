import { useState } from "react";
import type { Item } from "../lib/types";
import { errMsg } from "../lib/api";
import { checkImage, IMAGE_ACCEPT } from "../lib/utils";
import MenuItemRow from "./MenuItemRow";

type RowActions = {
  onSave: (item: Item, changes: Partial<Item>) => Promise<boolean>;
  onToggle: (item: Item, field: "available" | "featured" | "sold_out", value: boolean) => void;
  onUploadPic: (item: Item, file: File) => void;
  onDelete: (item: Item) => void;
};

/**
 * The restaurant's drinks, kept apart from the food menu. Drinks show up for customers in the
 * "Drinks & extras" section of the menu and in the "Add a drink?" suggestion in the cart.
 */
export default function DrinksPanel({ drinks, create, actions, onError }: {
  drinks: Item[];
  create: (form: FormData) => Promise<boolean>; // resolves true when saved
  actions: RowActions;
  onError: (message: string) => void;
}) {
  const [name, setName] = useState("");
  const [size, setSize] = useState("");
  const [price, setPrice] = useState("");
  const [image, setImage] = useState<File | null>(null);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const form = new FormData();
    form.append("name", name);
    form.append("price", price);
    form.append("kind", "drink"); // the server files it under "Drinks"
    form.append("category", "Drinks");
    form.append("description", size);
    form.append("available", "true");
    form.append("featured", "false");
    if (image) form.append("image", image);
    if (await create(form)) {
      setName("");
      setSize("");
      setPrice("");
      setImage(null);
    }
  }

  function pickImage(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] || null;
    e.target.value = "";
    if (!file) return;
    try {
      checkImage(file);
      setImage(file);
    } catch (err) {
      onError(errMsg(err));
    }
  }

  return (
    <section className="panel drinks-panel">
      <div className="section-head">
        <h2>🥤 Your drinks</h2>
        <span>{drinks.length} drink{drinks.length === 1 ? "" : "s"}</span>
      </div>
      <p className="sub" style={{ marginTop: 0 }}>
        Drinks appear in their own "Drinks &amp; extras" section of your menu, and customers are offered them in the cart when they order food.
      </p>
      {drinks.length === 0 && <p className="sub">No drinks yet — add your first one below.</p>}
      {drinks.map(item => (
        <MenuItemRow
          key={item.id}
          item={item}
          onSave={changes => actions.onSave(item, changes)}
          onToggle={(field, value) => actions.onToggle(item, field, value)}
          onUploadPic={file => actions.onUploadPic(item, file)}
          onDelete={() => actions.onDelete(item)}
        />
      ))}
      <form className="drink-add" onSubmit={add}>
        <label>Drink<input value={name} onChange={e => setName(e.target.value)} required placeholder="Mint Margarita" /></label>
        <label>Size / description<input value={size} onChange={e => setSize(e.target.value)} placeholder="500 ml" /></label>
        <label>Price (PKR)<input type="number" min="1" step="0.01" value={price} onChange={e => setPrice(e.target.value)} required placeholder="250" /></label>
        <label className="upload-btn-compact drink-add-pic">
          <span>📷 {image ? image.name : "Picture (optional)"}</span>
          <input type="file" accept={IMAGE_ACCEPT} onChange={pickImage} />
        </label>
        <button className="primary">Add drink</button>
      </form>
    </section>
  );
}
