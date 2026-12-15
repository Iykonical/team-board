import { prisma } from "../db.ts";
import { HttpError } from "./http-error.ts";

function findMembership(boardId: string, userId: string) {
  return prisma.boardMember.findUnique({ where: { boardId_userId: { boardId, userId } } });
}

// Loads the caller's membership of a board. Non-members get 404, not 403,
// so the API doesn't reveal which board ids exist.
export async function requireMembership(boardId: string, userId: string) {
  const membership = await findMembership(boardId, userId);
  if (!membership) throw new HttpError(404, "Board not found");
  return membership;
}

export async function requireOwner(boardId: string, userId: string) {
  const membership = await requireMembership(boardId, userId);
  if (membership.role !== "OWNER") throw new HttpError(403, "Only the board owner can do this");
  return membership;
}

// Finds a list and checks the caller belongs to its board. 404 either way,
// so non-members can't tell a missing list from someone else's.
export async function requireListAccess(listId: string, userId: string) {
  const list = await prisma.list.findUnique({ where: { id: listId } });
  if (!list || !(await findMembership(list.boardId, userId))) {
    throw new HttpError(404, "List not found");
  }
  return list;
}

export async function requireCardAccess(cardId: string, userId: string) {
  const card = await prisma.card.findUnique({
    where: { id: cardId },
    include: { list: { select: { boardId: true } } },
  });
  if (!card || !(await findMembership(card.list.boardId, userId))) {
    throw new HttpError(404, "Card not found");
  }
  return card;
}
