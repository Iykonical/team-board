import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";
import { env } from "./env.ts";
import { HttpError } from "./lib/http-error.ts";
import { errorHandler } from "./middleware/error-handler.ts";
import { authRouter } from "./routes/auth.ts";
import { boardsRouter } from "./routes/boards.ts";
import { cardsRouter } from "./routes/cards.ts";
import { listsRouter } from "./routes/lists.ts";

// The React production build (client/dist), served by this app in production.
const CLIENT_DIST = fileURLToPath(new URL("../../client/dist", import.meta.url));

type AppOptions = {
  // Limit login/signup attempts per IP. Off in most tests, which sign up many users from one IP.
  rateLimit?: boolean;
  // Serve the built React app, so the site, API and sockets share one origin.
  serveClient?: boolean;
};

// Builds the Express app without starting a server, so tests can use it directly.
export function createApp({
  rateLimit: limitAuth = env.NODE_ENV !== "test",
  serveClient = env.NODE_ENV === "production",
}: AppOptions = {}) {
  const app = express();

  // Behind Render's proxy, req.ip must come from X-Forwarded-For, or every user
  // would share the proxy's IP and one person could rate-limit everyone.
  // UNVERIFIED: Render's docs don't state the number of proxy hops; 1 is the usual
  // value for a single load balancer. If rate limits behave oddly in production,
  // check what req.ip reports.
  if (env.NODE_ENV === "production") app.set("trust proxy", 1);

  app.use(helmet());
  // Only matters in development, where the React app runs on its own port.
  app.use(cors({ origin: env.CLIENT_ORIGIN, credentials: true }));
  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());

  if (limitAuth) {
    // Slows password guessing: 10 failed logins per IP per 15 minutes.
    // Successful logins don't count, so a real user mistyping once isn't punished.
    app.use(
      "/api/auth/login",
      rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 10,
        skipSuccessfulRequests: true,
        standardHeaders: "draft-8",
        legacyHeaders: false,
        message: { error: "Too many login attempts. Try again in 15 minutes." },
      }),
    );
    // Stops one IP from mass-creating accounts.
    app.use(
      "/api/auth/signup",
      rateLimit({
        windowMs: 60 * 60 * 1000,
        limit: 5,
        standardHeaders: "draft-8",
        legacyHeaders: false,
        message: { error: "Too many accounts created from this network. Try again later." },
      }),
    );
  }

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });
  app.use("/api/auth", authRouter);
  app.use("/api/boards", boardsRouter);
  app.use("/api", listsRouter);
  app.use("/api/cards", cardsRouter);

  // Unknown API routes get a JSON 404, never the React page.
  app.use("/api", () => {
    throw new HttpError(404, "Not found");
  });

  if (serveClient) {
    if (!existsSync(CLIENT_DIST)) {
      throw new Error(`Client build not found at ${CLIENT_DIST}. Run "npm run build" in client/ first.`);
    }
    // Hashed asset files never change, so browsers may cache them for a year.
    app.use("/assets", express.static(`${CLIENT_DIST}/assets`, { immutable: true, maxAge: "1y" }));
    app.use(express.static(CLIENT_DIST, { index: false }));
    // Any other GET is a page of the single-page app (e.g. /boards/123): send index.html
    // and let React Router pick the screen.
    app.get("/{*path}", (_req, res) => {
      res.sendFile(`${CLIENT_DIST}/index.html`, { headers: { "Cache-Control": "no-cache" } });
    });
  }

  app.use(() => {
    throw new HttpError(404, "Not found");
  });
  app.use(errorHandler);

  return app;
}
