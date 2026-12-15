import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { prisma } from "../src/db.ts";
import { resetDb } from "./helpers.ts";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

describe("rate limiting", () => {
  it("blocks an IP after 10 failed logins in a row", async () => {
    const app = createApp({ rateLimit: true });
    await request(app)
      .post("/api/auth/signup")
      .send({ name: "Ada", email: "ada@example.com", password: "password123" });

    for (let i = 0; i < 10; i++) {
      const res = await request(app).post("/api/auth/login").send({ email: "ada@example.com", password: "wrong" });
      expect(res.status).toBe(401);
    }

    // Blocked now, even with the right password.
    const blocked = await request(app)
      .post("/api/auth/login")
      .send({ email: "ada@example.com", password: "password123" });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error).toMatch(/too many/i);
    expect(blocked.headers["ratelimit-policy"]).toBeDefined();
  });

  it("does not count successful logins toward the limit", async () => {
    const app = createApp({ rateLimit: true });
    await request(app)
      .post("/api/auth/signup")
      .send({ name: "Ada", email: "ada@example.com", password: "password123" });

    for (let i = 0; i < 15; i++) {
      const res = await request(app).post("/api/auth/login").send({ email: "ada@example.com", password: "password123" });
      expect(res.status).toBe(200);
    }
  });

  it("allows 5 signups per IP per hour", async () => {
    const app = createApp({ rateLimit: true });
    for (let i = 0; i < 5; i++) {
      const res = await request(app)
        .post("/api/auth/signup")
        .send({ name: `User ${i}`, email: `user${i}@example.com`, password: "password123" });
      expect(res.status).toBe(201);
    }
    const sixth = await request(app)
      .post("/api/auth/signup")
      .send({ name: "User 6", email: "user6@example.com", password: "password123" });
    expect(sixth.status).toBe(429);
  });

  it("leaves other routes alone", async () => {
    const app = createApp({ rateLimit: true });
    for (let i = 0; i < 20; i++) {
      expect((await request(app).get("/api/health")).status).toBe(200);
    }
  });
});
