import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.ts";
import {
  AUTH_COOKIE,
  DUMMY_HASH,
  checkPassword,
  cookieOptions,
  hashPassword,
  sessionCookieOptions,
  signToken,
} from "../lib/auth.ts";
import { HttpError } from "../lib/http-error.ts";
import { publicUserSelect } from "../lib/users.ts";
import { parse } from "../lib/validate.ts";
import { currentUser, requireAuth } from "../middleware/require-auth.ts";

export const authRouter = Router();

// Trim and lowercase first, then check the format, so " Ada@X.com " is accepted.
const email = z.string().trim().toLowerCase().pipe(z.email("Invalid email"));

const signupSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  email,
  // bcrypt only uses the first 72 bytes of a password.
  password: z.string().min(8, "Password must be at least 8 characters").max(72),
});

const loginSchema = z.object({
  email,
  password: z.string().min(1, "Password is required"),
});

authRouter.post("/signup", async (req, res) => {
  const input = parse(signupSchema, req.body);

  const existing = await prisma.user.findUnique({ where: { email: input.email } });
  if (existing) throw new HttpError(409, "An account with this email already exists");

  const user = await prisma.user.create({
    data: { name: input.name, email: input.email, passwordHash: await hashPassword(input.password) },
    select: publicUserSelect,
  });

  res.cookie(AUTH_COOKIE, signToken(user.id), sessionCookieOptions);
  res.status(201).json({ user });
});

authRouter.post("/login", async (req, res) => {
  const input = parse(loginSchema, req.body);

  const user = await prisma.user.findUnique({ where: { email: input.email } });
  const valid = await checkPassword(input.password, user?.passwordHash ?? DUMMY_HASH);
  // Same message whether the email or the password was wrong.
  if (!user || !valid) throw new HttpError(401, "Invalid email or password");

  res.cookie(AUTH_COOKIE, signToken(user.id), sessionCookieOptions);
  res.json({ user: { id: user.id, email: user.email, name: user.name, createdAt: user.createdAt } });
});

authRouter.post("/logout", (_req, res) => {
  res.clearCookie(AUTH_COOKIE, cookieOptions);
  res.status(204).end();
});

authRouter.get("/me", requireAuth, (req, res) => {
  res.json({ user: currentUser(req) });
});
