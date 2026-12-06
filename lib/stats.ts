import "server-only";
import { getDb } from "./db";
import { DEFAULT_TIER, nextTier } from "./difficulty";
import type { DrawMode } from "./solitaire";

export interface ModeStats {
  drawMode: DrawMode;
  played: number;
  wins: number;
  bestTime: number | null;
  bestScore: number | null;
  /** Difficulty tier for the next game in this mode. */
  nextTier: number;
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
});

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
    sql`SELECT DISTINCT ON (draw_mode) draw_mode, won, tier
          FROM solitaire_games
         WHERE user_id = ${userId}
         ORDER BY draw_mode, created_at DESC, id DESC`,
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
      nextTier: DEFAULT_TIER,
    };
  }
  for (const r of lastRows) {
    const key = String(r.draw_mode) as "1" | "3";
    modes[key].nextTier = nextTier(r.tier === null ? null : Number(r.tier), Boolean(r.won));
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

export async function insertGameResult(userId: string, g: GameResultInput): Promise<void> {
  const sql = await getDb();
  await sql`INSERT INTO solitaire_games (user_id, draw_mode, won, moves, duration_seconds, score, tier, hints)
            VALUES (${userId}, ${g.drawMode}, ${g.won}, ${g.moves}, ${g.durationSeconds}, ${g.score}, ${g.tier}, ${g.hints})`;
}
