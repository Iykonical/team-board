import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.ts";
import { requireCardAccess } from "../lib/access.ts";
import { HttpError } from "../lib/http-error.ts";
import { byPosition, positionForIndex } from "../lib/ordering.ts";
import { originSocket } from "../lib/request.ts";
import { parse } from "../lib/validate.ts";
import { currentUser, requireAuth } from "../middleware/require-auth.ts";
import { notifyBoard } from "../realtime.ts";

export const cardsRouter = Router();
cardsRouter.use(requireAuth);

const updateCardSchema = z
  .object({
    title: z.string().trim().min(1, "Title is required").max(200).optional(),
    description: z.string().max(5000).optional(),
  })
  .refine((v) => v.title !== undefined || v.description !== undefined, "Nothing to update");

const moveCardSchema = z.object({
  listId: z.string().min(1),
  index: z.number().int().min(0),
});

// PATCH /api/cards/:cardId: edit title and/or description.
cardsRouter.patch("/:cardId", async (req, res) => {
  const user = currentUser(req);
  const card = await requireCardAccess(req.params.cardId, user.id);
  const input = parse(updateCardSchema, req.body);

  const updated = await prisma.card.update({ where: { id: card.id }, data: input });
  notifyBoard(card.list.boardId, "lists", originSocket(req));
  res.json({ card: updated });
});

// POST /api/cards/:cardId/move: move to `index` in list `listId` (same list or another
// list on the same board). The client sends where the card should end up; the server
// works out the position key, so two clients can never write conflicting keys.
cardsRouter.post("/:cardId/move", async (req, res) => {
  const user = currentUser(req);
  const card = await requireCardAccess(req.params.cardId, user.id);
  const input = parse(moveCardSchema, req.body);

  const target = await prisma.list.findUnique({ where: { id: input.listId } });
  if (!target || target.boardId !== card.list.boardId) {
    throw new HttpError(400, "Target list must be on the same board");
  }

  const moved = await prisma.$transaction(async (tx) => {
    // Serialize moves into the same list so concurrent drops can't share a position.
    await tx.$queryRaw`SELECT id FROM "List" WHERE id = ${target.id} FOR UPDATE`;
    const siblings = await tx.card.findMany({
      where: { listId: target.id, id: { not: card.id } },
      orderBy: byPosition,
      select: { position: true },
    });
    return tx.card.update({
      where: { id: card.id },
      data: { listId: target.id, position: positionForIndex(siblings, input.index) },
    });
  });

  notifyBoard(card.list.boardId, "lists", originSocket(req));
  res.json({ card: moved });
});

// DELETE /api/cards/:cardId
cardsRouter.delete("/:cardId", async (req, res) => {
  const user = currentUser(req);
  const card = await requireCardAccess(req.params.cardId, user.id);
  await prisma.card.delete({ where: { id: card.id } });
  notifyBoard(card.list.boardId, "lists", originSocket(req));
  res.status(204).end();
});
