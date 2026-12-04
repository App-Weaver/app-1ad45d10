# Solitaire

Klondike solitaire built with the Next.js App Router, with **Draw 1** and **Draw 3** modes.

- No account needed: guests can play right away, and their game results and stats are saved in the browser (`localStorage`).
- Optional sign-in with email/password or Google via the Neon Auth Next.js SDK (`@neondatabase/auth`). Google must be enabled as an OAuth provider for the project in the Neon Auth console, and the deployment domain must be a trusted domain.
- For signed-in users, sessions are verified on the server (`getSession()` in the `/play` page and server actions) before account data is read or written, and finished games are stored in Neon Postgres. `proxy.ts` runs Neon Auth's middleware on every page to complete the Google OAuth flow and refresh sessions, without forcing sign-in.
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
