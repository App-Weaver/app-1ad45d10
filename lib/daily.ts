import "server-only";
import type { SessionUser } from "./auth/session";
import { getDb } from "./db";
import type { DailyInfo, DailyResult, LeaderRow } from "./dailyShared";
import type { Player } from "./player";
import type { DrawMode } from "./solitaire";

const LEADERBOARD_SIZE = 10;

/** Fallback for signed-in players without a chosen name: account name or a masked email. */
function accountName(user: SessionUser): string {
  const name = user.name.trim();
  if (name) return name.slice(0, 24);
  const local = user.email.split("@")[0] ?? "";
  return local ? `${local.slice(0, 2)}…` : "Player";
}

export async function getDisplayName(player: Player): Promise<string | null> {
  const sql = await getDb();
  const rows = await sql`SELECT display_name FROM solitaire_players WHERE player_id = ${player.id}`;
  if (rows[0]) return String(rows[0].display_name);
  return player.user ? accountName(player.user) : null;
}

export async function saveDisplayName(playerId: string, name: string): Promise<void> {
  const sql = await getDb();
  await sql`INSERT INTO solitaire_players (player_id, display_name)
            VALUES (${playerId}, ${name})
            ON CONFLICT (player_id) DO UPDATE SET display_name = EXCLUDED.display_name, updated_at = now()`;
}

export async function getDailyInfo(player: Player | null, day: string): Promise<DailyInfo> {
  const sql = await getDb();
  const me = player?.id ?? "";
  const [mine, board, displayName] = await Promise.all([
    sql`SELECT to_char(day, 'YYYY-MM-DD') AS day, draw_mode, won, moves, duration_seconds, score, hints
          FROM solitaire_daily_results
         WHERE user_id = ${me} AND day > (${day}::date - 400)
         ORDER BY day`,
    sql`SELECT r.draw_mode, COALESCE(p.display_name, r.player_name) AS player_name,
               r.duration_seconds, r.moves, r.hints, r.user_id = ${me} AS you,
               ROW_NUMBER() OVER (
                 PARTITION BY r.draw_mode ORDER BY r.duration_seconds, r.moves, r.hints, r.created_at
               ) AS rank
          FROM solitaire_daily_results r
          LEFT JOIN solitaire_players p ON p.player_id = r.user_id
         WHERE r.day = ${day}::date AND r.won`,
    player ? getDisplayName(player) : Promise.resolve(null),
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
  return { results, leaderboard, displayName };
}

/** Keeps the first finished result per player, day and mode. */
export async function insertDailyResult(playerId: string, name: string, r: DailyResult): Promise<void> {
  const sql = await getDb();
  await sql`INSERT INTO solitaire_daily_results
              (user_id, day, draw_mode, player_name, won, moves, duration_seconds, score, hints)
            VALUES (${playerId}, ${r.day}::date, ${r.drawMode}, ${name}, ${r.won}, ${r.moves},
                    ${r.durationSeconds}, ${r.score}, ${r.hints})
            ON CONFLICT (user_id, day, draw_mode) DO NOTHING`;
}
