import type { DrawMode } from "./solitaire";

export interface DailyResult {
  day: string;
  drawMode: DrawMode;
  won: boolean;
  moves: number;
  durationSeconds: number;
  score: number;
  hints: number;
}

export interface LeaderRow {
  rank: number;
  name: string;
  durationSeconds: number;
  moves: number;
  hints: number;
  you: boolean;
}

export interface DailyInfo {
  results: DailyResult[];
  /** Null when the leaderboard couldn't be loaded. */
  leaderboard: Record<"1" | "3", LeaderRow[]> | null;
  /** Name shown on the leaderboard; null until the player picks one. */
  displayName: string | null;
}

const pad = (n: number) => String(n).padStart(2, "0");

function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * The player's calendar date in their own timezone. Daily challenges roll over
 * at local midnight; everyone on the same date gets the same deal.
 */
export function localDay(date = new Date()): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function addDays(day: string, delta: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return utcDay(d);
}

/**
 * Accepts any date that is currently "today" somewhere (UTC-12 to UTC+14), plus
 * the day before it, so games that cross local midnight still count.
 */
export function isValidDailyDay(day: string, now = new Date()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const today = utcDay(now);
  return day >= addDays(today, -2) && day <= addDays(today, 1);
}

/** Consecutive days with a finished daily game, ending today (or yesterday if today isn't played yet). */
export function dailyStreak(results: DailyResult[], today: string): number {
  const days = new Set(results.map((r) => r.day));
  let day = days.has(today) ? today : addDays(today, -1);
  let streak = 0;
  while (days.has(day)) {
    streak += 1;
    day = addDays(day, -1);
  }
  return streak;
}

export function formatDay(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}
