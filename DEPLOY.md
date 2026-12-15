# Deploying Team Board

One Render web service runs everything: it builds the React app, and the Express server serves the app, the API and WebSockets from one URL. The database is Postgres on Neon. Both have free tiers.

Why one service instead of Vercel + Render: with a single origin, the login cookie, API calls and sockets are all same-site, exactly like local development. Splitting the frontend onto another domain would need cross-site cookies (`SameSite=None`) and CSRF protection.

## 1. Push the code to GitHub

```bash
cd team-board
git init
git add .
git commit -m "Team Board"
```

Create an empty repository on GitHub (no README), then follow its "push an existing repository" instructions. Before pushing, check that `server/.env` is **not** listed by `git status`; it's gitignored.

Pushing also starts the CI workflow (`.github/workflows/ci.yml`): it builds the client and runs the type checks, all server tests against a real Postgres, and `npm audit`. See the **Actions** tab.

## 2. Create the database on Neon

1. Sign up at neon.com and create a project. Pick the region closest to your Render region (Render's is set to Frankfurt in `render.yaml`).
2. Copy the connection string from **Connect**. It looks like `postgresql://user:password@host/dbname?sslmode=require`.
3. Use the **direct** connection string (host without `-pooler`). Prisma migrations need a direct connection.

Keep this string private: it contains the database password.

## 3. Create the service on Render

1. Sign up at render.com and connect your GitHub account.
2. **New → Blueprint**, pick the repository. Render reads `render.yaml`.
3. When asked for `DATABASE_URL`, paste the Neon string. `JWT_SECRET` is generated for you.
4. Create. The first deploy runs `npm run build` (installs both apps, builds React), then `npm start` (applies database migrations, starts the server).
5. Open the `https://team-board-xxxx.onrender.com` URL and sign up.

Every push to `main` redeploys automatically.

## What to expect on the free tier

- **Sleeps after 15 minutes idle.** The next visit takes about a minute to wake it. Mention this if you share the link with a recruiter, or open it yourself a minute before a demo.
- **One instance.** That's what the realtime design assumes (see "Single server instance" in the README).

## If something goes wrong

| Symptom | Likely cause |
|---|---|
| Build fails at `prisma generate` | Check the Node version in the log is 22.12+ (set by `engines` in the root `package.json`). |
| Deploy fails at `prisma migrate deploy` | `DATABASE_URL` is wrong, or is the pooled (`-pooler`) Neon URL. |
| "Invalid environment variables" in the log | `JWT_SECRET` or `DATABASE_URL` is missing in the service's **Environment** tab. |
| Site loads but stays on "Reconnecting…" | Socket origin check: `CLIENT_ORIGIN` must equal the site's URL exactly. It defaults to Render's `RENDER_EXTERNAL_URL`; if you add a custom domain, set `CLIENT_ORIGIN` to it. |
| Everyone gets "Too many login attempts" at once | The rate limiter is seeing the proxy's IP instead of users'. Adjust `trust proxy` in `server/src/app.ts`. |
