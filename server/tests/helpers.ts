import request from "supertest";
import { createApp } from "../src/app.ts";
import { prisma } from "../src/db.ts";

export const app = createApp();

// Empties every table. Called before each test so tests don't affect each other.
export async function resetDb() {
  await prisma.$executeRawUnsafe('TRUNCATE "Card", "List", "BoardMember", "Board", "User" CASCADE');
}

// Signs up a user and returns a supertest agent that keeps their auth cookie.
export async function signedInAgent(name: string, email = `${name.toLowerCase()}@example.com`) {
  const agent = request.agent(app);
  const res = await agent.post("/api/auth/signup").send({ name, email, password: "password123" });
  if (res.status !== 201) throw new Error(`signup failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { agent, user: res.body.user as { id: string; email: string; name: string } };
}
