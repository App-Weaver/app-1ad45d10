import { newGameForTier } from "./difficulty";
import { hashString, seededRng } from "./random";
import { isWon, type DrawMode, type GameState } from "./solitaire";
import { planActions, solve, type EngineAction } from "./solver";

export type WorkerRequest =
  | { type: "deal"; drawMode: DrawMode; tier: number }
  | { type: "daily"; drawMode: DrawMode; day: string }
  | { type: "hint"; state: GameState; history: GameState[] }
  | { type: "solution"; state: GameState };

export interface HintResult {
  /** Whether a win was found from the current position without undoing. */
  winnable: boolean;
  /** Next move of the winning line when winnable. */
  action: EngineAction | null;
  /** Undo steps back to the most recent position with a known win, when not winnable. */
  undoSteps: number | null;
  /** The whole winning line from the current position, so later hints can follow it. */
  line: EngineAction[] | null;
}

export interface SolutionResult {
  frames: GameState[];
  actions: EngineAction[];
}

export type WorkerResponse<R extends WorkerRequest> = R extends { type: "deal" | "daily" }
  ? GameState
  : R extends { type: "hint" }
    ? HintResult
    : SolutionResult | null;

export const DAILY_TIER = 3;
const HINT_BUDGET = 60_000;
const UNDO_SEARCH_BUDGET = 20_000;

function hint(state: GameState, history: GameState[]): HintResult {
  // Prefer a line that never returns to a position the player has already left, so
  // consecutive hints can't undo each other; fall back to any line.
  let current = solve(state, HINT_BUDGET, history);
  if (!current.solved && history.length > 0) current = solve(state, HINT_BUDGET);
  if (current.solved) {
    const { actions } = planActions(state, current.moves);
    return { winnable: true, action: actions[0] ?? null, undoSteps: null, line: actions };
  }
  // Positions before a winnable one are winnable too, so binary-search for the latest winnable one.
  let lo = 0;
  let hi = history.length - 1;
  let best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (solve(history[mid], UNDO_SEARCH_BUDGET).solved) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return { winnable: false, action: null, undoSteps: best === -1 ? null : history.length - best, line: null };
}

export function runTask(req: WorkerRequest): unknown {
  switch (req.type) {
    case "deal":
      return newGameForTier(req.drawMode, req.tier);
    case "daily":
      return newGameForTier(req.drawMode, DAILY_TIER, seededRng(hashString(`daily:${req.day}:draw${req.drawMode}`)));
    case "hint":
      return hint(req.state, req.history);
    case "solution": {
      const result = solve(req.state, HINT_BUDGET);
      if (!result.solved) return null;
      const plan = planActions(req.state, result.moves);
      const last = plan.frames[plan.frames.length - 1];
      return last && isWon(last) ? plan : null;
    }
  }
}
