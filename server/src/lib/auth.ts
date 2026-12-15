import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import type { CookieOptions } from "express";
import { env } from "../env.ts";

export const AUTH_COOKIE = "token";

const SESSION_DAYS = 7;
// Fewer rounds in tests keeps the suite fast; never lower it in production.
const SALT_ROUNDS = env.NODE_ENV === "test" ? 4 : 10;

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, SALT_ROUNDS);
}

export function checkPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

// Compared against when an email isn't registered, so a login attempt takes
// about as long either way and response time doesn't reveal which emails exist.
export const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", SALT_ROUNDS);

export function signToken(userId: string): string {
  return jwt.sign({ sub: userId }, env.JWT_SECRET, {
    algorithm: "HS256",
    expiresIn: `${SESSION_DAYS}d`,
  });
}

// Returns the user id, or null for a missing, expired or tampered token.
export function verifyToken(token: string): string | null {
  try {
    const payload = jwt.verify(token, env.JWT_SECRET, { algorithms: ["HS256"] });
    return typeof payload === "object" && typeof payload.sub === "string" ? payload.sub : null;
  } catch {
    return null;
  }
}

// httpOnly: page JavaScript can't read the token, which limits damage from XSS.
// secure: only sent over HTTPS in production.
export const cookieOptions: CookieOptions = {
  httpOnly: true,
  secure: env.NODE_ENV === "production",
  sameSite: "lax",
  path: "/",
};

export const sessionCookieOptions: CookieOptions = {
  ...cookieOptions,
  maxAge: SESSION_DAYS * 24 * 60 * 60 * 1000,
};
