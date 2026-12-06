import { MAX_TIER, MIN_TIER, nextTier } from "./difficulty";
import type { DrawMode } from "./solitaire";
import type { GameResultInput, ModeStats, RecentGame, UserStats } from "./stats";

const KEY = "solitaire:v1:guest:results";
const MAX_RESULTS = 1000;

interface StoredResult extends Omit<GameResultInput, "tier" | "hints"> {
  id: string;
  createdAt: string;
  tier?: number;
  hints?: number;
}

const validTier = (t: unknown): t is number =>
  typeof t === "number" && Number.isInteger(t) && t >= MIN_TIER && t <= MAX_TIER;

function isResult(v: unknown): v is StoredResult {
  if (!v || typeof v !== "object") return false;
  const r = v as StoredResult;
  return (
    typeof r.id === "string" &&
    (r.drawMode === 1 || r.drawMode === 3) &&
    typeof r.won === "boolean" &&
    typeof r.moves === "number" &&
    typeof r.durationSeconds === "number" &&
    typeof r.score === "number" &&
    typeof r.createdAt === "string" &&
    (r.tier === undefined || validTier(r.tier))
  );
}

function load(): StoredResult[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter(isResult) : [];
  } catch {
    return [];
  }
}

export function computeStats(results: StoredResult[]): UserStats {
  const modes = {} as UserStats["modes"];
  for (const mode of [1, 3] as DrawMode[]) {
    const games = results.filter((r) => r.drawMode === mode);
    const wins = games.filter((r) => r.won);
    const last = games[games.length - 1];
    const s: ModeStats = {
      drawMode: mode,
      played: games.length,
      wins: wins.length,
      bestTime: wins.length ? Math.min(...wins.map((r) => r.durationSeconds)) : null,
      bestScore: wins.length ? Math.max(...wins.map((r) => r.score)) : null,
      nextTier: nextTier(last ? (last.tier ?? null) : null, last?.won ?? false),
    };
    modes[String(mode) as "1" | "3"] = s;
  }
  const recent: RecentGame[] = [...results]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 8)
    .map((r) => ({ ...r, tier: r.tier ?? null, hints: r.hints ?? 0 }));
  return { modes, recent };
}

export function getLocalStats(): UserStats {
  return computeStats(load());
}

export function recordLocalGame(result: GameResultInput): UserStats {
  const results = load();
  results.push({ ...result, id: crypto.randomUUID(), createdAt: new Date().toISOString() });
  const trimmed = results.slice(-MAX_RESULTS);
  try {
    window.localStorage.setItem(KEY, JSON.stringify(trimmed));
  } catch {
    /* storage unavailable */
  }
  return computeStats(trimmed);
}
