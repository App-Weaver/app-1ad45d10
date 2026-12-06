import "server-only";
import type { SessionUser } from "./auth/session";
import { getDb } from "./db";
import type { DailyInfo, DailyResult, LeaderRow } from "./dailyShared";
import type { DrawMode } from "./solitaire";

const LEADERBOARD_SIZE = 10;

/** Public leaderboard name: the account name, or a masked email so addresses are never shown. */
function playerName(user: SessionUser): string {
  const name = user.name.trim();
  if (name) return name.slice(0, 40);
  const local = user.email.split("@")[0] ?? "";
  return local ? `${local.slice(0, 2)}…` : "Player";
}

export async function getDailyInfo(userId: string, day: string): Promise<DailyInfo> {
  const sql = await getDb();
  const [mine, board] = await Promise.all([
    sql`SELECT to_char(day, 'YYYY-MM-DD') AS day, draw_mode, won, moves, duration_seconds, score, hints
          FROM solitaire_daily_results
         WHERE user_id = ${userId} AND day > (${day}::date - 400)
         ORDER BY day`,
    sql`SELECT draw_mode, player_name, duration_seconds, moves, hints, user_id = ${userId} AS you,
               ROW_NUMBER() OVER (PARTITION BY draw_mode ORDER BY duration_seconds, moves, hints, created_at) AS rank
          FROM solitaire_daily_results
         WHERE day = ${day}::date AND won`,
  ]);
  const results: DailyResult[] = mine.map((r) => ({
    day: String(r.day),
    drawMode: Number(r.draw_mode) as DrawMode,
    won: Boolean(r.won),
    moves: Number(r.moves),
    durationSeconds: Number(r.duration_seconds),
    score: Number(r.score),
    hints: Number(r.hints),
  }));
  const leaderboard: Record<"1" | "3", LeaderRow[]> = { "1": [], "3": [] };
  for (const r of board) {
    const row: LeaderRow = {
      rank: Number(r.rank),
      name: String(r.player_name),
      durationSeconds: Number(r.duration_seconds),
      moves: Number(r.moves),
      hints: Number(r.hints),
      you: Boolean(r.you),
    };
    const list = leaderboard[String(r.draw_mode) as "1" | "3"];
    if (row.rank <= LEADERBOARD_SIZE || row.you) list.push(row);
  }
  for (const list of Object.values(leaderboard)) list.sort((a, b) => a.rank - b.rank);
  return { results, leaderboard };
}

export async function insertDailyResult(user: SessionUser, r: DailyResult): Promise<void> {
  const sql = await getDb();
  await sql`INSERT INTO solitaire_daily_results
              (user_id, day, draw_mode, player_name, won, moves, duration_seconds, score, hints)
            VALUES (${user.id}, ${r.day}::date, ${r.drawMode}, ${playerName(user)}, ${r.won}, ${r.moves},
                    ${r.durationSeconds}, ${r.score}, ${r.hints})
            ON CONFLICT (user_id, day, draw_mode) DO NOTHING`;
}
