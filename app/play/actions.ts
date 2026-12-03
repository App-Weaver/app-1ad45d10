"use server";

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
}): Promise<{ ok: true; stats: UserStats } | { ok: false; error: string }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Not signed in." };

  const { drawMode, won, moves, durationSeconds, score } = input ?? {};
  if (
    (drawMode !== 1 && drawMode !== 3) ||
    typeof won !== "boolean" ||
    !isInt(moves, 100_000) ||
    !isInt(durationSeconds, 7 * 24 * 3600) ||
    !isInt(score, 1_000_000)
  ) {
    return { ok: false, error: "Invalid game result." };
  }

  try {
    await insertGameResult(user.id, { drawMode, won, moves, durationSeconds, score });
    return { ok: true, stats: await getUserStats(user.id) };
  } catch (error) {
    console.error("Failed to record game", error);
    return { ok: false, error: "Could not save your game." };
  }
}
