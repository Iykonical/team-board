import { useCallback, useState } from "react";
import { Link, useParams } from "react-router";
import { ApiError, errorMessage } from "../api.ts";
import { useBoard, useBoardActions, useLists, useMemberActions } from "../board-hooks.ts";
import { BoardView } from "../components/BoardView.tsx";
import { CardModal } from "../components/CardModal.tsx";
import { MembersPanel } from "../components/MembersPanel.tsx";
import { useMe } from "../auth.tsx";
import { useBoardRealtime } from "../realtime.tsx";

export function BoardPage() {
  const boardId = useParams().boardId!;
  const board = useBoard(boardId);
  const lists = useLists(boardId);
  const [error, setError] = useState<string | null>(null);
  const actions = useBoardActions(boardId, setError);
  const memberActions = useMemberActions(boardId);
  const [openCardId, setOpenCardId] = useState<string | null>(null);
  const [showMembers, setShowMembers] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const closeCard = useCallback(() => setOpenCardId(null), []);
  const online = useBoardRealtime(boardId);
  const { data: me } = useMe();
  const othersOnline = online.filter((u) => u.id !== me?.id);

  if (board.isError || lists.isError) {
    const err = board.error ?? lists.error;
    return (
      <main className="container">
        <p className="error">{err instanceof ApiError && err.status === 404 ? "Board not found." : errorMessage(err)}</p>
        <Link to="/">← Back to your boards</Link>
      </main>
    );
  }
  if (!board.data || !lists.data) return <main className="container muted">Loading board…</main>;

  // Look the card up fresh each render so the modal shows the latest saved version.
  const openList = lists.data.find((l) => l.cards.some((c) => c.id === openCardId));
  const openCard = openList?.cards.find((c) => c.id === openCardId);

  function rename(value: string) {
    setRenaming(false);
    const name = value.trim();
    if (name && name !== board.data?.name) memberActions.rename.mutate(name);
  }

  return (
    <main className="board-page">
      <div className="board-bar">
        <Link to="/" className="muted">
          ← Boards
        </Link>
        {renaming ? (
          <input
            className="board-bar__input"
            defaultValue={board.data.name}
            autoFocus
            onBlur={(e) => rename(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") rename(e.currentTarget.value);
              if (e.key === "Escape") setRenaming(false);
            }}
          />
        ) : (
          <h1
            className={board.data.role === "OWNER" ? "editable" : undefined}
            onClick={() => board.data.role === "OWNER" && setRenaming(true)}
            title={board.data.role === "OWNER" ? "Click to rename" : undefined}
          >
            {board.data.name}
          </h1>
        )}
        <span className="spacer" />
        {othersOnline.length > 0 && (
          <div className="online" aria-label="Also viewing this board">
            {othersOnline.map((u) => (
              <span key={u.id} className="avatar avatar--online" title={`${u.name} is viewing this board`}>
                {u.name.slice(0, 1).toUpperCase()}
              </span>
            ))}
            <span className="muted small hide-sm">
              {othersOnline.length === 1 ? `${othersOnline[0]!.name} is here` : `${othersOnline.length} others here`}
            </span>
          </div>
        )}
        <button className="btn btn--ghost btn--sm" onClick={() => setShowMembers((s) => !s)}>
          Members ({board.data.members.length})
        </button>
      </div>

      {error && (
        <div className="banner" role="alert">
          {error}. The board has been reloaded from the server.
          <button className="icon-btn" onClick={() => setError(null)} aria-label="Dismiss">
            ✕
          </button>
        </div>
      )}

      <div className="board-page__body">
        <BoardView lists={lists.data} actions={actions} onOpenCard={(card) => setOpenCardId(card.id)} />
        {showMembers && (
          <MembersPanel
            board={board.data}
            onlineIds={new Set(online.map((u) => u.id))}
            onClose={() => setShowMembers(false)}
          />
        )}
      </div>

      {openCard && openList && (
        <CardModal key={openCard.id} card={openCard} listTitle={openList.title} actions={actions} onClose={closeCard} />
      )}
    </main>
  );
}
