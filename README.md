# Solitaire

Klondike solitaire built with the Next.js App Router, with **Draw 1** and **Draw 3** modes.

- No account needed: guests can play right away, and their game results and stats are saved in the browser (`localStorage`).
- Optional sign-in with email/password or Google via the Neon Auth Next.js SDK (`@neondatabase/auth`). Google must be enabled as an OAuth provider for the project in the Neon Auth console, and the deployment domain must be a trusted domain.
- For signed-in users, sessions are verified on the server (`getSession()` in the `/play` page and server actions) before account data is read or written, and finished games are stored in Neon Postgres. `proxy.ts` runs Neon Auth's middleware on every page to complete the Google OAuth flow and refresh sessions, without forcing sign-in.
- Adaptive difficulty with five levels per draw mode (Beginner, Easy, Medium, Hard, Expert). Winning moves the next game up a level; losing (or abandoning a game after making moves) moves it down. Every deal is winnable: a depth-first solver (`lib/solver.ts`) must find a full solution before a shuffle can be dealt, and shuffles it can't prove are discarded. Among proven-winnable deals, difficulty is rated by how poorly a greedy player does and how much search the solver needed (`lib/difficulty.ts`), and the deal is picked from the band that matches the level. Dealing runs in a Web Worker (`lib/deal.worker.ts`) so the board stays responsive. The level is derived from the last finished game in that mode, stored in the browser for guests and in the `tier` column of `solitaire_games` for signed-in users.
- Stats show games played, wins, win rate, best time and best score per mode.
- The in-progress game is kept in the browser's `localStorage`, so a refresh resumes the deal.

## How to play

Click the stock to draw (1 or 3 cards, depending on the mode). Move cards by clicking a card and then its destination, by dragging, or by double-clicking to send it to a foundation (or the first legal tableau spot). Undo, new game, and auto-complete are in the toolbar.

## Environment variables (server only)

| Name | Purpose |
| --- | --- |
| `DATABASE_URL` | Neon Postgres connection string |
| `NEON_AUTH_BASE_URL` | Neon Auth base URL |
| `NEON_AUTH_COOKIE_SECRET` | Secret (32+ chars) used to sign session cookies |

## Database migrations

App-owned migrations live in `lib/migrations.ts` and are applied automatically on first database access (tracked in `app_schema_migrations`, serialized with an advisory lock). They only create app tables in the default schema; the managed `neon_auth` schema is never modified.

## Development

```bash
npm install
npm run dev
```
