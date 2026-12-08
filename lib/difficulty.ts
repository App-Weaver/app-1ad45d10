import {
  canPlaceOnFoundation,
  canPlaceOnTableau,
  draw,
  move,
  newGame,
  type DrawMode,
  cryptoRng,
  type GameState,
  type Rng,
  type Source,
} from "./solitaire";
import { solve } from "./solver";

export const TIERS = ["Beginner", "Easy", "Medium", "Hard", "Expert"] as const;
export const MIN_TIER = 1;
export const MAX_TIER = TIERS.length;
export const DEFAULT_TIER = 3;

const WINNABLE_CANDIDATES = 24;
const MAX_ATTEMPTS = 400;
const SOLVER_BUDGET = 5_000;

export function clampTier(tier: unknown): number {
  const n = typeof tier === "number" && Number.isFinite(tier) ? Math.round(tier) : DEFAULT_TIER;
  return Math.min(MAX_TIER, Math.max(MIN_TIER, n));
}

export function tierName(tier: number): string {
  return TIERS[clampTier(tier) - 1];
}

/** Wins in a row at one level needed before the player is offered the next level. */
export const WINS_TO_LEVEL_UP = 2;

export interface TierProgress {
  /** Level for the next game unless the player accepts a pending promotion. */
  nextTier: number;
  /** Consecutive wins at `nextTier` (0 after a loss). */
  streak: number;
  /** Whether the player should be asked about moving up a level. */
  promotion: boolean;
}

/**
 * Level progress from one mode's finished games, oldest first. A loss eases the
 * next game by a level. Each `WINS_TO_LEVEL_UP` wins in a row at the same level
 * earn an offer to move up; staying (declining) restarts the count, and moving up
 * shows in the next game's level.
 */
export function tierProgress(games: { won: boolean; tier: number | null }[]): TierProgress {
  const last = games[games.length - 1];
  if (!last || last.tier === null) return { nextTier: DEFAULT_TIER, streak: 0, promotion: false };
  const tier = clampTier(last.tier);
  if (!last.won) return { nextTier: clampTier(tier - 1), streak: 0, promotion: false };
  let streak = 0;
  for (let i = games.length - 1; i >= 0 && games[i].won && games[i].tier === last.tier; i--) streak++;
  return { nextTier: tier, streak, promotion: tier < MAX_TIER && streak % WINS_TO_LEVEL_UP === 0 };
}

/** Progress after one more finished game, given the progress before it. */
export function advanceProgress(before: TierProgress, game: { won: boolean; tier: number }): TierProgress {
  const tier = clampTier(game.tier);
  if (!game.won) return { nextTier: clampTier(tier - 1), streak: 0, promotion: false };
  const streak = (before.nextTier === tier ? before.streak : 0) + 1;
  return { nextTier: tier, streak, promotion: tier < MAX_TIER && streak % WINS_TO_LEVEL_UP === 0 };
}

function firstFaceUp(pile: GameState["tableau"][number]): number {
  const i = pile.findIndex((c) => c.faceUp);
  return i === -1 ? pile.length : i;
}

/** One greedy, non-backtracking step; returns null when only a stock draw is left. */
function greedyStep(s: GameState): GameState | null {
  const waste = s.waste[s.waste.length - 1];
  for (let i = 0; i < 7; i++) {
    const pile = s.tableau[i];
    const top = pile[pile.length - 1];
    if (!top) continue;
    for (let f = 0; f < 4; f++) {
      if (canPlaceOnFoundation(top, s.foundations[f])) {
        return move(s, { type: "tableau", index: i, cardIndex: pile.length - 1 }, { type: "foundation", index: f });
      }
    }
  }
  if (waste) {
    for (let f = 0; f < 4; f++) {
      if (canPlaceOnFoundation(waste, s.foundations[f])) return move(s, { type: "waste" }, { type: "foundation", index: f });
    }
  }
  for (let i = 0; i < 7; i++) {
    const pile = s.tableau[i];
    const start = firstFaceUp(pile);
    if (start === 0 || start >= pile.length) continue;
    const src: Source = { type: "tableau", index: i, cardIndex: start };
    for (let t = 0; t < 7; t++) {
      if (t !== i && canPlaceOnTableau(pile[start], s.tableau[t])) return move(s, src, { type: "tableau", index: t });
    }
  }
  if (waste) {
    for (let t = 0; t < 7; t++) {
      if (canPlaceOnTableau(waste, s.tableau[t])) return move(s, { type: "waste" }, { type: "tableau", index: t });
    }
  }
  return null;
}

/**
 * Plays a deal with a simple greedy strategy and returns a difficulty score
 * (higher is harder): cards it could not reach the foundations with, plus
 * cards it left face down.
 */
export function rateDeal(deal: GameState): number {
  let s = deal;
  let progressSinceRecycle = true;
  for (let steps = 0; steps < 2000; steps++) {
    const next = greedyStep(s);
    if (next) {
      s = next;
      progressSinceRecycle = true;
      continue;
    }
    if (s.stock.length === 0) {
      if (!progressSinceRecycle || s.waste.length === 0) break;
      progressSinceRecycle = false;
    }
    const drawn = draw(s);
    if (!drawn) break;
    s = drawn;
  }
  const onFoundations = s.foundations.reduce((n, f) => n + f.length, 0);
  const faceDown = s.tableau.reduce((n, p) => n + p.filter((c) => !c.faceUp).length, 0);
  return 52 - onFoundations + 0.5 * faceDown;
}

/**
 * Deals a game for the given tier. Only deals the solver has proven winnable
 * are considered; each is rated by how poorly a greedy player does on it and
 * how much searching the solver needed, and the pick comes from the band that
 * matches the tier: tier 1 takes the easiest deals, the top tier the hardest.
 */
export function newGameForTier(drawMode: DrawMode, tier: number, rng: Rng = cryptoRng): GameState {
  const t = clampTier(tier);
  const rated: { game: GameState; score: number }[] = [];
  for (let attempts = 0; rated.length < WINNABLE_CANDIDATES && (attempts < MAX_ATTEMPTS || rated.length === 0); attempts++) {
    const game = newGame(drawMode, rng);
    const result = solve(game, SOLVER_BUDGET);
    if (!result.solved) continue;
    // Integer-only search cost keeps seeded (daily) deals identical across browsers.
    const searchCost = 32 - Math.clz32(result.nodes);
    rated.push({ game, score: rateDeal(game) + 2 * searchCost + rng() * 0.01 });
  }
  rated.sort((a, b) => a.score - b.score);
  const center = ((t - MIN_TIER) / (MAX_TIER - MIN_TIER)) * (rated.length - 1);
  const halfBand = rated.length * 0.06;
  const lo = Math.max(0, Math.round(center - halfBand));
  const hi = Math.min(rated.length - 1, Math.round(center + halfBand));
  const pick = rated[lo + Math.floor(rng() * (hi - lo + 1))];
  return { ...pick.game, tier: t };
}
