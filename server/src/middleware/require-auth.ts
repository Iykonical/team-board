import type { Request, RequestHandler } from "express";
import { prisma } from "../db.ts";
import { AUTH_COOKIE, verifyToken } from "../lib/auth.ts";
import { HttpError } from "../lib/http-error.ts";
import { publicUserSelect, type PublicUser } from "../lib/users.ts";

// Rejects the request with 401 unless it carries a valid session cookie
// for a user that still exists. On success, sets req.user.
export const requireAuth: RequestHandler = async (req, _res, next) => {
  const token: unknown = req.cookies?.[AUTH_COOKIE];
  const userId = typeof token === "string" ? verifyToken(token) : null;
  if (!userId) throw new HttpError(401, "Not authenticated");

  const user = await prisma.user.findUnique({ where: { id: userId }, select: publicUserSelect });
  if (!user) throw new HttpError(401, "Not authenticated");

  req.user = user;
  next();
};

// For handlers mounted behind requireAuth.
export function currentUser(req: Request): PublicUser {
  if (!req.user) throw new HttpError(401, "Not authenticated");
  return req.user;
}
