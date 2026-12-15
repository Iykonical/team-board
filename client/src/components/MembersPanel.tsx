import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { errorMessage } from "../api.ts";
import { useMe } from "../auth.tsx";
import { useMemberActions } from "../board-hooks.ts";
import type { BoardDetail } from "../types.ts";

type Props = { board: BoardDetail; onlineIds: Set<string>; onClose: () => void };

export function MembersPanel({ board, onlineIds, onClose }: Props) {
  const { data: me } = useMe();
  const actions = useMemberActions(board.id);
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const isOwner = board.role === "OWNER";

  function add(e: FormEvent) {
    e.preventDefault();
    actions.add.mutate(email.trim(), { onSuccess: () => setEmail("") });
  }

  const error = actions.add.error ?? actions.remove.error ?? actions.deleteBoard.error;

  return (
    <aside className="panel" aria-label="Board members">
      <div className="panel__head">
        <h2>Members</h2>
        <button className="icon-btn" onClick={onClose} aria-label="Close members panel">
          ✕
        </button>
      </div>

      <ul className="members">
        {board.members.map((m) => (
          <li key={m.id}>
            <span
              className={`avatar${onlineIds.has(m.id) ? " avatar--online" : ""}`}
              title={onlineIds.has(m.id) ? "Viewing this board now" : undefined}
            >
              {m.name.slice(0, 1).toUpperCase()}
            </span>
            <span className="members__who">
              <strong>
                {m.name}
                {m.id === me?.id && " (you)"}
              </strong>
              <span className="muted small">{m.email}</span>
            </span>
            {m.role === "OWNER" ? (
              <span className="tag">Owner</span>
            ) : (
              isOwner && (
                <button
                  className="btn btn--ghost btn--sm"
                  onClick={() => confirm(`Remove ${m.name} from this board?`) && actions.remove.mutate(m.id)}
                >
                  Remove
                </button>
              )
            )}
          </li>
        ))}
      </ul>

      {isOwner && (
        <form className="stack" onSubmit={add}>
          <label>
            Add someone by email
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="teammate@example.com"
              required
            />
          </label>
          <button className="btn btn--primary btn--sm" disabled={actions.add.isPending}>
            Add member
          </button>
          <p className="muted small">They need a Team Board account first.</p>
        </form>
      )}

      {error && <p className="error">{errorMessage(error)}</p>}

      <div className="panel__footer">
        {isOwner ? (
          <button
            className="btn btn--danger btn--sm"
            onClick={() =>
              confirm(`Delete "${board.name}" and everything on it? This can't be undone.`) &&
              actions.deleteBoard.mutate(undefined, { onSuccess: () => navigate("/") })
            }
          >
            Delete board
          </button>
        ) : (
          <button
            className="btn btn--danger btn--sm"
            onClick={() =>
              me &&
              confirm(`Leave "${board.name}"?`) &&
              actions.remove.mutate(me.id, { onSuccess: () => navigate("/") })
            }
          >
            Leave board
          </button>
        )}
      </div>
    </aside>
  );
}
