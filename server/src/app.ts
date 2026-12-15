import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { env } from "./env.ts";
import { HttpError } from "./lib/http-error.ts";
import { errorHandler } from "./middleware/error-handler.ts";
import { authRouter } from "./routes/auth.ts";
import { boardsRouter } from "./routes/boards.ts";
import { cardsRouter } from "./routes/cards.ts";
import { listsRouter } from "./routes/lists.ts";

// Builds the Express app without starting a server, so tests can use it directly.
export function createApp() {
  const app = express();

  app.use(helmet());
  // credentials: true lets the browser send the auth cookie from the React app's origin.
  app.use(cors({ origin: env.CLIENT_ORIGIN, credentials: true }));
  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });
  app.use("/api/auth", authRouter);
  app.use("/api/boards", boardsRouter);
  app.use("/api", listsRouter);
  app.use("/api/cards", cardsRouter);

  app.use(() => {
    throw new HttpError(404, "Not found");
  });
  app.use(errorHandler);

  return app;
}
