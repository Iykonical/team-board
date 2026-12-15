import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../src/db.ts";
import { app, resetDb, signedInAgent } from "./helpers.ts";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

// An owner with one board, plus a member and an outsider.
async function setup() {
  const owner = await signedInAgent("Owner");
  const member = await signedInAgent("Member");
  const outsider = await signedInAgent("Outsider");

  const created = await owner.agent.post("/api/boards").send({ name: "Launch" });
  const boardId: string = created.body.board.id;
  await owner.agent.post(`/api/boards/${boardId}/members`).send({ email: member.user.email });

  return { owner, member, outsider, boardId };
}

describe("boards", () => {
  it("requires authentication", async () => {
    expect((await request(app).get("/api/boards")).status).toBe(401);
    expect((await request(app).post("/api/boards").send({ name: "X" })).status).toBe(401);
  });

  it("creates a board owned by its creator and lists it", async () => {
    const { agent } = await signedInAgent("Ada");
    const created = await agent.post("/api/boards").send({ name: "  Sprint 1  " });

    expect(created.status).toBe(201);
    expect(created.body.board).toMatchObject({ name: "Sprint 1", role: "OWNER", memberCount: 1 });

    const list = await agent.get("/api/boards");
    expect(list.body.boards).toHaveLength(1);
    expect(list.body.boards[0]).toMatchObject({ name: "Sprint 1", role: "OWNER" });
  });

  it("rejects an empty board name", async () => {
    const { agent } = await signedInAgent("Ada");
    const res = await agent.post("/api/boards").send({ name: "   " });
    expect(res.status).toBe(400);
  });

  it("only lists boards the user belongs to", async () => {
    const { outsider } = await setup();
    const list = await outsider.agent.get("/api/boards");
    expect(list.body.boards).toEqual([]);
  });

  it("returns a board with its members to a member", async () => {
    const { member, boardId } = await setup();
    const res = await member.agent.get(`/api/boards/${boardId}`);

    expect(res.status).toBe(200);
    expect(res.body.board.role).toBe("MEMBER");
    expect(res.body.board.members.map((m: { name: string; role: string }) => [m.name, m.role])).toEqual([
      ["Owner", "OWNER"],
      ["Member", "MEMBER"],
    ]);
  });

  it("hides a board from non-members with 404", async () => {
    const { outsider, boardId } = await setup();
    expect((await outsider.agent.get(`/api/boards/${boardId}`)).status).toBe(404);
    expect((await outsider.agent.patch(`/api/boards/${boardId}`).send({ name: "Mine" })).status).toBe(404);
    expect((await outsider.agent.delete(`/api/boards/${boardId}`)).status).toBe(404);
  });

  it("lets only the owner rename or delete a board", async () => {
    const { owner, member, boardId } = await setup();

    expect((await member.agent.patch(`/api/boards/${boardId}`).send({ name: "Mine" })).status).toBe(403);
    expect((await member.agent.delete(`/api/boards/${boardId}`)).status).toBe(403);

    const renamed = await owner.agent.patch(`/api/boards/${boardId}`).send({ name: "Launch v2" });
    expect(renamed.status).toBe(200);
    expect(renamed.body.board.name).toBe("Launch v2");

    expect((await owner.agent.delete(`/api/boards/${boardId}`)).status).toBe(204);
    expect((await owner.agent.get(`/api/boards/${boardId}`)).status).toBe(404);
    expect((await member.agent.get("/api/boards")).body.boards).toEqual([]);
  });
});

describe("board members", () => {
  it("lets the owner add a member by email, and the member sees the board", async () => {
    const { member, boardId } = await setup();
    const list = await member.agent.get("/api/boards");
    expect(list.body.boards).toEqual([expect.objectContaining({ id: boardId, role: "MEMBER", memberCount: 2 })]);
  });

  it("returns 404 for an unregistered email and 409 for an existing member", async () => {
    const { owner, member, boardId } = await setup();

    const unknown = await owner.agent.post(`/api/boards/${boardId}/members`).send({ email: "ghost@example.com" });
    expect(unknown.status).toBe(404);

    const dup = await owner.agent.post(`/api/boards/${boardId}/members`).send({ email: member.user.email });
    expect(dup.status).toBe(409);
  });

  it("does not let a member add other members", async () => {
    const { member, outsider, boardId } = await setup();
    const res = await member.agent.post(`/api/boards/${boardId}/members`).send({ email: outsider.user.email });
    expect(res.status).toBe(403);
  });

  it("lets a member leave, but not the owner", async () => {
    const { owner, member, boardId } = await setup();

    expect((await owner.agent.delete(`/api/boards/${boardId}/members/${owner.user.id}`)).status).toBe(409);

    expect((await member.agent.delete(`/api/boards/${boardId}/members/${member.user.id}`)).status).toBe(204);
    expect((await member.agent.get(`/api/boards/${boardId}`)).status).toBe(404);
  });

  it("lets the owner remove a member, but not a member remove the owner", async () => {
    const { owner, member, boardId } = await setup();

    expect((await member.agent.delete(`/api/boards/${boardId}/members/${owner.user.id}`)).status).toBe(403);
    expect((await owner.agent.delete(`/api/boards/${boardId}/members/${member.user.id}`)).status).toBe(204);
    expect((await owner.agent.delete(`/api/boards/${boardId}/members/${member.user.id}`)).status).toBe(404);
  });
});
