# Team Board

A real-time collaborative task board: teams share boards of lists and cards, and every change shows up instantly for everyone on the board.

**Status:** All 4 milestones complete and deployed. Deployment steps are in [DEPLOY.md](DEPLOY.md).

**Live demo:** https://team-board-dw8y.onrender.com (free hosting: the first visit after 15 idle minutes takes about a minute to wake up)

![CI](https://github.com/Iykonical/team-board/actions/workflows/ci.yml/badge.svg)

| Milestone | Scope | Status |
|---|---|---|
| 1. Backend core | Signup/login, boards, members and roles, tests | Done |
| 2. The board | Lists and cards, drag and drop, React frontend | Done |
| 3. Real-time | Socket.io rooms per board, live updates, presence | Done |
| 4. Ship it | Deploy, CI, rate limiting, screenshots and demo | Done (deploy: see DEPLOY.md) |

## Features

- Sign up, log in, log out (session in an httpOnly cookie)
- Create boards; add teammates by email; owner and member roles
- Lists and cards; drag cards within and between lists; drag lists to reorder
- Card details with a description; rename lists and boards inline
- Optimistic UI: every change shows instantly and is corrected from the server if a request fails
- Live collaboration: changes by teammates appear without reloading; see who else is viewing the board
- Removed members and viewers of a deleted board are sent back to their board list with a notice
- Login and signup rate limiting per IP

## Tech stack

- **Frontend:** React 19, TypeScript, Vite, React Router, TanStack Query, dnd-kit
- **API:** Node.js, Express 5, TypeScript, Zod validation, Socket.io
- **Database:** PostgreSQL with Prisma ORM 7
- **Auth:** bcrypt password hashing, JWT in an httpOnly cookie
- **Tests:** Vitest + Supertest against a real test database
- **CI/deploy:** GitHub Actions, Render (one service), Neon Postgres

## Running locally

Requires Node.js 22+ and PostgreSQL.

```bash
createdb teamboard_dev
createdb teamboard_test
```

API (terminal 1):

```bash
cd server
npm install
cp .env.example .env          # then set DATABASE_URL and JWT_SECRET
npx prisma migrate dev        # creates the tables
npm run dev                   # http://localhost:4000
```

Frontend (terminal 2):

```bash
cd client
npm install
npm run dev                   # http://localhost:5173
```

Vite forwards `/api` requests to the API on port 4000, so open http://localhost:5173.

Checks:

```bash
cd server && npm test && npm run typecheck
cd client && npm run build    # type-checks, then builds
```

The tests that check production serving of the React app run only after `client` has been built (CI always builds it first).

Production mode locally, the same way Render runs it (from the repo root):

```bash
npm run build
NODE_ENV=production CLIENT_ORIGIN=http://localhost:4000 npm start   # http://localhost:4000
```

## API

All responses are JSON. Errors look like `{ "error": "message" }`.

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/api/auth/signup` | | Create an account and start a session |
| POST | `/api/auth/login` | | Start a session |
| POST | `/api/auth/logout` | | End the session |
| GET | `/api/auth/me` | ✓ | The signed-in user |
| GET | `/api/boards` | ✓ | Boards you belong to |
| POST | `/api/boards` | ✓ | Create a board (you become owner) |
| GET | `/api/boards/:id` | member | Board with its members |
| PATCH | `/api/boards/:id` | owner | Rename |
| DELETE | `/api/boards/:id` | owner | Delete |
| POST | `/api/boards/:id/members` | owner | Add a registered user by email |
| DELETE | `/api/boards/:id/members/:userId` | owner, or self | Remove a member, or leave |
| GET | `/api/boards/:id/lists` | member | Lists with their cards, in order |
| POST | `/api/boards/:id/lists` | member | Add a list at the end |
| PATCH | `/api/lists/:id` | member | Rename (`title`) and/or move (`index`) |
| DELETE | `/api/lists/:id` | member | Delete a list and its cards |
| POST | `/api/lists/:id/cards` | member | Add a card at the bottom |
| PATCH | `/api/cards/:id` | member | Edit `title` / `description` |
| POST | `/api/cards/:id/move` | member | Move to `{ listId, index }` |
| DELETE | `/api/cards/:id` | member | Delete a card |

## Real-time events

Sockets connect to the same server and authenticate with the same session cookie.

| Direction | Event | Meaning |
|---|---|---|
| client → server | `board:join` (boardId, ack) | Start receiving a board's events (members only) |
| client → server | `board:leave` (boardId) | Stop receiving them |
| server → client | `board:event` `{ boardId, type }` | `lists` changed, `board` (name/members) changed, board `deleted`, or you were `removed` |
| server → client | `presence` `{ boardId, users }` | Who is viewing the board now |
| server → client | `boards:changed` | Your list of boards changed |

## Design decisions

**Real-time: "something changed" messages, then re-fetch.** After a write, the server sends the board's room a small message (`{ type: "lists" }`), and each client re-fetches that part through the normal API. Sending full data with each change would save a request but means two code paths that can drift apart. One source of truth was worth the extra request at this scale.

**No echo to the tab that made the change.** Requests carry the tab's socket id in an `X-Socket-Id` header, and the server broadcasts to everyone except that socket. Other tabs of the same user still update.

**Sockets use the cookie session, plus an origin check.** The handshake reads the same httpOnly cookie as the API, and connections whose `Origin` isn't the app are refused. This blocks cross-site WebSocket hijacking, where another site opens a socket that rides on the user's cookie. A test confirms a foreign origin is rejected.

**Catching up after a disconnect.** Messages sent while a client is offline are lost, so on reconnect the client re-joins the room and re-fetches the board. While the connection is down, the header shows "Reconnecting…".

**Live updates don't fight local edits.** If a teammate's change arrives while one of your own requests is still in flight, the client skips that re-fetch, because your request re-fetches when it finishes anyway. Re-fetching mid-request could briefly undo your optimistic update. During a drag, the board is drawn from local drag state, so incoming updates never move cards under your cursor.

**Single server instance.** Rooms and presence live in that server's memory. Running several API instances would need the Socket.io Redis adapter, which isn't needed for this project's scale.

**Ordering with fractional indexes.** Each list and card stores a `position` string such as `a0`, `a0V` or `a1`, and sorting by it gives the display order. Moving a card computes a key between its new neighbours (with [`fractional-indexing`](https://github.com/rocicorp/fractional-indexing)), so a move updates one row instead of renumbering the whole list.

**`COLLATE "C"` on position columns.** These keys only sort correctly byte by byte (`Z` before `a`). Postgres's usual `en_US.UTF-8` collation ignores case first and would put cards in the wrong order. The migration sets byte-order collation on those columns, and a test that inserts 30 cards at the top and middle fails without it.

**Row locks for concurrent moves.** Each move runs in a transaction that locks the destination list (`SELECT … FOR UPDATE`) before computing the new key. Without it, two people dropping cards into the same spot at once would get identical positions. A test fires 10 simultaneous moves and checks every position is distinct; it fails if the lock is removed.

**The client sends an index, the server picks the key.** A client says "put this card at index 2 of list X"; it never sends a position string. Stale or malicious clients can't corrupt the ordering, and an index past the end is clamped.

**Optimistic updates.** The UI updates the cached board immediately, sends the request, then re-fetches. If a request fails, the board snaps back to the server's state and a banner explains why.

**Session in an httpOnly cookie, not localStorage.** Page JavaScript can't read the token, so an XSS bug can't steal it. In development Vite proxies `/api`, so the cookie is same-origin.

**Non-members get 404, not 403.** The API doesn't confirm that a board, list or card id exists to people who aren't on that board.

**Same error for wrong password and unknown email,** and an unknown email still runs a bcrypt comparison, so neither the message nor the response time reveals who has an account.

**Tests hit a real Postgres database** (`teamboard_test`), wiped before each test, rather than mocks, so they check the actual queries, constraints and locking.

**One deployed service.** In production, Express serves the built React app as well as the API and sockets, so everything is on one origin. The cookie stays `SameSite=Lax`, no cross-site cookie or CSRF tokens are needed, and the socket origin check stays simple. Hashed asset files are cached for a year; `index.html` is never cached, so a deploy shows up on the next load.

**Rate limiting where it matters.** Failed logins are limited to 10 per IP per 15 minutes (successful ones don't count), and signups to 5 per IP per hour. Limits are in memory, which fits a single instance. Behind Render's proxy, Express is told to trust one proxy hop so it sees each user's real IP, not the proxy's.

## Project structure

```
server/
  prisma/schema.prisma     database models
  prisma/migrations/       SQL migrations (committed)
  src/app.ts               Express app setup
  src/routes/              auth, boards, lists, cards
  src/lib/access.ts        membership checks shared by every route
  src/lib/ordering.ts      fractional-index positions
  src/realtime.ts          Socket.io: auth, rooms, presence, broadcasts
  tests/                   API tests
client/
  src/board-hooks.ts       data fetching and optimistic updates
  src/realtime.tsx         socket connection, live updates, presence
  src/components/BoardView.tsx   drag-and-drop logic
  src/components/ListColumn.tsx  a list and its cards
  src/pages/               login/signup, boards, board
```
