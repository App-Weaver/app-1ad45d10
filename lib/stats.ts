import "server-only";
import { getDb } from "./db";
import { DEFAULT_TIER, tierProgress, type TierProgress } from "./difficulty";
import type { DrawMode } from "./solitaire";

export interface ModeStats extends TierProgress {
  drawMode: DrawMode;
  played: number;
  wins: number;
  bestTime: number | null;
  bestScore: number | null;
}

export interface RecentGame {
  id: string;
  drawMode: DrawMode;
  won: boolean;
  moves: number;
  durationSeconds: number;
  score: number;
  tier: number | null;
  hints: number;
  createdAt: string;
}

export interface UserStats {
  modes: Record<"1" | "3", ModeStats>;
  recent: RecentGame[];
}

export interface GameResultInput {
  drawMode: DrawMode;
  won: boolean;
  moves: number;
  durationSeconds: number;
  score: number;
  tier: number;
  hints: number;
}

const empty = (drawMode: DrawMode): ModeStats => ({
  drawMode,
  played: 0,
  wins: 0,
  bestTime: null,
  bestScore: null,
  nextTier: DEFAULT_TIER,
  streak: 0,
  promotion: false,
});

/** Recent games per mode used to work out the current win streak. */
const PROGRESS_GAMES = 200;

export async function getUserStats(userId: string): Promise<UserStats> {
  const sql = await getDb();
  const [modeRows, recentRows, lastRows] = await Promise.all([
    sql`SELECT draw_mode,
               COUNT(*)::int AS played,
               COUNT(*) FILTER (WHERE won)::int AS wins,
               MIN(duration_seconds) FILTER (WHERE won) AS best_time,
               MAX(score) FILTER (WHERE won) AS best_score
          FROM solitaire_games
         WHERE user_id = ${userId}
         GROUP BY draw_mode`,
    sql`SELECT id, draw_mode, won, moves, duration_seconds, score, tier, hints, created_at
          FROM solitaire_games
         WHERE user_id = ${userId}
         ORDER BY created_at DESC
         LIMIT 8`,
    sql`SELECT draw_mode, won, tier
          FROM (SELECT draw_mode, won, tier, created_at, id,
                       ROW_NUMBER() OVER (PARTITION BY draw_mode ORDER BY created_at DESC, id DESC) AS rn
                  FROM solitaire_games
                 WHERE user_id = ${userId}) latest
         WHERE rn <= ${PROGRESS_GAMES}
         ORDER BY draw_mode, created_at, id`,
  ]);
  const modes: UserStats["modes"] = { "1": empty(1), "3": empty(3) };
  for (const r of modeRows) {
    const key = String(r.draw_mode) as "1" | "3";
    modes[key] = {
      drawMode: Number(r.draw_mode) as DrawMode,
      played: Number(r.played),
      wins: Number(r.wins),
      bestTime: r.best_time === null ? null : Number(r.best_time),
      bestScore: r.best_score === null ? null : Number(r.best_score),
      ...tierProgress([]),
    };
  }
  for (const key of ["1", "3"] as const) {
    const games = lastRows
      .filter((r) => String(r.draw_mode) === key)
      .map((r) => ({ won: Boolean(r.won), tier: r.tier === null ? null : Number(r.tier) }));
    Object.assign(modes[key], tierProgress(games));
  }
  const recent: RecentGame[] = recentRows.map((r) => ({
    id: String(r.id),
    drawMode: Number(r.draw_mode) as DrawMode,
    won: Boolean(r.won),
    moves: Number(r.moves),
    durationSeconds: Number(r.duration_seconds),
    score: Number(r.score),
    tier: r.tier === null ? null : Number(r.tier),
    hints: Number(r.hints ?? 0),
    createdAt: new Date(r.created_at as string).toISOString(),
  }));
  return { modes, recent };
}

export interface ImportedResult extends Omit<GameResultInput, "tier"> {
  id: string;
  createdAt: string;
  tier: number | null;
}

/**
 * Copies browser-saved results into an account in one transaction. Rows are
 * tagged with the browser and result ids, and a unique index skips anything
 * already copied. Original timestamps are kept so each mode's latest game, and
 * with it the difficulty level, carries over.
 */
export async function importGuestResults(
  userId: string,
  browserId: string,
  results: ImportedResult[],
): Promise<number> {
  if (results.length === 0) return 0;
  const sql = await getDb();
  const rows = results.map((r) => ({
    id: r.id,
    draw_mode: r.drawMode,
    won: r.won,
    moves: r.moves,
    duration_seconds: r.durationSeconds,
    score: r.score,
    tier: r.tier,
    hints: r.hints,
    created_at: r.createdAt,
  }));
  const [inserted] = await sql.transaction([
    sql`INSERT INTO solitaire_games
          (user_id, draw_mode, won, moves, duration_seconds, score, tier, hints, created_at, source_browser_id, source_result_id)
        SELECT ${userId}, x.draw_mode, x.won, x.moves, x.duration_seconds, x.score, x.tier, x.hints, x.created_at,
               ${browserId}, x.id
          FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS x(
                 id TEXT, draw_mode SMALLINT, won BOOLEAN, moves INTEGER, duration_seconds INTEGER,
                 score INTEGER, tier SMALLINT, hints INTEGER, created_at TIMESTAMPTZ)
        ON CONFLICT (user_id, source_browser_id, source_result_id) WHERE source_result_id IS NOT NULL DO NOTHING
        RETURNING id`,
  ]);
  return inserted.length;
}

export async function insertGameResult(userId: string, g: GameResultInput): Promise<void> {
  const sql = await getDb();
  await sql`INSERT INTO solitaire_games (user_id, draw_mode, won, moves, duration_seconds, score, tier, hints)
            VALUES (${userId}, ${g.drawMode}, ${g.won}, ${g.moves}, ${g.durationSeconds}, ${g.score}, ${g.tier}, ${g.hints})`;
}
