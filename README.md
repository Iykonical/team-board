# Team Board

A real-time collaborative task board: teams share boards of lists and cards, and every change shows up instantly for everyone on the board.

**Status:** Milestone 2 of 4 complete (backend plus a working React board with drag and drop).

| Milestone | Scope | Status |
|---|---|---|
| 1. Backend core | Signup/login, boards, members and roles, tests | Done |
| 2. The board | Lists and cards, drag and drop, React frontend | Done |
| 3. Real-time | Socket.io rooms per board, live updates, presence | Next |
| 4. Ship it | Deploy, CI, rate limiting, screenshots and demo | Planned |

## Features

- Sign up, log in, log out (session in an httpOnly cookie)
- Create boards; add teammates by email; owner and member roles
- Lists and cards; drag cards within and between lists; drag lists to reorder
- Card details with a description; rename lists and boards inline
- Optimistic UI: every change shows instantly and is corrected from the server if a request fails

## Tech stack

- **Frontend:** React 19, TypeScript, Vite, React Router, TanStack Query, dnd-kit
- **API:** Node.js, Express 5, TypeScript, Zod validation
- **Database:** PostgreSQL with Prisma ORM 7
- **Auth:** bcrypt password hashing, JWT in an httpOnly cookie
- **Tests:** Vitest + Supertest against a real test database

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

## Design decisions

**Ordering with fractional indexes.** Each list and card stores a `position` string such as `a0`, `a0V` or `a1`, and sorting by it gives the display order. Moving a card computes a key between its new neighbours (with [`fractional-indexing`](https://github.com/rocicorp/fractional-indexing)), so a move updates one row instead of renumbering the whole list.

**`COLLATE "C"` on position columns.** These keys only sort correctly byte by byte (`Z` before `a`). Postgres's usual `en_US.UTF-8` collation ignores case first and would put cards in the wrong order. The migration sets byte-order collation on those columns, and a test that inserts 30 cards at the top and middle fails without it.

**Row locks for concurrent moves.** Each move runs in a transaction that locks the destination list (`SELECT … FOR UPDATE`) before computing the new key. Without it, two people dropping cards into the same spot at once would get identical positions. A test fires 10 simultaneous moves and checks every position is distinct; it fails if the lock is removed.

**The client sends an index, the server picks the key.** A client says "put this card at index 2 of list X"; it never sends a position string. Stale or malicious clients can't corrupt the ordering, and an index past the end is clamped.

**Optimistic updates.** The UI updates the cached board immediately, sends the request, then re-fetches. If a request fails, the board snaps back to the server's state and a banner explains why.

**Session in an httpOnly cookie, not localStorage.** Page JavaScript can't read the token, so an XSS bug can't steal it. In development Vite proxies `/api`, so the cookie is same-origin.

**Non-members get 404, not 403.** The API doesn't confirm that a board, list or card id exists to people who aren't on that board.

**Same error for wrong password and unknown email,** and an unknown email still runs a bcrypt comparison, so neither the message nor the response time reveals who has an account.

**Tests hit a real Postgres database** (`teamboard_test`), wiped before each test, rather than mocks, so they check the actual queries, constraints and locking.

## Project structure

```
server/
  prisma/schema.prisma     database models
  prisma/migrations/       SQL migrations (committed)
  src/app.ts               Express app setup
  src/routes/              auth, boards, lists, cards
  src/lib/access.ts        membership checks shared by every route
  src/lib/ordering.ts      fractional-index positions
  tests/                   API tests
client/
  src/board-hooks.ts       data fetching and optimistic updates
  src/components/BoardView.tsx   drag-and-drop logic
  src/components/ListColumn.tsx  a list and its cards
  src/pages/               login/signup, boards, board
```
