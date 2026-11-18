import { useState } from "react";
import { chipMatches } from "../lib/constants";
import type { Item, QuickFilter } from "../lib/types";

type Draft = { label: string; emoji: string; keywords: string; drinks: boolean };
const EMPTY: Draft = { label: "", emoji: "", keywords: "", drinks: false };

type Props = {
  chips: QuickFilter[]; // in display order
  items: Item[]; // dishes customers can see, to show how many each chip catches
  call: (path: string, method: string, body?: unknown) => Promise<unknown>;
  run: (action: () => Promise<unknown>, success?: string) => Promise<void>;
};

/**
 * Admin list of the food chips under the customer search bar ("🍔 Burgers", "🍛 Biryani" …).
 * Each chip has a name, an emoji and the words that put a dish under it (matched against the
 * dish's name and category). Chips with no matching dish are hidden from customers automatically.
 */
export default function QuickFiltersPanel({ chips, items, call, run }: Props) {
  const [adding, setAdding] = useState<Draft>(EMPTY);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editing, setEditing] = useState<Draft>(EMPTY);

  const dishCount = (chip: QuickFilter) => items.filter(item => chipMatches(chip, item)).length;

  function add(e: React.FormEvent) {
    e.preventDefault();
    run(async () => {
      await call("/quick-filters/", "POST", adding);
      setAdding(EMPTY);
    }, `“${adding.label.trim()}” chip added.`);
  }

  function startEdit(chip: QuickFilter) {
    setEditingId(chip.id);
    setEditing({ label: chip.label, emoji: chip.emoji, keywords: chip.keywords, drinks: chip.drinks });
  }

  function save(e: React.FormEvent, chip: QuickFilter) {
    e.preventDefault();
    run(async () => {
      await call(`/quick-filters/${chip.id}/`, "PATCH", editing);
      setEditingId(null);
    }, `“${editing.label.trim()}” chip saved.`);
  }

  function remove(chip: QuickFilter) {
    if (!confirm(`Remove the “${chip.label}” chip? Dishes aren't affected.`)) return;
    run(() => call(`/quick-filters/${chip.id}/`, "DELETE"), `“${chip.label}” chip removed.`);
  }

  /** Swap a chip with its neighbour (direction -1 = left/up, +1 = right/down). */
  function move(index: number, direction: -1 | 1) {
    const other = chips[index + direction];
    if (!other) return;
    // Renumber everything 0..n first so swapping always works, even if positions were equal.
    const order = chips.map(c => c.id);
    [order[index], order[index + direction]] = [order[index + direction], order[index]];
    run(() => Promise.all(order.map((id, position) => {
      const chip = chips.find(c => c.id === id)!;
      return chip.position === position ? null : call(`/quick-filters/${id}/`, "PATCH", { position });
    })));
  }

  /** The name / emoji / words / drinks inputs, shared by the "add" and "edit" forms. */
  const fields = (draft: Draft, set: (d: Draft) => void) => (
    <>
      <label className="chip-emoji-field">Emoji<input value={draft.emoji} maxLength={8} onChange={e => set({ ...draft, emoji: e.target.value })} placeholder="🍛" /></label>
      <label>Chip name<input value={draft.label} maxLength={30} onChange={e => set({ ...draft, label: e.target.value })} required placeholder="Biryani" /></label>
      <label>
        Matching words
        <input value={draft.keywords} disabled={draft.drinks} onChange={e => set({ ...draft, keywords: e.target.value })}
          required={!draft.drinks} placeholder={draft.drinks ? "All drinks" : "biryani, pulao"} />
      </label>
      <label className="inline-check" title="Show every item marked as a drink, instead of matching words">
        <input type="checkbox" checked={draft.drinks} onChange={e => set({ ...draft, drinks: e.target.checked })} /> All drinks
      </label>
    </>
  );

  return (
    <section className="panel">
      <div className="section-head">
        <h2>Quick filters</h2>
        <span>{chips.length} chips</span>
      </div>
      <p className="sub" style={{ marginTop: 0 }}>
        The food chips under the customer search bar. A dish shows under a chip when its <b>name or category</b> contains one
        of the chip's words (separate words with commas). Chips with no dishes yet stay hidden until a restaurant adds one.
      </p>

      {chips.map((chip, index) => {
        const count = dishCount(chip);
        if (editingId === chip.id) {
          return (
            <form className="form-grid chip-edit" key={chip.id} onSubmit={e => save(e, chip)}>
              {fields(editing, setEditing)}
              <div className="row-actions">
                <button className="primary">Save</button>
                <button type="button" onClick={() => setEditingId(null)}>Cancel</button>
              </div>
            </form>
          );
        }
        return (
          <div className="row wrap" key={chip.id}>
            <div className="row-item-info">
              <span className="chip-emoji" aria-hidden="true">{chip.emoji || "🏷️"}</span>
              <div>
                <b>{chip.label}</b>
                {count === 0 && <span className="hidden-badge" title="No dish matches yet, so customers don't see this chip">Hidden</span>}
                <small className="sub">
                  {chip.drinks ? "All drinks" : chip.keywords} · {count} {count === 1 ? "dish" : "dishes"}
                </small>
              </div>
            </div>
            <div className="row-actions">
              <button type="button" onClick={() => move(index, -1)} disabled={index === 0} aria-label={`Move ${chip.label} left`}>↑</button>
              <button type="button" onClick={() => move(index, 1)} disabled={index === chips.length - 1} aria-label={`Move ${chip.label} right`}>↓</button>
              <button type="button" onClick={() => startEdit(chip)}>Edit</button>
              <button type="button" className="danger" onClick={() => remove(chip)}>Remove</button>
            </div>
          </div>
        );
      })}

      <h3>Add a chip</h3>
      <form className="form-grid" onSubmit={add}>
        {fields(adding, setAdding)}
        <button className="primary">Add chip</button>
      </form>
    </section>
  );
}
