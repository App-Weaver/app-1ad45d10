"use server";

import { MAX_TIER, MIN_TIER } from "@/lib/difficulty";
import { getCurrentUser } from "@/lib/auth/session";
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
}): Promise<{ ok: true; stats: UserStats } | { ok: false; error: string }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Not signed in." };

  const { drawMode, won, moves, durationSeconds, score, tier } = input ?? {};
  if (
    (drawMode !== 1 && drawMode !== 3) ||
    typeof won !== "boolean" ||
    !isInt(moves, 100_000) ||
    !isInt(durationSeconds, 7 * 24 * 3600) ||
    !isInt(score, 1_000_000) ||
    !isInt(tier, MAX_TIER) ||
    tier < MIN_TIER
  ) {
    return { ok: false, error: "Invalid game result." };
  }

  try {
    await insertGameResult(user.id, { drawMode, won, moves, durationSeconds, score, tier });
    return { ok: true, stats: await getUserStats(user.id) };
  } catch (error) {
    console.error("Failed to record game", error);
    return { ok: false, error: "Could not save your game." };
  }
}
