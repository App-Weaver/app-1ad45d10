"use server";

import { MAX_TIER, MIN_TIER } from "@/lib/difficulty";
import { getCurrentUser } from "@/lib/auth/session";
import { getDailyInfo, getDisplayName, insertDailyResult, saveDisplayName } from "@/lib/daily";
import { isValidDailyDay, type DailyInfo, type DailyResult } from "@/lib/dailyShared";
import { DISPLAY_NAME_MAX, DISPLAY_NAME_MIN, cleanDisplayName, getPlayer } from "@/lib/player";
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

function parseDailyResult(input: unknown): DailyResult | null {
  const { day, drawMode, won, moves, durationSeconds, score, hints } = (input ?? {}) as Record<string, unknown>;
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
    return null;
  }
  return { day, drawMode, won, moves, durationSeconds, score, hints };
}

type DailyResponse = { ok: true; daily: DailyInfo } | { ok: false; error: string };

/** Today's leaderboard is public; results and display name are included for the current player. */
export async function loadDailyAction(today: unknown): Promise<DailyInfo | null> {
  if (typeof today !== "string" || !isValidDailyDay(today)) return null;
  try {
    return await getDailyInfo(await getPlayer(false), today);
  } catch (error) {
    console.error("Failed to load daily challenge", error);
    return null;
  }
}

export async function recordDailyAction(input: unknown): Promise<DailyResponse> {
  const result = parseDailyResult(input);
  if (!result) return { ok: false, error: "Invalid daily result." };
  try {
    const player = await getPlayer(true);
    if (!player) return { ok: false, error: "Could not identify you." };
    const name = await getDisplayName(player);
    if (!name) return { ok: false, error: "Enter a display name to post your result to the leaderboard." };
    await insertDailyResult(player.id, name, result);
    return { ok: true, daily: await getDailyInfo(player, result.day) };
  } catch (error) {
    console.error("Failed to record daily result", error);
    return { ok: false, error: "Could not save your daily result." };
  }
}

/** Sets the leaderboard name and posts any of the player's daily results that were only saved in the browser. */
export async function setDisplayNameAction(input: { name: unknown; today: unknown; results: unknown }): Promise<DailyResponse> {
  const name = cleanDisplayName(input?.name);
  if (!name) return { ok: false, error: `Display names must be ${DISPLAY_NAME_MIN}–${DISPLAY_NAME_MAX} characters.` };
  const today = input?.today;
  if (typeof today !== "string" || !isValidDailyDay(today)) return { ok: false, error: "Invalid day." };
  const pendingInput = Array.isArray(input?.results) ? input.results.slice(0, 4) : [];
  const pending = pendingInput.map(parseDailyResult).filter((r): r is DailyResult => r !== null);
  try {
    const player = await getPlayer(true);
    if (!player) return { ok: false, error: "Could not identify you." };
    await saveDisplayName(player.id, name);
    for (const r of pending) await insertDailyResult(player.id, name, r);
    return { ok: true, daily: await getDailyInfo(player, today) };
  } catch (error) {
    console.error("Failed to save display name", error);
    return { ok: false, error: "Could not save your display name." };
  }
}
