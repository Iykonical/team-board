import { existsSync } from "node:fs";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";

// Needs the client built first (npm run build in client/). CI always builds it;
// locally these tests are skipped until you do.
const built = existsSync(new URL("../../client/dist/index.html", import.meta.url));

describe.skipIf(!built && !process.env.CI)("serving the React app in production", () => {
  const app = createApp({ serveClient: true, rateLimit: false });

  it("serves index.html at the root", async () => {
    const res = await request(app).get("/");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/text\/html/);
    expect(res.text).toContain('<div id="root">');
  });

  it("serves index.html for app routes so a page refresh works", async () => {
    const res = await request(app).get("/boards/some-board-id");
    expect(res.status).toBe(200);
    expect(res.text).toContain('<div id="root">');
    expect(res.headers["cache-control"]).toBe("no-cache");
  });

  it("serves hashed assets with long-lived caching", async () => {
    const html = (await request(app).get("/")).text;
    const asset = html.match(/\/assets\/[^"]+\.js/)?.[0];
    expect(asset).toBeDefined();

    const res = await request(app).get(asset!);
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toContain("immutable");
  });

  it("still returns JSON 404s for unknown API routes", async () => {
    const res = await request(app).get("/api/does-not-exist");
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "Not found" });
  });
});
