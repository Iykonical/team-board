import type { Server as HttpServer } from "node:http";
import { Server, type Socket } from "socket.io";
import { prisma } from "./db.ts";
import { env } from "./env.ts";
import { AUTH_COOKIE, verifyToken } from "./lib/auth.ts";
import { publicUserSelect, type PublicUser } from "./lib/users.ts";

// What changed on a board. Clients react by re-fetching that part:
//   lists   - lists or cards changed
//   board   - name or members changed
//   deleted - the board is gone
//   removed - you were removed from the board
export type BoardEvent = { boardId: string; type: "lists" | "board" | "deleted" | "removed" };
export type OnlineUser = { id: string; name: string };

type ServerToClient = {
  "board:event": (event: BoardEvent) => void;
  presence: (data: { boardId: string; users: OnlineUser[] }) => void;
  // Your list of boards changed (added to a board, a board renamed or deleted...).
  "boards:changed": () => void;
};
type JoinResult = { ok: true } | { ok: false; error: string };
type ClientToServer = {
  "board:join": (boardId: string, ack: (result: JoinResult) => void) => void;
  "board:leave": (boardId: string) => void;
};
type SocketData = { user: PublicUser };
type AppServer = Server<ClientToServer, ServerToClient, Record<string, never>, SocketData>;
type AppSocket = Socket<ClientToServer, ServerToClient, Record<string, never>, SocketData>;

const boardRoom = (boardId: string) => `board:${boardId}`;
const userRoom = (userId: string) => `user:${userId}`;
const boardIdsOf = (socket: AppSocket) =>
  [...socket.rooms].filter((r) => r.startsWith("board:")).map((r) => r.slice("board:".length));

let io: AppServer | null = null;

function readCookie(header: string | undefined, name: string): string | null {
  for (const part of header?.split(";") ?? []) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

// Async socket handlers must never throw: an unhandled rejection would crash the server.
function safe<A extends unknown[]>(fn: (...args: A) => Promise<void>) {
  return (...args: A) => {
    fn(...args).catch((err) => console.error("socket handler failed", err));
  };
}

export function attachRealtime(httpServer: HttpServer) {
  const server: AppServer = new Server(httpServer, {
    cors: { origin: env.CLIENT_ORIGIN, credentials: true },
    // Browsers always send Origin. Refusing other sites' origins blocks cross-site
    // WebSocket hijacking, where a malicious page opens a socket with the user's cookie.
    allowRequest: (req, callback) => {
      const origin = req.headers.origin;
      callback(null, origin === undefined || origin === env.CLIENT_ORIGIN);
    },
  });
  io = server;

  // Same session as the REST API: the httpOnly cookie sent with the handshake.
  server.use(async (socket, next) => {
    try {
      const token = readCookie(socket.handshake.headers.cookie, AUTH_COOKIE);
      const userId = token ? verifyToken(token) : null;
      const user = userId
        ? await prisma.user.findUnique({ where: { id: userId }, select: publicUserSelect })
        : null;
      if (!user) return next(new Error("Not authenticated"));
      socket.data.user = user;
      next();
    } catch (err) {
      next(err as Error);
    }
  });

  server.on("connection", (socket) => {
    const user = socket.data.user;
    void socket.join(userRoom(user.id));

    socket.on(
      "board:join",
      safe(async (boardId, ack) => {
        if (typeof boardId !== "string" || typeof ack !== "function") return;
        const member = await prisma.boardMember.findUnique({
          where: { boardId_userId: { boardId, userId: user.id } },
        });
        if (!member) return ack({ ok: false, error: "Board not found" });

        // A socket watches one board at a time.
        for (const other of boardIdsOf(socket)) {
          if (other !== boardId) {
            await socket.leave(boardRoom(other));
            await broadcastPresence(other);
          }
        }
        await socket.join(boardRoom(boardId));
        ack({ ok: true });
        await broadcastPresence(boardId);
      }),
    );

    socket.on(
      "board:leave",
      safe(async (boardId) => {
        if (typeof boardId !== "string") return;
        await socket.leave(boardRoom(boardId));
        await broadcastPresence(boardId);
      }),
    );

    // Rooms are still known during "disconnecting" but already left by "disconnect".
    let boardsOnDisconnect: string[] = [];
    socket.on("disconnecting", () => {
      boardsOnDisconnect = boardIdsOf(socket);
    });
    socket.on(
      "disconnect",
      safe(async () => {
        await Promise.all(boardsOnDisconnect.map(broadcastPresence));
      }),
    );
  });

  return server;
}

export async function closeRealtime() {
  await io?.close();
  io = null;
}

// Tells everyone viewing the board who is online right now (each user once,
// however many tabs they have open).
async function broadcastPresence(boardId: string) {
  if (!io) return;
  const sockets = await io.in(boardRoom(boardId)).fetchSockets();
  const users = new Map<string, OnlineUser>();
  for (const s of sockets) users.set(s.data.user.id, { id: s.data.user.id, name: s.data.user.name });
  io.to(boardRoom(boardId)).emit("presence", { boardId, users: [...users.values()] });
}

// Sends a change to everyone viewing the board, except the browser tab that made
// the change (identified by the X-Socket-Id header), which has already updated itself.
export function notifyBoard(boardId: string, type: BoardEvent["type"], exceptSocketId?: string) {
  if (!io) return;
  const target = io.to(boardRoom(boardId));
  (exceptSocketId ? target.except(exceptSocketId) : target).emit("board:event", { boardId, type });
}

export function notifyBoardsChanged(userIds: string[]) {
  if (!io || userIds.length === 0) return;
  io.to(userIds.map(userRoom)).emit("boards:changed");
}

// After a member is removed: stop sending them the board's events and, if someone
// else removed them (rather than them leaving), tell their open tabs.
export async function removeFromBoardRoom(boardId: string, userId: string, { tellUser = true } = {}) {
  if (!io) return;
  if (tellUser) io.to(userRoom(userId)).emit("board:event", { boardId, type: "removed" });
  io.in(userRoom(userId)).socketsLeave(boardRoom(boardId));
  await broadcastPresence(boardId);
}

// After a board is deleted: tell everyone viewing it, then empty its room.
export function closeBoardRoom(boardId: string, exceptSocketId?: string) {
  notifyBoard(boardId, "deleted", exceptSocketId);
  io?.in(boardRoom(boardId)).socketsLeave(boardRoom(boardId));
}
