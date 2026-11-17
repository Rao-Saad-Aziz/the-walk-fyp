// Small presentational pieces used on several screens.
import type { Restaurant } from "../lib/types";
import { mediaUrl } from "../lib/api";
import { IMAGE_ACCEPT } from "../lib/utils";
import { RatingBadge } from "./Stars";

export function Stat({ title, value }: { title: string; value: React.ReactNode }) {
  return (
    <div className="stat">
      <span>{title}</span>
      <b>{value}</b>
    </div>
  );
}

export function RestaurantCard({ restaurant: r, onClick }: { restaurant: Restaurant; onClick: () => void }) {
  return (
    <button className={`restaurant-card ${r.is_open ? "" : "closed"}`} onClick={onClick}>
      <div className="restaurant-art">
        {!r.is_open && <span className="closed-badge">Closed now</span>}
        {r.banner ? <img src={mediaUrl(r.banner)} alt={r.name} className="restaurant-banner-img" /> : <span>{r.name.slice(0, 1)}</span>}
      </div>
      <div className="restaurant-copy">
        {r.sponsored && <small>SPONSORED</small>}
        <h3>{r.name}</h3>
        <RatingBadge avg={r.avg_rating} count={r.rating_count} />
        <p>{r.is_open ? "Explore menu" : "Browse menu · not taking orders"} <span>↗</span></p>
      </div>
    </button>
  );
}

/** A button that opens the file picker for one image and hands the chosen file to `onFile`. */
export function ImageUploadButton({ label, onFile, className = "upload-btn-compact", style }: {
  label: string;
  onFile: (file: File) => void;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <label className={className} style={style} title={label}>
      <span>📷 {label}</span>
      <input
        type="file"
        accept={IMAGE_ACCEPT}
        onChange={e => {
          const file = e.target.files?.[0];
          e.target.value = ""; // allow choosing the same file again
          if (file) onFile(file);
        }}
      />
    </label>
  );
}

/**
 * Round "×" close button for pop-ups. The X is drawn as an SVG (not the "×" character) so it sits
 * exactly in the centre of the circle in every font and on every phone.
 */
export function CloseButton({ onClick, label = "Close", style }: { onClick: () => void; label?: string; style?: React.CSSProperties }) {
  return (
    <button type="button" className="btn-close-modal" onClick={onClick} title={label} aria-label={label} style={style}>
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
        <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" fill="none" />
      </svg>
    </button>
  );
}
