import { useState } from "react";
import { mediaUrl } from "../lib/api";
import type { Item } from "../lib/types";
import { pkr } from "../lib/utils";
import { ImageUploadButton } from "./Common";

type Props = {
  item: Item;
  onSave: (changes: Partial<Item>) => Promise<boolean>; // resolves true when the server accepted it
  onToggle: (field: "available" | "featured" | "sold_out", value: boolean) => void;
  onUploadPic: (file: File) => void;
  onDelete: () => void;
};

/** One row of the restaurant's menu, with an inline "Edit" mode for name, price, category and description. */
export default function MenuItemRow({ item, onSave, onToggle, onUploadPic, onDelete }: Props) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState({ name: "", price: "", category: "", description: "" });

  function startEditing() {
    setDraft({ name: item.name, price: String(Number(item.price)), category: item.category, description: item.description });
    setEditing(true);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const ok = await onSave(draft);
    setSaving(false);
    if (ok) setEditing(false); // on failure keep the form open so nothing typed is lost
  }

  if (editing) {
    return (
      <form className="row wrap menu-edit" onSubmit={save} onKeyDown={e => { if (e.key === "Escape") setEditing(false); }}>
        <label>Name<input value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} required autoFocus /></label>
        <label>Price (PKR)<input type="number" min="1" step="0.01" value={draft.price} onChange={e => setDraft({ ...draft, price: e.target.value })} required /></label>
        {item.kind !== "drink" && <label>Category<input list="category-suggestions" value={draft.category} onChange={e => setDraft({ ...draft, category: e.target.value })} required /></label>}
        <label className="menu-edit-wide">{item.kind === "drink" ? "Size / description" : "Description"}<input value={draft.description} onChange={e => setDraft({ ...draft, description: e.target.value })} placeholder="Optional" /></label>
        <div className="menu-edit-actions">
          <button className="primary" disabled={saving}>{saving ? "Saving…" : "Save changes"}</button>
          <button type="button" onClick={() => setEditing(false)} disabled={saving}>Cancel</button>
        </div>
      </form>
    );
  }

  return (
    <div className={`row wrap ${item.available ? "" : "row-hidden"}`}>
      <div className="row-item-info">
        {item.image ? <img src={mediaUrl(item.image)} alt={item.name} className="row-item-pic" /> : <div className="row-item-pic-placeholder">🍽️</div>}
        <div>
          <b>{item.name}</b>
          {item.sold_out && <span className="sold-out-badge">Sold out</span>}
          {!item.available && <span className="hidden-badge">Hidden</span>}
          <small className="sub">{item.category} · {pkr(item.price)}</small>
          {item.description && <small className="sub" style={{ color: "#888" }}>{item.description}</small>}
        </div>
      </div>
      <button onClick={startEditing}>✏️ Edit</button>
      <ImageUploadButton label={item.image ? "Change pic" : "Upload pic"} onFile={onUploadPic} />
      <label className="inline-check" title="Untick to hide this item from customers completely">
        <input type="checkbox" checked={item.available} onChange={e => onToggle("available", e.target.checked)} /> Show on menu
      </label>
      <label className="inline-check" title="Customers still see it, but can't order it">
        <input type="checkbox" checked={item.sold_out} onChange={e => onToggle("sold_out", e.target.checked)} /> Sold out
      </label>
      {item.kind !== "drink" && (
        <label className="inline-check">
          <input type="checkbox" checked={item.featured} onChange={e => onToggle("featured", e.target.checked)} /> Featured
        </label>
      )}
      <button className="danger" onClick={onDelete}>Delete</button>
    </div>
  );
}
