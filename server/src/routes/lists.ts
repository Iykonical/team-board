import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.ts";
import { requireListAccess, requireMembership } from "../lib/access.ts";
import { byPosition, positionForIndex } from "../lib/ordering.ts";
import { originSocket } from "../lib/request.ts";
import { parse } from "../lib/validate.ts";
import { currentUser, requireAuth } from "../middleware/require-auth.ts";
import { notifyBoard } from "../realtime.ts";

export const listsRouter = Router();

const title = z.string().trim().min(1, "Title is required").max(200);

const createListSchema = z.object({ title });
const updateListSchema = z
  .object({ title: title.optional(), index: z.number().int().min(0).optional() })
  .refine((v) => v.title !== undefined || v.index !== undefined, "Nothing to update");
const createCardSchema = z.object({ title, description: z.string().max(5000).optional() });

// GET /api/boards/:boardId/lists: every list on the board, each with its cards, in display order.
listsRouter.get("/boards/:boardId/lists", requireAuth, async (req, res) => {
  const user = currentUser(req);
  const { boardId } = req.params;
  await requireMembership(boardId, user.id);

  const lists = await prisma.list.findMany({
    where: { boardId },
    orderBy: byPosition,
    include: { cards: { orderBy: byPosition } },
  });
  res.json({ lists });
});

// POST /api/boards/:boardId/lists: add a list at the right-hand end.
listsRouter.post("/boards/:boardId/lists", requireAuth, async (req, res) => {
  const user = currentUser(req);
  const { boardId } = req.params;
  await requireMembership(boardId, user.id);
  const input = parse(createListSchema, req.body);

  const list = await prisma.$transaction(async (tx) => {
    // Lock the board row so two lists added at once can't get the same position.
    await tx.$queryRaw`SELECT id FROM "Board" WHERE id = ${boardId} FOR UPDATE`;
    const last = await tx.list.findFirst({ where: { boardId }, orderBy: { position: "desc" } });
    return tx.list.create({
      data: { boardId, title: input.title, position: positionForIndex(last ? [last] : [], 1) },
    });
  });

  notifyBoard(boardId, "lists", originSocket(req));
  res.status(201).json({ list: { ...list, cards: [] } });
});

// PATCH /api/lists/:listId: rename and/or move to a new index on the board.
listsRouter.patch("/lists/:listId", requireAuth, async (req, res) => {
  const user = currentUser(req);
  const list = await requireListAccess(req.params.listId, user.id);
  const input = parse(updateListSchema, req.body);

  const updated = await prisma.$transaction(async (tx) => {
    let position: string | undefined;
    if (input.index !== undefined) {
      await tx.$queryRaw`SELECT id FROM "Board" WHERE id = ${list.boardId} FOR UPDATE`;
      const siblings = await tx.list.findMany({
        where: { boardId: list.boardId, id: { not: list.id } },
        orderBy: byPosition,
        select: { position: true },
      });
      position = positionForIndex(siblings, input.index);
    }
    return tx.list.update({ where: { id: list.id }, data: { title: input.title, position } });
  });

  notifyBoard(list.boardId, "lists", originSocket(req));
  res.json({ list: updated });
});

// DELETE /api/lists/:listId: deletes the list and its cards.
listsRouter.delete("/lists/:listId", requireAuth, async (req, res) => {
  const user = currentUser(req);
  const list = await requireListAccess(req.params.listId, user.id);
  await prisma.list.delete({ where: { id: list.id } });
  notifyBoard(list.boardId, "lists", originSocket(req));
  res.status(204).end();
});

// POST /api/lists/:listId/cards: add a card at the bottom of the list.
listsRouter.post("/lists/:listId/cards", requireAuth, async (req, res) => {
  const user = currentUser(req);
  const list = await requireListAccess(req.params.listId, user.id);
  const input = parse(createCardSchema, req.body);

  const card = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "List" WHERE id = ${list.id} FOR UPDATE`;
    const last = await tx.card.findFirst({ where: { listId: list.id }, orderBy: { position: "desc" } });
    return tx.card.create({
      data: {
        listId: list.id,
        title: input.title,
        description: input.description ?? "",
        position: positionForIndex(last ? [last] : [], 1),
      },
    });
  });

  notifyBoard(list.boardId, "lists", originSocket(req));
  res.status(201).json({ card });
});
