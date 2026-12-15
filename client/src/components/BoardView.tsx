import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  closestCorners,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import { SortableContext, arrayMove, horizontalListSortingStrategy, sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { useState } from "react";
import type { BoardActions } from "../board-hooks.ts";
import type { Card, List } from "../types.ts";
import { InlineForm } from "./InlineForm.tsx";
import { CardFace, ListColumn } from "./ListColumn.tsx";

type Props = {
  lists: List[];
  actions: BoardActions;
  onOpenCard: (card: Card) => void;
};

type DragType = "list" | "card";

// The id of the list that `id` is, or that contains the card `id`.
function listIdOf(lists: List[], id: UniqueIdentifier): string | undefined {
  if (lists.some((l) => l.id === id)) return String(id);
  return lists.find((l) => l.cards.some((c) => c.id === id))?.id;
}

function cardIndex(lists: List[], listId: string, cardId: UniqueIdentifier) {
  return lists.find((l) => l.id === listId)?.cards.findIndex((c) => c.id === cardId) ?? -1;
}

// Lists only collide with lists. Cards collide with cards and lists, so a card
// can be dropped into an empty list.
const collisionDetection: CollisionDetection = (args) => {
  if (args.active.data.current?.type === "list") {
    return closestCenter({
      ...args,
      droppableContainers: args.droppableContainers.filter((c) => c.data.current?.type === "list"),
    });
  }
  return closestCorners(args);
};

export function BoardView({ lists, actions, onOpenCard }: Props) {
  // While dragging, cards moving between lists are shown from this local copy.
  // It's discarded on drop, once the cached board has been updated.
  const [dragLists, setDragLists] = useState<List[] | null>(null);
  const [active, setActive] = useState<{ id: UniqueIdentifier; type: DragType } | null>(null);
  const shown = dragLists ?? lists;

  const sensors = useSensors(
    // A 5px move is needed before a drag starts, so plain clicks still open cards.
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function reset() {
    setDragLists(null);
    setActive(null);
  }

  function onDragStart({ active }: DragStartEvent) {
    setActive({ id: active.id, type: active.data.current?.type as DragType });
    setDragLists(lists);
  }

  // Moves the dragged card into whichever list it's over, as it happens,
  // so the other cards make room for it.
  function onDragOver({ active, over }: DragOverEvent) {
    if (active.data.current?.type !== "card" || !over) return;

    setDragLists((prev) => {
      if (!prev) return prev;
      const from = listIdOf(prev, active.id);
      const to = listIdOf(prev, over.id);
      if (!from || !to || from === to) return prev;

      const card = prev.find((l) => l.id === from)?.cards.find((c) => c.id === active.id);
      const target = prev.find((l) => l.id === to);
      if (!card || !target) return prev;

      // Over a card: go above or below it depending on the pointer. Over the list itself: go last.
      let index = target.cards.length;
      const overIndex = target.cards.findIndex((c) => c.id === over.id);
      if (overIndex >= 0) {
        const rect = active.rect.current.translated;
        const below = rect ? rect.top > over.rect.top + over.rect.height / 2 : false;
        index = overIndex + (below ? 1 : 0);
      }

      return prev.map((l) => {
        if (l.id === from) return { ...l, cards: l.cards.filter((c) => c.id !== card.id) };
        if (l.id === to) {
          const cards = [...l.cards];
          cards.splice(index, 0, { ...card, listId: to });
          return { ...l, cards };
        }
        return l;
      });
    });
  }

  function onDragEnd({ active, over }: DragEndEvent) {
    const current = dragLists;
    const type = active.data.current?.type as DragType;
    reset();
    if (!over || !current) return;

    if (type === "list") {
      const from = lists.findIndex((l) => l.id === active.id);
      const to = lists.findIndex((l) => l.id === over.id);
      if (from < 0 || to < 0 || from === to) return;
      actions.moveList.mutate({ listId: String(active.id), index: to, next: arrayMove(lists, from, to) });
      return;
    }

    const listId = listIdOf(current, active.id);
    if (!listId) return;

    // Reordering inside one list happens here, on drop.
    let next = current;
    if (listIdOf(current, over.id) === listId) {
      const from = cardIndex(current, listId, active.id);
      const to = cardIndex(current, listId, over.id);
      if (to >= 0 && to !== from) {
        next = current.map((l) => (l.id === listId ? { ...l, cards: arrayMove(l.cards, from, to) } : l));
      }
    }

    const index = cardIndex(next, listId, active.id);
    const originalList = listIdOf(lists, active.id);
    if (originalList === listId && cardIndex(lists, listId, active.id) === index) return; // dropped where it started

    actions.moveCard.mutate({ cardId: String(active.id), listId, index, next });
  }

  const activeCard = active?.type === "card" ? shown.flatMap((l) => l.cards).find((c) => c.id === active.id) : undefined;
  const activeList = active?.type === "list" ? shown.find((l) => l.id === active.id) : undefined;

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collisionDetection}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={reset}
    >
      <div className="board">
        <SortableContext items={shown.map((l) => l.id)} strategy={horizontalListSortingStrategy}>
          {shown.map((list) => (
            <ListColumn key={list.id} list={list} actions={actions} onOpenCard={onOpenCard} />
          ))}
        </SortableContext>

        <div className="list list--new">
          <InlineForm
            openLabel="+ Add a list"
            placeholder="List title"
            buttonLabel="Add list"
            onSubmit={(title) => actions.addList.mutate(title)}
          />
        </div>
      </div>

      <DragOverlay>
        {activeCard && <CardFace card={activeCard} overlay />}
        {activeList && (
          <div className="list list--overlay">
            <div className="list__header">
              <h2 className="list__title">{activeList.title}</h2>
              <span className="count">{activeList.cards.length}</span>
            </div>
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}
