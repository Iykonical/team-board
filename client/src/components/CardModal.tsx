import { useEffect, useState, type FormEvent } from "react";
import type { BoardActions } from "../board-hooks.ts";
import type { Card } from "../types.ts";

type Props = { card: Card; listTitle: string; actions: BoardActions; onClose: () => void };

export function CardModal({ card, listTitle, actions, onClose }: Props) {
  const [title, setTitle] = useState(card.title);
  const [description, setDescription] = useState(card.description);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const dirty = title.trim() !== card.title || description !== card.description;

  function save(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    if (dirty) actions.updateCard.mutate({ cardId: card.id, title: title.trim(), description });
    onClose();
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="modal" onSubmit={save} role="dialog" aria-modal="true" aria-label="Edit card">
        <p className="muted small">In list {listTitle}</p>
        <input className="modal__title" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus required />
        <label>
          Description
          <textarea
            rows={6}
            value={description}
            placeholder="Add more detail…"
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
        <div className="modal__actions">
          <button
            type="button"
            className="btn btn--danger btn--sm"
            onClick={() => {
              if (confirm("Delete this card?")) {
                actions.deleteCard.mutate(card.id);
                onClose();
              }
            }}
          >
            Delete card
          </button>
          <span className="spacer" />
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn--primary" disabled={!title.trim()}>
            Save
          </button>
        </div>
      </form>
    </div>
  );
}
