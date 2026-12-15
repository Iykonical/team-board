import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { io as connect, type Socket } from "socket.io-client";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { prisma } from "../src/db.ts";
import { attachRealtime, closeRealtime } from "../src/realtime.ts";
import { resetDb } from "./helpers.ts";

let server: Server;
let url: string;
const openSockets: Socket[] = [];

beforeAll(async () => {
  server = createServer(createApp());
  attachRealtime(server);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  url = `http://localhost:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await closeRealtime();
  await new Promise((resolve) => server.close(resolve));
  await prisma.$disconnect();
});
beforeEach(resetDb);
afterEach(() => {
  for (const s of openSockets.splice(0)) s.disconnect();
});

async function signup(name: string) {
  const agent = request.agent(url);
  const res = await agent
    .post("/api/auth/signup")
    .send({ name, email: `${name.toLowerCase()}@example.com`, password: "password123" });
  const setCookie = res.headers["set-cookie"] as unknown as string[];
  return { agent, user: res.body.user as { id: string; email: string }, cookie: setCookie[0]!.split(";")[0]! };
}

function connectAs(headers: Record<string, string> = {}): Promise<Socket> {
  const socket = connect(url, { transports: ["websocket"], extraHeaders: headers, reconnection: false, forceNew: true });
  openSockets.push(socket);
  return new Promise((resolve, reject) => {
    socket.on("connect", () => resolve(socket));
    socket.on("connect_error", reject);
  });
}

// Resolves with the next `event` payload, or fails after `ms`.
function next<T>(socket: Socket, event: string, ms = 2000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no "${event}" within ${ms}ms`)), ms);
    socket.once(event, (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

// Collects every `event` payload received over `ms` milliseconds.
async function collect(socket: Socket, event: string, ms = 300) {
  const seen: unknown[] = [];
  const handler = (payload: unknown) => seen.push(payload);
  socket.on(event, handler);
  await new Promise((r) => setTimeout(r, ms));
  socket.off(event, handler);
  return seen;
}

// Owner and member sharing one board, each with a socket that has joined it.
async function sharedBoard() {
  const owner = await signup("Owner");
  const member = await signup("Member");
  const boardId: string = (await owner.agent.post("/api/boards").send({ name: "Shared" })).body.board.id;
  await owner.agent.post(`/api/boards/${boardId}/members`).send({ email: member.user.email });

  const ownerSocket = await connectAs({ cookie: owner.cookie });
  const memberSocket = await connectAs({ cookie: member.cookie });
  expect(await ownerSocket.emitWithAck("board:join", boardId)).toEqual({ ok: true });
  expect(await memberSocket.emitWithAck("board:join", boardId)).toEqual({ ok: true });
  await new Promise((r) => setTimeout(r, 50)); // let the join presence broadcasts land

  return { owner, member, boardId, ownerSocket, memberSocket };
}

describe("connecting", () => {
  it("rejects a socket without a session cookie", async () => {
    await expect(connectAs()).rejects.toThrow(/Not authenticated/);
  });

  it("rejects a socket opened from another website", async () => {
    const { cookie } = await signup("Ada");
    await expect(connectAs({ cookie, origin: "https://evil.example" })).rejects.toThrow();
  });

  it("does not let a non-member join a board", async () => {
    const owner = await signup("Owner");
    const outsider = await signup("Outsider");
    const boardId = (await owner.agent.post("/api/boards").send({ name: "Private" })).body.board.id;

    const socket = await connectAs({ cookie: outsider.cookie });
    expect(await socket.emitWithAck("board:join", boardId)).toEqual({ ok: false, error: "Board not found" });
  });
});

describe("live updates", () => {
  it("tells other viewers about a change, but not the tab that made it", async () => {
    const { owner, boardId, ownerSocket, memberSocket } = await sharedBoard();
    const list = (await owner.agent.post(`/api/boards/${boardId}/lists`).send({ title: "To do" })).body.list;

    const memberEvent = next(memberSocket, "board:event");
    const ownerEvents = collect(ownerSocket, "board:event");
    await owner.agent.post(`/api/lists/${list.id}/cards`).set("X-Socket-Id", ownerSocket.id!).send({ title: "Card" });

    expect(await memberEvent).toEqual({ boardId, type: "lists" });
    expect(await ownerEvents).toEqual([]);
  });

  it("sends card moves to everyone on the board", async () => {
    const { owner, boardId, memberSocket } = await sharedBoard();
    const list = (await owner.agent.post(`/api/boards/${boardId}/lists`).send({ title: "L" })).body.list;
    const card = (await owner.agent.post(`/api/lists/${list.id}/cards`).send({ title: "C" })).body.card;

    const event = next(memberSocket, "board:event");
    await owner.agent.post(`/api/cards/${card.id}/move`).send({ listId: list.id, index: 0 });
    expect(await event).toEqual({ boardId, type: "lists" });
  });

  it("does not send a board's events to sockets that haven't joined it", async () => {
    const { owner, boardId } = await sharedBoard();
    const outsider = await signup("Outsider");
    const outsiderSocket = await connectAs({ cookie: outsider.cookie });

    const events = collect(outsiderSocket, "board:event");
    await owner.agent.post(`/api/boards/${boardId}/lists`).send({ title: "Secret" });
    expect(await events).toEqual([]);
  });

  it("tells a new member their board list changed", async () => {
    const owner = await signup("Owner");
    const invitee = await signup("Invitee");
    const inviteeSocket = await connectAs({ cookie: invitee.cookie });
    const boardId = (await owner.agent.post("/api/boards").send({ name: "B" })).body.board.id;

    const changed = next(inviteeSocket, "boards:changed");
    await owner.agent.post(`/api/boards/${boardId}/members`).send({ email: invitee.user.email });
    await expect(changed).resolves.toBeUndefined();
  });

  it("kicks a removed member out of the board's events", async () => {
    const { owner, member, boardId, memberSocket } = await sharedBoard();

    const removed = next(memberSocket, "board:event");
    await owner.agent.delete(`/api/boards/${boardId}/members/${member.user.id}`);
    expect(await removed).toEqual({ boardId, type: "removed" });

    const later = collect(memberSocket, "board:event");
    await owner.agent.post(`/api/boards/${boardId}/lists`).send({ title: "After removal" });
    expect(await later).toEqual([]);
  });

  it("does not tell a member they were removed when they left on their own", async () => {
    const { member, boardId, memberSocket } = await sharedBoard();
    const events = collect(memberSocket, "board:event");
    await member.agent
      .delete(`/api/boards/${boardId}/members/${member.user.id}`)
      .set("X-Socket-Id", memberSocket.id!);
    expect(await events).toEqual([]);
  });

  it("tells viewers when the board is deleted", async () => {
    const { owner, boardId, memberSocket } = await sharedBoard();
    const deleted = next(memberSocket, "board:event");
    await owner.agent.delete(`/api/boards/${boardId}`);
    expect(await deleted).toEqual({ boardId, type: "deleted" });
  });
});

describe("presence", () => {
  const names = (p: { users: { name: string }[] }) => p.users.map((u) => u.name).sort();

  it("lists who is viewing the board and updates when someone leaves", async () => {
    const owner = await signup("Owner");
    const member = await signup("Member");
    const boardId = (await owner.agent.post("/api/boards").send({ name: "B" })).body.board.id;
    await owner.agent.post(`/api/boards/${boardId}/members`).send({ email: member.user.email });

    const ownerSocket = await connectAs({ cookie: owner.cookie });
    const first = next<{ users: { name: string }[] }>(ownerSocket, "presence");
    await ownerSocket.emitWithAck("board:join", boardId);
    expect(names(await first)).toEqual(["Owner"]);

    const memberSocket = await connectAs({ cookie: member.cookie });
    const both = next<{ users: { name: string }[] }>(ownerSocket, "presence");
    await memberSocket.emitWithAck("board:join", boardId);
    expect(names(await both)).toEqual(["Member", "Owner"]);

    const afterLeave = next<{ users: { name: string }[] }>(ownerSocket, "presence");
    memberSocket.disconnect();
    expect(names(await afterLeave)).toEqual(["Owner"]);
  });

  it("counts a user with two tabs open once", async () => {
    const owner = await signup("Owner");
    const boardId = (await owner.agent.post("/api/boards").send({ name: "B" })).body.board.id;
    const tab1 = await connectAs({ cookie: owner.cookie });
    const tab2 = await connectAs({ cookie: owner.cookie });
    await tab1.emitWithAck("board:join", boardId);

    const presence = next<{ users: { name: string }[] }>(tab1, "presence");
    await tab2.emitWithAck("board:join", boardId);
    expect(names(await presence)).toEqual(["Owner"]);
  });
});
