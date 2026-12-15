import type TestAgent from "supertest/lib/agent.js";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../src/db.ts";
import { resetDb, signedInAgent } from "./helpers.ts";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

type Agent = TestAgent;

async function boardWith(agent: Agent, name = "Board") {
  const res = await agent.post("/api/boards").send({ name });
  return res.body.board.id as string;
}

async function addList(agent: Agent, boardId: string, title: string) {
  const res = await agent.post(`/api/boards/${boardId}/lists`).send({ title });
  expect(res.status).toBe(201);
  return res.body.list.id as string;
}

async function addCard(agent: Agent, listId: string, title: string) {
  const res = await agent.post(`/api/lists/${listId}/cards`).send({ title });
  expect(res.status).toBe(201);
  return res.body.card.id as string;
}

// The board as [listTitle, [cardTitles]] pairs, in display order.
async function snapshot(agent: Agent, boardId: string) {
  const res = await agent.get(`/api/boards/${boardId}/lists`);
  expect(res.status).toBe(200);
  return res.body.lists.map((l: { title: string; cards: { title: string }[] }) => [
    l.title,
    l.cards.map((c) => c.title),
  ]);
}

describe("lists", () => {
  it("adds lists at the end and returns them in order", async () => {
    const { agent } = await signedInAgent("Ada");
    const boardId = await boardWith(agent);
    await addList(agent, boardId, "To do");
    await addList(agent, boardId, "Doing");
    await addList(agent, boardId, "Done");

    expect(await snapshot(agent, boardId)).toEqual([
      ["To do", []],
      ["Doing", []],
      ["Done", []],
    ]);
  });

  it("renames and moves a list", async () => {
    const { agent } = await signedInAgent("Ada");
    const boardId = await boardWith(agent);
    await addList(agent, boardId, "A");
    await addList(agent, boardId, "B");
    const c = await addList(agent, boardId, "C");

    const res = await agent.patch(`/api/lists/${c}`).send({ title: "C!", index: 0 });
    expect(res.status).toBe(200);
    expect((await snapshot(agent, boardId)).map((l: [string]) => l[0])).toEqual(["C!", "A", "B"]);
  });

  it("rejects an empty update and an empty title", async () => {
    const { agent } = await signedInAgent("Ada");
    const boardId = await boardWith(agent);
    const list = await addList(agent, boardId, "A");

    expect((await agent.patch(`/api/lists/${list}`).send({})).status).toBe(400);
    expect((await agent.post(`/api/boards/${boardId}/lists`).send({ title: " " })).status).toBe(400);
  });

  it("deletes a list together with its cards", async () => {
    const { agent } = await signedInAgent("Ada");
    const boardId = await boardWith(agent);
    const list = await addList(agent, boardId, "A");
    await addCard(agent, list, "card");

    expect((await agent.delete(`/api/lists/${list}`)).status).toBe(204);
    expect(await snapshot(agent, boardId)).toEqual([]);
    expect(await prisma.card.count()).toBe(0);
  });
});

describe("cards", () => {
  it("adds cards at the bottom of a list", async () => {
    const { agent } = await signedInAgent("Ada");
    const boardId = await boardWith(agent);
    const list = await addList(agent, boardId, "To do");
    await addCard(agent, list, "one");
    await addCard(agent, list, "two");

    expect(await snapshot(agent, boardId)).toEqual([["To do", ["one", "two"]]]);
  });

  it("edits title and description", async () => {
    const { agent } = await signedInAgent("Ada");
    const boardId = await boardWith(agent);
    const card = await addCard(agent, await addList(agent, boardId, "L"), "old");

    const res = await agent.patch(`/api/cards/${card}`).send({ title: "new", description: "details" });
    expect(res.status).toBe(200);
    expect(res.body.card).toMatchObject({ title: "new", description: "details" });
  });

  it("moves a card within a list and to another list", async () => {
    const { agent } = await signedInAgent("Ada");
    const boardId = await boardWith(agent);
    const todo = await addList(agent, boardId, "To do");
    const done = await addList(agent, boardId, "Done");
    const a = await addCard(agent, todo, "a");
    await addCard(agent, todo, "b");
    const c = await addCard(agent, todo, "c");
    await addCard(agent, done, "x");

    await agent.post(`/api/cards/${c}/move`).send({ listId: todo, index: 0 });
    expect(await snapshot(agent, boardId)).toEqual([
      ["To do", ["c", "a", "b"]],
      ["Done", ["x"]],
    ]);

    await agent.post(`/api/cards/${a}/move`).send({ listId: done, index: 1 });
    expect(await snapshot(agent, boardId)).toEqual([
      ["To do", ["c", "b"]],
      ["Done", ["x", "a"]],
    ]);
  });

  it("clamps an out-of-range index to the end", async () => {
    const { agent } = await signedInAgent("Ada");
    const boardId = await boardWith(agent);
    const list = await addList(agent, boardId, "L");
    const a = await addCard(agent, list, "a");
    await addCard(agent, list, "b");

    await agent.post(`/api/cards/${a}/move`).send({ listId: list, index: 99 });
    expect(await snapshot(agent, boardId)).toEqual([["L", ["b", "a"]]]);
  });

  // Inserting at the top repeatedly produces keys like "Zz" and "Zy" that only sort
  // correctly by byte value, which is what the COLLATE "C" columns guarantee.
  it("keeps the right order after many inserts at the top and in the middle", async () => {
    const { agent } = await signedInAgent("Ada");
    const boardId = await boardWith(agent);
    const list = await addList(agent, boardId, "L");
    const expected: string[] = [];

    for (let i = 0; i < 30; i++) {
      const id = await addCard(agent, list, `c${i}`);
      const index = i % 3 === 0 ? 0 : Math.floor(expected.length / 2);
      await agent.post(`/api/cards/${id}/move`).send({ listId: list, index });
      expected.splice(index, 0, `c${i}`);
    }

    expect(await snapshot(agent, boardId)).toEqual([["L", expected]]);
  });

  it("gives every card a distinct position when many moves land at once", async () => {
    const { agent } = await signedInAgent("Ada");
    const boardId = await boardWith(agent);
    const from = await addList(agent, boardId, "From");
    const to = await addList(agent, boardId, "To");
    const ids: string[] = [];
    for (let i = 0; i < 10; i++) ids.push(await addCard(agent, from, `c${i}`));

    const results = await Promise.all(
      ids.map((id) => agent.post(`/api/cards/${id}/move`).send({ listId: to, index: 0 })),
    );
    expect(results.every((r) => r.status === 200)).toBe(true);

    const positions = (await prisma.card.findMany({ where: { listId: to } })).map((c) => c.position);
    expect(new Set(positions).size).toBe(10);
  });

  it("refuses to move a card to a list on another board", async () => {
    const { agent } = await signedInAgent("Ada");
    const card = await addCard(agent, await addList(agent, await boardWith(agent, "One"), "L"), "a");
    const otherList = await addList(agent, await boardWith(agent, "Two"), "L");

    const res = await agent.post(`/api/cards/${card}/move`).send({ listId: otherList, index: 0 });
    expect(res.status).toBe(400);
  });
});

describe("access control", () => {
  it("hides lists and cards from non-members with 404", async () => {
    const owner = await signedInAgent("Owner");
    const outsider = await signedInAgent("Outsider");
    const boardId = await boardWith(owner.agent);
    const list = await addList(owner.agent, boardId, "L");
    const card = await addCard(owner.agent, list, "secret");

    const o = outsider.agent;
    expect((await o.get(`/api/boards/${boardId}/lists`)).status).toBe(404);
    expect((await o.post(`/api/boards/${boardId}/lists`).send({ title: "x" })).status).toBe(404);
    expect((await o.patch(`/api/lists/${list}`).send({ title: "x" })).status).toBe(404);
    expect((await o.delete(`/api/lists/${list}`)).status).toBe(404);
    expect((await o.post(`/api/lists/${list}/cards`).send({ title: "x" })).status).toBe(404);
    expect((await o.patch(`/api/cards/${card}`).send({ title: "x" })).status).toBe(404);
    expect((await o.post(`/api/cards/${card}/move`).send({ listId: list, index: 0 })).status).toBe(404);
    expect((await o.delete(`/api/cards/${card}`)).status).toBe(404);
  });

  it("lets any board member edit lists and cards", async () => {
    const owner = await signedInAgent("Owner");
    const member = await signedInAgent("Member");
    const boardId = await boardWith(owner.agent);
    await owner.agent.post(`/api/boards/${boardId}/members`).send({ email: member.user.email });

    const list = await addList(member.agent, boardId, "Member's list");
    await addCard(member.agent, list, "Member's card");
    expect(await snapshot(owner.agent, boardId)).toEqual([["Member's list", ["Member's card"]]]);
  });
});
