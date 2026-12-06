"use server";

import { MAX_TIER, MIN_TIER } from "@/lib/difficulty";
import { getCurrentUser } from "@/lib/auth/session";
import { getDailyInfo, getDisplayName, insertDailyResult, saveDisplayName } from "@/lib/daily";
import { isValidDailyDay, type DailyInfo, type DailyResult } from "@/lib/dailyShared";
import { DISPLAY_NAME_MAX, DISPLAY_NAME_MIN, cleanDisplayName, getPlayer } from "@/lib/player";
import { getUserStats, importGuestResults, insertGameResult, type ImportedResult, type UserStats } from "@/lib/stats";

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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_IMPORT = 1000;

function parseImportedResult(input: unknown, now: number): ImportedResult | null {
  const { id, drawMode, won, moves, durationSeconds, score, tier, hints, createdAt } = (input ?? {}) as Record<string, unknown>;
  if (
    typeof id !== "string" ||
    id.length === 0 ||
    id.length > 64 ||
    (drawMode !== 1 && drawMode !== 3) ||
    typeof won !== "boolean" ||
    !isInt(moves, 100_000) ||
    !isInt(durationSeconds, 7 * 24 * 3600) ||
    !isInt(score, 1_000_000) ||
    typeof createdAt !== "string"
  ) {
    return null;
  }
  const time = Date.parse(createdAt);
  if (!Number.isFinite(time) || time > now + 5 * 60_000) return null;
  return {
    id,
    drawMode,
    won,
    moves,
    durationSeconds,
    score,
    tier: isInt(tier, MAX_TIER) && tier >= MIN_TIER ? tier : null,
    hints: isInt(hints, 10_000) ? hints : 0,
    createdAt: new Date(time).toISOString(),
  };
}

/** Copies a guest's browser-saved results into the signed-in account. */
export async function importBrowserGamesAction(input: {
  browserId: unknown;
  results: unknown;
}): Promise<{ ok: true; imported: number; stats: UserStats } | { ok: false; error: string }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Sign in to copy your games into an account." };
  const { browserId, results } = input ?? {};
  if (typeof browserId !== "string" || !UUID.test(browserId)) return { ok: false, error: "Invalid browser id." };
  if (!Array.isArray(results) || results.length > MAX_IMPORT) return { ok: false, error: "Invalid game results." };
  const now = Date.now();
  const parsed = results.map((r) => parseImportedResult(r, now));
  if (parsed.some((r) => r === null)) return { ok: false, error: "Some saved games are invalid and weren't copied." };
  try {
    const imported = await importGuestResults(user.id, browserId.toLowerCase(), parsed as ImportedResult[]);
    return { ok: true, imported, stats: await getUserStats(user.id) };
  } catch (error) {
    console.error("Failed to import browser games", error);
    return { ok: false, error: "Could not copy your games. Please try again." };
  }
}
