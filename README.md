# Team Board

A real-time collaborative task board: teams share boards of lists and cards, and every change shows up instantly for everyone on the board.

**Status:** Milestone 1 of 4 complete (backend: auth, boards, members).

| Milestone | Scope | Status |
|---|---|---|
| 1. Backend core | Signup/login, boards, members and roles, tests | Done |
| 2. The board | Lists and cards, drag and drop, React frontend | Next |
| 3. Real-time | Socket.io rooms per board, live updates, presence | Planned |
| 4. Ship it | Deploy, CI, rate limiting, screenshots and demo | Planned |

## Tech stack

- **API:** Node.js, Express 5, TypeScript
- **Database:** PostgreSQL with Prisma ORM 7
- **Auth:** bcrypt password hashing, JWT in an httpOnly cookie
- **Validation:** Zod
- **Tests:** Vitest + Supertest against a real test database

## Running locally

Requires Node.js 22+ and PostgreSQL.

```bash
createdb teamboard_dev
createdb teamboard_test

cd server
npm install
cp .env.example .env          # then set DATABASE_URL and JWT_SECRET
npx prisma migrate dev        # creates the tables
npm run dev                   # http://localhost:4000
```

```bash
npm test            # run the test suite
npm run typecheck   # TypeScript check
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

## Design decisions

- **Session in an httpOnly cookie, not localStorage.** Page JavaScript can't read the token, so an XSS bug can't steal it.
- **Non-members get 404, not 403.** The API doesn't confirm that a board id exists to people who aren't on it.
- **Same error for wrong password and unknown email,** and an unknown email still runs a bcrypt comparison, so neither the message nor the response time reveals who has an account.
- **Membership is a join table with a role** (`BoardMember`), so one user can own some boards and be a member of others.
- **Tests hit a real Postgres database** (`teamboard_test`), wiped before each test, rather than mocks, so they check the actual queries and constraints.

## Project structure

```
server/
  prisma/schema.prisma     database models
  prisma/migrations/       SQL migrations (committed)
  src/app.ts               Express app setup
  src/routes/              auth and boards endpoints
  src/middleware/          requireAuth, error handler
  src/lib/                 auth helpers, validation, errors
  tests/                   API tests
```
