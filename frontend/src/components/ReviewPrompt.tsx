import { useRef, useState } from "react";
import { api, errMsg } from "../lib/api";
import type { Order } from "../lib/types";
import { checkImage, IMAGE_ACCEPT } from "../lib/utils";
import { staggerIn } from "../lib/motion";
import { StarPicker, Stars } from "./Stars";

/**
 * Shown on a served order: "How was your meal?". Tapping a star opens the rest of the form
 * (comment, name, photo, optional stars per dish). The order's secret tracking code proves
 * the customer really ordered it, so no login is needed.
 */
export default function ReviewPrompt({ order, onReviewed }: { order: Order; onReviewed: (stars: number) => void }) {
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState("");
  const [name, setName] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [dishStars, setDishStars] = useState<Record<number, number>>({});
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState("");
  const formRef = useRef<HTMLFormElement>(null);

  if (order.review_rating) {
    return (
      <p className="review-done">
        You rated this <Stars value={order.review_rating} /> — thank you!
      </p>
    );
  }

  // Each dish once, even if it appears on several lines.
  const dishes = [...new Map(order.items.map(i => [i.menu_item, i.menu_item_name || "Dish"])).entries()];

  function pickStars(n: number) {
    const opening = stars === 0;
    setStars(n);
    // When the form first opens, its fields slide in one after another.
    if (opening) requestAnimationFrame(() => formRef.current && staggerIn(formRef.current.querySelectorAll(".review-field"), { step: 50, distance: 8 }));
  }

  function pickPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] || null;
    e.target.value = "";
    if (!file) return;
    try {
      checkImage(file);
      setPhoto(file);
      setProblem("");
    } catch (err) {
      setProblem(errMsg(err));
    }
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!stars || sending) return;
    setSending(true);
    setProblem("");
    try {
      const form = new FormData();
      form.append("code", order.tracking_code!);
      form.append("rating", String(stars));
      form.append("comment", comment);
      form.append("name", name);
      // With a single dish, the overall stars are that dish's stars too.
      form.append("dishes", JSON.stringify(dishes.length === 1 ? { [dishes[0][0]]: stars } : dishStars));
      if (photo) form.append("photo", photo);
      await api("/reviews/", undefined, { method: "POST", body: form });
      onReviewed(stars);
    } catch (err) {
      setProblem(errMsg(err));
    } finally {
      setSending(false);
    }
  }

  return (
    <form className="review-prompt" ref={formRef} onSubmit={send}>
      <div className="review-ask">
        <b>How was your meal?</b>
        <StarPicker value={stars} onChange={pickStars} label={`Rate your order from ${order.restaurant_name}`} />
      </div>
      {stars > 0 && (
        <>
          {dishes.length > 1 && (
            <div className="review-field review-dishes">
              <small className="sub">Rate each dish (optional)</small>
              {dishes.map(([id, dishName]) => (
                <div key={id} className="review-dish">
                  <span>{dishName}</span>
                  <StarPicker size={18} value={dishStars[id] || 0} label={`Rate ${dishName}`}
                    onChange={n => setDishStars({ ...dishStars, [id]: n })} />
                </div>
              ))}
            </div>
          )}
          <textarea className="review-field" rows={2} maxLength={500} value={comment} onChange={e => setComment(e.target.value)}
            placeholder="Tell others about it (optional)" aria-label="Your review" />
          <div className="review-field review-row">
            <input value={name} maxLength={40} onChange={e => setName(e.target.value)} placeholder="Your name (optional)" aria-label="Your name" />
            <label className="upload-btn-compact">
              <span>📷 {photo ? photo.name : "Add a photo"}</span>
              <input type="file" accept={IMAGE_ACCEPT} onChange={pickPhoto} />
            </label>
          </div>
          {problem && <small className="cart-line-problem review-field">{problem}</small>}
          <button className="primary review-field" disabled={sending}>{sending ? "Sending…" : "Post review"}</button>
        </>
      )}
    </form>
  );
}
