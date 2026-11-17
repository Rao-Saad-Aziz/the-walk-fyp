import { api } from "../lib/api";
import type { Notify, Review, User } from "../lib/types";
import ReviewsList from "./ReviewsList";

/**
 * Staff view of customer reviews. A restaurant sees its own reviews and can reply publicly;
 * the admin sees every restaurant's reviews and can hide abusive ones (hidden reviews don't
 * count towards ratings). Hidden reviews stay visible here, marked "Hidden".
 */
export default function ReviewsPanel({ user, notify }: { user: User; notify: Notify }) {
  const isAdmin = user.role === "admin";

  async function post(review: Review, path: string, body: unknown, replace: (r: Review) => void, success: string) {
    try {
      const updated = await api<Review>(`/reviews/${review.id}/${path}/`, user.token, { method: "POST", body: JSON.stringify(body) });
      replace(updated);
      notify.flash(success);
      return true;
    } catch (e) {
      notify.fail(e);
      return false;
    }
  }

  return (
    <section className="panel reviews-panel">
      <div className="section-head">
        <h2>⭐ Customer reviews</h2>
      </div>
      <p className="sub" style={{ marginTop: 0 }}>
        {isAdmin
          ? "Reviews for every restaurant. Hide a review if it's abusive — it disappears for customers and stops counting in ratings."
          : "Only customers whose order was served can review, so every review is from a real order. Your reply is shown publicly under the review."}
      </p>
      <ReviewsList
        token={user.token}
        showRestaurant={isAdmin}
        emptyText={isAdmin ? "No reviews yet." : "No reviews yet. They'll appear here after customers rate their served orders."}
        renderActions={(review, replace) => isAdmin
          ? { onToggleHidden: () => { post(review, "hide", { hidden: !review.hidden }, replace, review.hidden ? "Review shown again." : "Review hidden from customers."); } }
          : { onReply: text => post(review, "reply", { reply: text }, replace, text ? "Reply posted." : "Reply removed.") }}
      />
    </section>
  );
}
