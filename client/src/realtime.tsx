import { useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { io, type Socket } from "socket.io-client";
import { boardKey, listsKey } from "./board-hooks.ts";
import { setSocketId } from "./socket-id.ts";
import type { BoardEvent, OnlineUser, Presence } from "./types.ts";

type RealtimeState = { socket: Socket | null; connected: boolean };
const RealtimeContext = createContext<RealtimeState>({ socket: null, connected: false });

// One socket per signed-in session. Mounted inside the logged-in layout, so it
// connects after login (when the cookie exists) and disconnects on logout.
export function RealtimeProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [state, setState] = useState<RealtimeState>({ socket: null, connected: false });

  useEffect(() => {
    // Same origin: in development Vite proxies /socket.io to the API.
    const socket = io({ withCredentials: true });
    const update = () => {
      setSocketId(socket.connected ? socket.id : undefined);
      setState({ socket, connected: socket.connected });
    };
    socket.on("connect", update);
    socket.on("disconnect", update);
    socket.on("boards:changed", () => qc.invalidateQueries({ queryKey: ["boards"] }));
    update();

    return () => {
      socket.disconnect();
      setSocketId(undefined);
    };
  }, [qc]);

  return <RealtimeContext.Provider value={state}>{children}</RealtimeContext.Provider>;
}

export const useRealtime = () => useContext(RealtimeContext);

// Joins a board's room while the board is on screen. Returns who else is viewing it.
export function useBoardRealtime(boardId: string): OnlineUser[] {
  const { socket } = useRealtime();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [online, setOnline] = useState<OnlineUser[]>([]);

  useEffect(() => {
    if (!socket) return;

    const refetch = (key: string[]) => {
      // If one of our own changes is still in flight it will re-fetch when it
      // finishes; re-fetching now could briefly undo our optimistic update.
      if (qc.isMutating() > 0) return;
      qc.invalidateQueries({ queryKey: key });
    };

    const join = () => {
      socket.emit("board:join", boardId, () => {});
      // After a reconnect we may have missed events, so catch up.
      qc.invalidateQueries({ queryKey: listsKey(boardId) });
      qc.invalidateQueries({ queryKey: boardKey(boardId) });
    };

    const onEvent = (e: BoardEvent) => {
      if (e.boardId !== boardId) return;
      if (e.type === "lists") refetch(listsKey(boardId));
      if (e.type === "board") refetch(boardKey(boardId));
      if (e.type === "deleted" || e.type === "removed") {
        qc.removeQueries({ queryKey: boardKey(boardId) });
        qc.removeQueries({ queryKey: listsKey(boardId) });
        const notice = e.type === "deleted" ? "That board was deleted by its owner." : "You were removed from that board.";
        navigate("/", { replace: true, state: { notice } });
      }
    };
    const onPresence = (p: Presence) => {
      if (p.boardId === boardId) setOnline(p.users);
    };

    if (socket.connected) socket.emit("board:join", boardId, () => {});
    socket.on("connect", join);
    socket.on("board:event", onEvent);
    socket.on("presence", onPresence);

    return () => {
      socket.emit("board:leave", boardId);
      socket.off("connect", join);
      socket.off("board:event", onEvent);
      socket.off("presence", onPresence);
      setOnline([]);
    };
  }, [socket, boardId, qc, navigate]);

  return online;
}
