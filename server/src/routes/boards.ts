import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.ts";
import { HttpError } from "../lib/http-error.ts";
import { parse } from "../lib/validate.ts";
import { currentUser, requireAuth } from "../middleware/require-auth.ts";

export const boardsRouter = Router();
boardsRouter.use(requireAuth);

const boardNameSchema = z.object({
  name: z.string().trim().min(1, "Board name is required").max(100),
});

const addMemberSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email("Invalid email")),
});

// Loads the caller's membership of a board. Non-members get 404, not 403,
// so the API doesn't reveal which board ids exist.
async function requireMembership(boardId: string, userId: string) {
  const membership = await prisma.boardMember.findUnique({
    where: { boardId_userId: { boardId, userId } },
  });
  if (!membership) throw new HttpError(404, "Board not found");
  return membership;
}

async function requireOwner(boardId: string, userId: string) {
  const membership = await requireMembership(boardId, userId);
  if (membership.role !== "OWNER") throw new HttpError(403, "Only the board owner can do this");
  return membership;
}

// GET /api/boards: boards the caller belongs to, most recently updated first.
boardsRouter.get("/", async (req, res) => {
  const user = currentUser(req);
  const memberships = await prisma.boardMember.findMany({
    where: { userId: user.id },
    include: { board: { include: { _count: { select: { members: true } } } } },
    orderBy: { board: { updatedAt: "desc" } },
  });

  res.json({
    boards: memberships.map(({ board, role }) => ({
      id: board.id,
      name: board.name,
      role,
      memberCount: board._count.members,
      createdAt: board.createdAt,
      updatedAt: board.updatedAt,
    })),
  });
});

// POST /api/boards: create a board; the creator becomes its owner.
boardsRouter.post("/", async (req, res) => {
  const user = currentUser(req);
  const { name } = parse(boardNameSchema, req.body);

  const board = await prisma.board.create({
    data: { name, members: { create: { userId: user.id, role: "OWNER" } } },
  });

  res.status(201).json({
    board: { id: board.id, name: board.name, role: "OWNER", memberCount: 1, createdAt: board.createdAt, updatedAt: board.updatedAt },
  });
});

// GET /api/boards/:boardId: one board with its members.
boardsRouter.get("/:boardId", async (req, res) => {
  const user = currentUser(req);
  const { boardId } = req.params;
  const membership = await requireMembership(boardId, user.id);

  const board = await prisma.board.findUniqueOrThrow({
    where: { id: boardId },
    include: {
      members: {
        include: { user: { select: { id: true, name: true, email: true } } },
        orderBy: { joinedAt: "asc" },
      },
    },
  });

  res.json({
    board: {
      id: board.id,
      name: board.name,
      role: membership.role,
      createdAt: board.createdAt,
      updatedAt: board.updatedAt,
      members: board.members.map((m) => ({ ...m.user, role: m.role, joinedAt: m.joinedAt })),
    },
  });
});

// PATCH /api/boards/:boardId: rename (owner only).
boardsRouter.patch("/:boardId", async (req, res) => {
  const user = currentUser(req);
  const { boardId } = req.params;
  await requireOwner(boardId, user.id);
  const { name } = parse(boardNameSchema, req.body);

  const board = await prisma.board.update({ where: { id: boardId }, data: { name } });
  res.json({ board: { id: board.id, name: board.name, updatedAt: board.updatedAt } });
});

// DELETE /api/boards/:boardId: delete the board and its memberships (owner only).
boardsRouter.delete("/:boardId", async (req, res) => {
  const user = currentUser(req);
  const { boardId } = req.params;
  await requireOwner(boardId, user.id);

  await prisma.board.delete({ where: { id: boardId } });
  res.status(204).end();
});

// POST /api/boards/:boardId/members: add a registered user by email (owner only).
boardsRouter.post("/:boardId/members", async (req, res) => {
  const user = currentUser(req);
  const { boardId } = req.params;
  await requireOwner(boardId, user.id);
  const { email } = parse(addMemberSchema, req.body);

  const invitee = await prisma.user.findUnique({
    where: { email },
    select: { id: true, name: true, email: true },
  });
  if (!invitee) throw new HttpError(404, "No user with that email");

  const already = await prisma.boardMember.findUnique({
    where: { boardId_userId: { boardId, userId: invitee.id } },
  });
  if (already) throw new HttpError(409, "That user is already a member");

  const member = await prisma.boardMember.create({
    data: { boardId, userId: invitee.id, role: "MEMBER" },
  });

  res.status(201).json({ member: { ...invitee, role: member.role, joinedAt: member.joinedAt } });
});

// DELETE /api/boards/:boardId/members/:userId
// A member can remove themselves (leave). The owner can remove anyone else.
boardsRouter.delete("/:boardId/members/:userId", async (req, res) => {
  const user = currentUser(req);
  const { boardId, userId: targetId } = req.params;
  const membership = await requireMembership(boardId, user.id);

  if (targetId === user.id) {
    if (membership.role === "OWNER") {
      throw new HttpError(409, "The owner can't leave the board; delete it instead");
    }
  } else if (membership.role !== "OWNER") {
    throw new HttpError(403, "Only the board owner can remove members");
  }

  const { count } = await prisma.boardMember.deleteMany({ where: { boardId, userId: targetId } });
  if (count === 0) throw new HttpError(404, "Member not found");

  res.status(204).end();
});
