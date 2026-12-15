import { config } from "dotenv";
import { z } from "zod";

// Loads .env into process.env. Variables that are already set win,
// so the test runner's .env.test values are not overwritten.
config({ quiet: true });

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32, "must be at least 32 characters"),
  // Where the React app is served from. On Render it's the service's own URL,
  // which Render provides as RENDER_EXTERNAL_URL.
  CLIENT_ORIGIN: z.string().min(1).default(process.env.RENDER_EXTERNAL_URL ?? ""),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const problems = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`);
  console.error(`Invalid environment variables:\n${problems.join("\n")}`);
  process.exit(1);
}

export const env = parsed.data;
