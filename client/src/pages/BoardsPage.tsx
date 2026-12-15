import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useNavigate } from "react-router";
import { api, errorMessage } from "../api.ts";
import { InlineForm } from "../components/InlineForm.tsx";
import type { BoardSummary } from "../types.ts";

export function BoardsPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  // Set when we were sent here because a board was deleted or we were removed from it.
  const notice = (useLocation().state as { notice?: string } | null)?.notice;
  const boards = useQuery({
    queryKey: ["boards"],
    queryFn: async () => (await api<{ boards: BoardSummary[] }>("/boards")).boards,
  });
  const create = useMutation({
    mutationFn: (name: string) => api<{ board: BoardSummary }>("/boards", { method: "POST", body: { name } }),
    onSuccess: ({ board }) => {
      qc.invalidateQueries({ queryKey: ["boards"] });
      navigate(`/boards/${board.id}`);
    },
  });

  return (
    <main className="container">
      <h1 className="page-title">Your boards</h1>

      {notice && (
        <div className="banner banner--info" role="status">
          {notice}
          <button className="icon-btn" onClick={() => navigate(".", { replace: true, state: null })} aria-label="Dismiss">
            ✕
          </button>
        </div>
      )}

      {boards.isPending && <p className="muted">Loading boards…</p>}
      {boards.isError && <p className="error">{errorMessage(boards.error)}</p>}

      <div className="board-grid">
        {boards.data?.map((b) => (
          <Link key={b.id} to={`/boards/${b.id}`} className="board-tile">
            <strong>{b.name}</strong>
            <span className="muted">
              {b.memberCount} {b.memberCount === 1 ? "member" : "members"}
              {b.role === "OWNER" && " · Owner"}
            </span>
          </Link>
        ))}
        <div className="board-tile board-tile--new">
          <InlineForm
            placeholder="New board name"
            buttonLabel="Create board"
            openLabel="+ Create a board"
            pending={create.isPending}
            onSubmit={(name) => create.mutate(name)}
          />
          {create.isError && <p className="error">{errorMessage(create.error)}</p>}
        </div>
      </div>
    </main>
  );
}
