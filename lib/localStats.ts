import { MAX_TIER, MIN_TIER, tierProgress } from "./difficulty";
import type { DrawMode } from "./solitaire";
import type { GameResultInput, ModeStats, RecentGame, UserStats } from "./stats";

const KEY = "solitaire:v1:guest:results";
const MAX_RESULTS = 1000;

export interface StoredResult extends Omit<GameResultInput, "tier" | "hints"> {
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
    const s: ModeStats = {
      drawMode: mode,
      played: games.length,
      wins: wins.length,
      bestTime: wins.length ? Math.min(...wins.map((r) => r.durationSeconds)) : null,
      bestScore: wins.length ? Math.max(...wins.map((r) => r.score)) : null,
      ...tierProgress(games.map((r) => ({ won: r.won, tier: r.tier ?? null }))),
    };
    modes[String(mode) as "1" | "3"] = s;
  }
  const recent: RecentGame[] = [...results]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 8)
    .map((r) => ({ ...r, tier: r.tier ?? null, hints: r.hints ?? 0 }));
  return { modes, recent };
}

export function getLocalResults(): StoredResult[] {
  return load();
}

const BROWSER_ID_KEY = "solitaire:v1:browser-id";

/** Random id for this browser, used to tag results copied into an account so they're never copied twice. */
export function getBrowserId(): string {
  try {
    const existing = window.localStorage.getItem(BROWSER_ID_KEY);
    if (existing) return existing;
    const id = crypto.randomUUID();
    window.localStorage.setItem(BROWSER_ID_KEY, id);
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

const importKey = (userId: string) => `solitaire:v1:import:${userId}`;

/** Browser results this account hasn't copied in or dismissed yet. */
export function getUnimportedResults(userId: string): StoredResult[] {
  let since = "";
  try {
    since = window.localStorage.getItem(importKey(userId)) ?? "";
  } catch {
    /* storage unavailable */
  }
  return load().filter((r) => r.createdAt > since);
}

/** Stops offering results up to now to this account (after copying them or declining). */
export function markResultsHandled(userId: string, results: StoredResult[]): void {
  const latest = results.reduce((max, r) => (r.createdAt > max ? r.createdAt : max), "");
  try {
    if (latest) window.localStorage.setItem(importKey(userId), latest);
  } catch {
    /* storage unavailable */
  }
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

export interface PromotionAnswer {
  /** Games played in the mode when the player answered, so the answer only applies to that offer. */
  played: number;
  tier: number;
}

const promotionKey = (owner: string) => `solitaire:v1:${owner}:promotion`;

/** The player's answers to "move up a level?", per draw mode. */
export function getPromotionAnswers(owner: string): Partial<Record<"1" | "3", PromotionAnswer>> {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(promotionKey(owner)) ?? "{}") as Record<string, PromotionAnswer>;
    const out: Partial<Record<"1" | "3", PromotionAnswer>> = {};
    for (const k of ["1", "3"] as const) {
      const a = parsed[k];
      if (a && Number.isInteger(a.played) && validTier(a.tier)) out[k] = a;
    }
    return out;
  } catch {
    return {};
  }
}

export function savePromotionAnswer(owner: string, mode: DrawMode, answer: PromotionAnswer): void {
  try {
    const all = { ...getPromotionAnswers(owner), [String(mode)]: answer };
    window.localStorage.setItem(promotionKey(owner), JSON.stringify(all));
  } catch {
    /* storage unavailable */
  }
}
