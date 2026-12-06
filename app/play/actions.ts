"use server";

import { MAX_TIER, MIN_TIER } from "@/lib/difficulty";
import { getCurrentUser } from "@/lib/auth/session";
import { getDailyInfo, insertDailyResult } from "@/lib/daily";
import { isValidDailyDay, type DailyInfo } from "@/lib/dailyShared";
import { getUserStats, insertGameResult, type UserStats } from "@/lib/stats";

function isInt(n: unknown, max: number): n is number {
  return typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= max;
}

export async function recordGameAction(input: {
  drawMode: unknown;
  won: unknown;
  moves: unknown;
  durationSeconds: unknown;
  score: unknown;
  tier: unknown;
  hints: unknown;
}): Promise<{ ok: true; stats: UserStats } | { ok: false; error: string }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Not signed in." };

  const { drawMode, won, moves, durationSeconds, score, tier, hints } = input ?? {};
  if (
    (drawMode !== 1 && drawMode !== 3) ||
    typeof won !== "boolean" ||
    !isInt(moves, 100_000) ||
    !isInt(durationSeconds, 7 * 24 * 3600) ||
    !isInt(score, 1_000_000) ||
    !isInt(hints, 10_000) ||
    !isInt(tier, MAX_TIER) ||
    tier < MIN_TIER
  ) {
    return { ok: false, error: "Invalid game result." };
  }

  try {
    await insertGameResult(user.id, { drawMode, won, moves, durationSeconds, score, tier, hints });
    return { ok: true, stats: await getUserStats(user.id) };
  } catch (error) {
    console.error("Failed to record game", error);
    return { ok: false, error: "Could not save your game." };
  }
}

export async function loadDailyAction(today: unknown): Promise<DailyInfo | null> {
  const user = await getCurrentUser();
  if (!user || typeof today !== "string" || !isValidDailyDay(today)) return null;
  try {
    return await getDailyInfo(user.id, today);
  } catch (error) {
    console.error("Failed to load daily challenge", error);
    return null;
  }
}

export async function recordDailyAction(input: {
  day: unknown;
  drawMode: unknown;
  won: unknown;
  moves: unknown;
  durationSeconds: unknown;
  score: unknown;
  hints: unknown;
}): Promise<{ ok: true; daily: DailyInfo } | { ok: false; error: string }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Not signed in." };
  const { day, drawMode, won, moves, durationSeconds, score, hints } = input ?? {};
  if (
    typeof day !== "string" ||
    !isValidDailyDay(day) ||
    (drawMode !== 1 && drawMode !== 3) ||
    typeof won !== "boolean" ||
    !isInt(moves, 100_000) ||
    !isInt(durationSeconds, 7 * 24 * 3600) ||
    !isInt(score, 1_000_000) ||
    !isInt(hints, 10_000)
  ) {
    return { ok: false, error: "Invalid daily result." };
  }
  try {
    await insertDailyResult(user, { day, drawMode, won, moves, durationSeconds, score, hints });
    return { ok: true, daily: await getDailyInfo(user.id, day) };
  } catch (error) {
    console.error("Failed to record daily result", error);
    return { ok: false, error: "Could not save your daily result." };
  }
}
