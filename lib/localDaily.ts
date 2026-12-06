import type { DailyInfo, DailyResult } from "./dailyShared";

const KEY = "solitaire:v1:guest:daily";

function isResult(v: unknown): v is DailyResult {
  if (!v || typeof v !== "object") return false;
  const r = v as DailyResult;
  return (
    typeof r.day === "string" &&
    (r.drawMode === 1 || r.drawMode === 3) &&
    typeof r.won === "boolean" &&
    typeof r.moves === "number" &&
    typeof r.durationSeconds === "number" &&
    typeof r.score === "number" &&
    typeof r.hints === "number"
  );
}

function load(): DailyResult[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter(isResult) : [];
  } catch {
    return [];
  }
}

export function getLocalDaily(): DailyInfo {
  return { results: load(), leaderboard: null };
}

/** Keeps only the first finished result per day and mode. */
export function recordLocalDaily(result: DailyResult): DailyInfo {
  const results = load();
  if (!results.some((r) => r.day === result.day && r.drawMode === result.drawMode)) {
    results.push(result);
    try {
      window.localStorage.setItem(KEY, JSON.stringify(results.slice(-800)));
    } catch {
      /* storage unavailable */
    }
  }
  return { results, leaderboard: null };
}
