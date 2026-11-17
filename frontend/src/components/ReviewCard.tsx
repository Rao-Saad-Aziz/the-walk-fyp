import { useState } from "react";
import { mediaUrl } from "../lib/api";
import type { Review } from "../lib/types";
import { Stars } from "./Stars";

const when = (iso: string) => new Date(iso).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });

/**
 * One review. Customers see it read-only; a restaurant can reply (`onReply`), the admin can
 * hide / show it (`onToggleHidden`).
 */
export default function ReviewCard({ review: r, showRestaurant = false, onReply, onToggleHidden }: {
  review: Review;
  showRestaurant?: boolean;
  onReply?: (text: string) => Promise<boolean>;
  onToggleHidden?: () => void;
}) {
  const [replying, setReplying] = useState(false);
  const [draft, setDraft] = useState(r.reply);
  const [saving, setSaving] = useState(false);

  async function saveReply(e: React.FormEvent) {
    e.preventDefault();
    if (!onReply) return;
    setSaving(true);
    const ok = await onReply(draft.trim());
    setSaving(false);
    if (ok) setReplying(false);
  }

  return (
    <article className={`review-card ${r.hidden ? "is-hidden" : ""}`}>
      <div className="review-card-head">
        <Stars value={r.rating} />
        <b>{r.name}</b>
        {r.verified && <span className="verified-badge" title="Written by a customer who ordered and was served">✓ Verified order</span>}
        {r.hidden && <span className="hidden-badge">Hidden</span>}
        <small className="sub-inline">{when(r.created_at)}{showRestaurant && r.restaurant_name ? ` · ${r.restaurant_name}` : ""}</small>
      </div>
      {r.comment && <p className="review-comment">{r.comment}</p>}
      {r.dishes.length > 0 && (
        <p className="review-dish-list">
          {r.dishes.map(d => <span key={d.name}>{d.name} <Stars value={d.rating} size={11} /></span>)}
        </p>
      )}
      {r.photo && (
        <a href={mediaUrl(r.photo)} target="_blank" rel="noreferrer" className="review-photo-link">
          <img src={mediaUrl(r.photo)} alt={`Photo from ${r.name}`} className="review-photo" loading="lazy" />
        </a>
      )}

      {r.reply && !replying && (
        <div className="review-reply">
          <b>Reply from the restaurant</b>
          <p>{r.reply}</p>
        </div>
      )}

      {(onReply || onToggleHidden) && (
        <div className="review-actions">
          {onReply && !replying && <button type="button" onClick={() => { setDraft(r.reply); setReplying(true); }}>{r.reply ? "Edit reply" : "💬 Reply"}</button>}
          {onToggleHidden && (
            <button type="button" className={r.hidden ? "" : "danger"} onClick={onToggleHidden}>{r.hidden ? "Show again" : "Hide review"}</button>
          )}
        </div>
      )}
      {replying && (
        <form className="review-reply-form" onSubmit={saveReply}>
          <textarea rows={2} maxLength={500} value={draft} onChange={e => setDraft(e.target.value)} autoFocus
            placeholder="Thank the customer or answer their comment (shown publicly). Leave empty to remove your reply." />
          <div className="review-actions">
            <button className="primary" disabled={saving}>{saving ? "Saving…" : "Post reply"}</button>
            <button type="button" onClick={() => setReplying(false)} disabled={saving}>Cancel</button>
          </div>
        </form>
      )}
    </article>
  );
}
