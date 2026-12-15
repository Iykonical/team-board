import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useState, type KeyboardEvent, type PointerEvent } from "react";
import type { BoardActions } from "../board-hooks.ts";
import type { Card, List } from "../types.ts";
import { InlineForm } from "./InlineForm.tsx";

// Stops a click or key press inside a control from starting a drag on its parent.
const stopDrag = {
  onPointerDown: (e: PointerEvent) => e.stopPropagation(),
  onKeyDown: (e: KeyboardEvent) => e.stopPropagation(),
};

type Props = { list: List; actions: BoardActions; onOpenCard: (card: Card) => void };

export function ListColumn({ list, actions, onOpenCard }: Props) {
  const { setNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({
    id: list.id,
    data: { type: "list" },
  });
  const [editing, setEditing] = useState(false);

  function rename(value: string) {
    setEditing(false);
    const title = value.trim();
    if (title && title !== list.title) actions.renameList.mutate({ listId: list.id, title });
  }

  return (
    <section
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`list${isDragging ? " list--placeholder" : ""}`}
      aria-label={list.title}
    >
      {/* The header is the drag handle for the whole list. */}
      <div className="list__header" {...attributes} {...listeners}>
        {editing ? (
          <input
            className="list__title-input"
            defaultValue={list.title}
            autoFocus
            {...stopDrag}
            onBlur={(e) => rename(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter") rename(e.currentTarget.value);
              if (e.key === "Escape") setEditing(false);
            }}
          />
        ) : (
          <h2 className="list__title" onClick={() => setEditing(true)} title="Click to rename">
            {list.title}
          </h2>
        )}
        <span className="count">{list.cards.length}</span>
        <button
          className="icon-btn"
          aria-label={`Delete list ${list.title}`}
          {...stopDrag}
          onClick={() => {
            const n = list.cards.length;
            if (confirm(`Delete "${list.title}"${n ? ` and its ${n} card${n === 1 ? "" : "s"}` : ""}?`)) {
              actions.deleteList.mutate(list.id);
            }
          }}
        >
          ✕
        </button>
      </div>

      <SortableContext items={list.cards.map((c) => c.id)} strategy={verticalListSortingStrategy}>
        <div className="list__cards">
          {list.cards.map((card) => (
            <SortableCard key={card.id} card={card} onOpen={onOpenCard} />
          ))}
        </div>
      </SortableContext>

      <InlineForm
        multiline
        openLabel="+ Add a card"
        placeholder="What needs doing?"
        buttonLabel="Add card"
        onSubmit={(title) => actions.addCard.mutate({ listId: list.id, title })}
      />
    </section>
  );
}

function SortableCard({ card, onOpen }: { card: Card; onOpen: (card: Card) => void }) {
  const { setNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({
    id: card.id,
    data: { type: "card" },
  });

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      {...attributes}
      {...listeners}
      onClick={() => onOpen(card)}
      className={isDragging ? "card-slot card-slot--placeholder" : "card-slot"}
    >
      <CardFace card={card} />
    </div>
  );
}

export function CardFace({ card, overlay }: { card: Card; overlay?: boolean }) {
  return (
    <div className={`card${overlay ? " card--overlay" : ""}`}>
      <span>{card.title}</span>
      {card.description && (
        <span className="card__badge" title="Has a description">
          ≡
        </span>
      )}
    </div>
  );
}
