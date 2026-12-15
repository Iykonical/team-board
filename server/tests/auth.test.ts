import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../src/db.ts";
import { app, resetDb, signedInAgent } from "./helpers.ts";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

describe("POST /api/auth/signup", () => {
  it("creates a user, sets an httpOnly cookie and never returns the password hash", async () => {
    const res = await request(app)
      .post("/api/auth/signup")
      .send({ name: "Ada", email: "ada@example.com", password: "password123" });

    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({ name: "Ada", email: "ada@example.com" });
    expect(res.body.user).not.toHaveProperty("passwordHash");
    expect(res.headers["set-cookie"]?.[0]).toMatch(/^token=.+HttpOnly/);
  });

  it("trims and lowercases the email", async () => {
    const res = await request(app)
      .post("/api/auth/signup")
      .send({ name: "Ada", email: "  Ada@Example.COM ", password: "password123" });

    expect(res.status).toBe(201);
    expect(res.body.user.email).toBe("ada@example.com");
  });

  it("rejects a duplicate email with 409, ignoring case", async () => {
    await signedInAgent("Ada", "ada@example.com");
    const res = await request(app)
      .post("/api/auth/signup")
      .send({ name: "Other", email: "ADA@example.com", password: "password123" });

    expect(res.status).toBe(409);
  });

  it.each([
    [{ name: "Ada", email: "not-an-email", password: "password123" }, /email/i],
    [{ name: "Ada", email: "ada@example.com", password: "short" }, /8 characters/],
    [{ name: "   ", email: "ada@example.com", password: "password123" }, /name/i],
    [{}, /name/],
  ])("rejects invalid input %j with 400", async (body, message) => {
    const res = await request(app).post("/api/auth/signup").send(body);
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(message);
  });

  it("rejects malformed JSON with 400", async () => {
    const res = await request(app)
      .post("/api/auth/signup")
      .set("Content-Type", "application/json")
      .send("{not json");
    expect(res.status).toBe(400);
  });
});

describe("POST /api/auth/login", () => {
  beforeEach(() => signedInAgent("Ada", "ada@example.com"));

  it("logs in with the right password, case-insensitive email", async () => {
    const agent = request.agent(app);
    const res = await agent.post("/api/auth/login").send({ email: "ADA@example.com", password: "password123" });
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe("ada@example.com");

    const me = await agent.get("/api/auth/me");
    expect(me.status).toBe(200);
    expect(me.body.user.name).toBe("Ada");
  });

  it("gives the same 401 for a wrong password and an unknown email", async () => {
    const wrongPassword = await request(app)
      .post("/api/auth/login")
      .send({ email: "ada@example.com", password: "wrong-password" });
    const unknownEmail = await request(app)
      .post("/api/auth/login")
      .send({ email: "nobody@example.com", password: "password123" });

    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body.error).toBe(unknownEmail.body.error);
  });
});

describe("GET /api/auth/me and logout", () => {
  it("returns 401 without a cookie", async () => {
    const res = await request(app).get("/api/auth/me");
    expect(res.status).toBe(401);
  });

  it("returns 401 for a tampered token", async () => {
    const res = await request(app).get("/api/auth/me").set("Cookie", "token=abc.def.ghi");
    expect(res.status).toBe(401);
  });

  it("returns 401 after the user is deleted, even with a valid token", async () => {
    const { agent, user } = await signedInAgent("Ada");
    await prisma.user.delete({ where: { id: user.id } });
    const res = await agent.get("/api/auth/me");
    expect(res.status).toBe(401);
  });

  it("logout clears the session", async () => {
    const { agent } = await signedInAgent("Ada");
    expect((await agent.get("/api/auth/me")).status).toBe(200);

    const out = await agent.post("/api/auth/logout");
    expect(out.status).toBe(204);
    expect((await agent.get("/api/auth/me")).status).toBe(401);
  });
});
