import { useState } from "react";
import type { Table } from "../lib/types";
import { bump } from "../lib/motion";

/** Pop-up where the customer picks which table they are sitting at. */
export default function TableModal({ tables, currentTableId, onConfirm, onClose }: {
  tables: Table[];
  currentTableId: string;
  onConfirm: (tableId: string) => void;
  onClose: () => void;
}) {
  const [selected, setSelected] = useState(currentTableId);
  const selectedNumber = tables.find(t => String(t.id) === selected)?.number;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="table-modal" onClick={e => e.stopPropagation()} role="dialog" aria-label="Select table">
        <button type="button" className="btn-close-modal" style={{ position: "absolute", top: 14, right: 14 }} onClick={onClose} title="Close">×</button>
        <span className="table-modal-badge">THE WALK</span>
        <h2>Select Table</h2>
        <p>Select your table number to browse menus and order directly to your seat.</p>

        {tables.length === 0 ? (
          <p style={{ padding: 24, color: "#777" }}>Loading tables...</p>
        ) : (
          <div className="table-grid">
            {tables.filter(t => t.active).map(t => (
              <button key={t.id} type="button" className={`table-chip ${selected === String(t.id) ? "selected" : ""}`} onClick={e => { setSelected(String(t.id)); bump(e.currentTarget, 1.12); }}>
                Table {t.number}
                <span>Available</span>
              </button>
            ))}
          </div>
        )}

        <div className="table-modal-actions">
          <button className="primary full" disabled={!selected} onClick={() => selected && onConfirm(selected)}>
            {selected ? `Confirm Table ${selectedNumber} & Continue` : "Select a Table"}
          </button>
          <button type="button" onClick={onClose}>{currentTableId ? "Cancel" : "Browse for now"}</button>
        </div>
      </div>
    </div>
  );
}
