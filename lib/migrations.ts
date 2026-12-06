export interface Migration {
  id: string;
  statements: string[];
}

// App-owned schema only. The managed neon_auth schema is never touched.
export const MIGRATIONS: Migration[] = [
  {
    id: "0001_solitaire_games",
    statements: [
      `CREATE TABLE IF NOT EXISTS solitaire_games (
        id BIGSERIAL PRIMARY KEY,
        user_id TEXT NOT NULL,
        draw_mode SMALLINT NOT NULL CHECK (draw_mode IN (1, 3)),
        won BOOLEAN NOT NULL,
        moves INTEGER NOT NULL CHECK (moves >= 0),
        duration_seconds INTEGER NOT NULL CHECK (duration_seconds >= 0),
        score INTEGER NOT NULL CHECK (score >= 0),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`,
      `CREATE INDEX IF NOT EXISTS solitaire_games_user_created_idx
        ON solitaire_games (user_id, created_at DESC)`,
    ],
  },
  {
    id: "0002_solitaire_games_tier",
    statements: [
      `ALTER TABLE solitaire_games
        ADD COLUMN IF NOT EXISTS tier SMALLINT CHECK (tier BETWEEN 1 AND 5)`,
    ],
  },
  {
    id: "0003_solitaire_games_hints",
    statements: [
      `ALTER TABLE solitaire_games
        ADD COLUMN IF NOT EXISTS hints INTEGER NOT NULL DEFAULT 0 CHECK (hints >= 0)`,
    ],
  },
  {
    id: "0004_solitaire_daily_results",
    statements: [
      `CREATE TABLE IF NOT EXISTS solitaire_daily_results (
        user_id TEXT NOT NULL,
        day DATE NOT NULL,
        draw_mode SMALLINT NOT NULL CHECK (draw_mode IN (1, 3)),
        player_name TEXT NOT NULL,
        won BOOLEAN NOT NULL,
        moves INTEGER NOT NULL CHECK (moves >= 0),
        duration_seconds INTEGER NOT NULL CHECK (duration_seconds >= 0),
        score INTEGER NOT NULL CHECK (score >= 0),
        hints INTEGER NOT NULL DEFAULT 0 CHECK (hints >= 0),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (user_id, day, draw_mode)
      )`,
      `CREATE INDEX IF NOT EXISTS solitaire_daily_leaderboard_idx
        ON solitaire_daily_results (day, draw_mode, duration_seconds, moves) WHERE won`,
    ],
  },
  {
    id: "0005_solitaire_players",
    statements: [
      `CREATE TABLE IF NOT EXISTS solitaire_players (
        player_id TEXT PRIMARY KEY,
        display_name TEXT NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 40),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`,
    ],
  },
  {
    id: "0006_solitaire_games_browser_import",
    statements: [
      `ALTER TABLE solitaire_games
        ADD COLUMN IF NOT EXISTS source_browser_id TEXT,
        ADD COLUMN IF NOT EXISTS source_result_id TEXT`,
      `CREATE UNIQUE INDEX IF NOT EXISTS solitaire_games_browser_import_idx
        ON solitaire_games (user_id, source_browser_id, source_result_id)
        WHERE source_result_id IS NOT NULL`,
    ],
  },
];
