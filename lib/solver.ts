import {
  canPlaceOnFoundation,
  draw,
  move,
  type Card,
  type DrawMode,
  type GameState,
  type Source,
  type Suit,
  type Target,
} from "./solitaire";

/**
 * Depth-first Klondike solver used to prove a deal can be won before it is
 * dealt. It only plays legal moves, so any solution it finds is a real win;
 * when it runs out of budget the deal is treated as unproven and discarded.
 *
 * The stock and waste are modelled together as one "talon" in draw order.
 * Because the stock can be recycled without limit, any card that a sequence
 * of draws would expose can be played directly: every card in Draw 1, and in
 * Draw 3 every card that lands on top of a group of three.
 */

const SUIT_INDEX: Record<Suit, number> = { S: 0, H: 1, D: 2, C: 3 };
const SUIT_OF: Suit[] = ["S", "H", "D", "C"];
const suitOf = (c: number) => (c / 13) | 0;
const rankOf = (c: number) => (c % 13) + 1;
const red = (c: number) => {
  const s = suitOf(c);
  return s === 1 || s === 2;
};

interface Column {
  down: number[];
  up: number[];
}

interface State {
  found: number[];
  tab: Column[];
  talon: number[];
  ptr: number;
}

export type SolverMove =
  | { type: "tableau-foundation"; from: number }
  | { type: "tableau-tableau"; from: number; cardIndex: number; to: number }
  | { type: "talon-foundation"; position: number }
  | { type: "talon-tableau"; position: number; to: number }
  | { type: "foundation-tableau"; suit: Suit; to: number };

export interface SolveResult {
  solved: boolean;
  nodes: number;
  moves: SolverMove[];
}

const cardNum = (suit: Suit, rank: number) => SUIT_INDEX[suit] * 13 + rank - 1;

function fromGame(g: GameState): State {
  const found = [0, 0, 0, 0];
  for (const f of g.foundations) {
    const top = f[f.length - 1];
    if (top) found[SUIT_INDEX[top.suit]] = top.rank;
  }
  return {
    found,
    tab: g.tableau.map((pile) => ({
      down: pile.filter((c) => !c.faceUp).map((c) => cardNum(c.suit, c.rank)),
      up: pile.filter((c) => c.faceUp).map((c) => cardNum(c.suit, c.rank)),
    })),
    talon: [...g.waste, ...[...g.stock].reverse()].map((c) => cardNum(c.suit, c.rank)),
    ptr: g.waste.length,
  };
}

const fits = (card: number, onto: number | undefined) =>
  onto === undefined
    ? rankOf(card) === 13
    : red(card) !== red(onto) && rankOf(card) === rankOf(onto) - 1;

const toFoundation = (s: State, card: number) => s.found[suitOf(card)] === rankOf(card) - 1;

function isSafeToFoundation(s: State, card: number): boolean {
  const r = rankOf(card);
  if (r <= 2) return true;
  const isRed = red(card);
  const opp = isRed ? [0, 3] : [1, 2];
  return s.found[opp[0]] >= r - 1 && s.found[opp[1]] >= r - 1;
}

function reachable(s: State, drawMode: DrawMode): number[] {
  const len = s.talon.length;
  if (len === 0) return [];
  if (drawMode === 1) return Array.from({ length: len }, (_, i) => i + 1);
  const set = new Set<number>();
  if (s.ptr > 0) set.add(s.ptr);
  for (let k = s.ptr + 3; k < len; k += 3) set.add(k);
  for (let k = 3; k < len; k += 3) set.add(k);
  set.add(len);
  return [...set];
}

function cloneCols(tab: Column[], ...changed: number[]): Column[] {
  const next = [...tab];
  for (const i of changed) next[i] = { down: [...tab[i].down], up: [...tab[i].up] };
  return next;
}

function flip(col: Column) {
  if (col.up.length === 0 && col.down.length > 0) col.up.push(col.down.pop()!);
}

function apply(s: State, m: SolverMove): State {
  switch (m.type) {
    case "tableau-foundation": {
      const tab = cloneCols(s.tab, m.from);
      const card = tab[m.from].up.pop()!;
      flip(tab[m.from]);
      const found = [...s.found];
      found[suitOf(card)] += 1;
      return { ...s, tab, found };
    }
    case "tableau-tableau": {
      const tab = cloneCols(s.tab, m.from, m.to);
      const upIndex = m.cardIndex - tab[m.from].down.length;
      tab[m.to].up.push(...tab[m.from].up.splice(upIndex));
      flip(tab[m.from]);
      return { ...s, tab };
    }
    case "talon-foundation":
    case "talon-tableau": {
      const talon = [...s.talon];
      const [card] = talon.splice(m.position - 1, 1);
      if (m.type === "talon-foundation") {
        const found = [...s.found];
        found[suitOf(card)] += 1;
        return { ...s, talon, ptr: m.position - 1, found };
      }
      const tab = cloneCols(s.tab, m.to);
      tab[m.to].up.push(card);
      return { ...s, talon, ptr: m.position - 1, tab };
    }
    case "foundation-tableau": {
      const si = SUIT_INDEX[m.suit];
      const found = [...s.found];
      const card = si * 13 + found[si] - 1;
      found[si] -= 1;
      const tab = cloneCols(s.tab, m.to);
      tab[m.to].up.push(card);
      return { ...s, tab, found };
    }
  }
}

function key(s: State, drawMode: DrawMode): string {
  const cols = s.tab
    .map((c) => String.fromCharCode(...c.down.map((x) => x + 48)) + "/" + String.fromCharCode(...c.up.map((x) => x + 48)))
    .sort()
    .join("|");
  const talon = String.fromCharCode(...s.talon.map((x) => x + 48));
  return `${s.found.join("")}#${cols}#${talon}#${drawMode === 3 ? s.ptr : ""}`;
}

function generate(s: State, drawMode: DrawMode): SolverMove[] {
  const reveal: { m: SolverMove; down: number }[] = [];
  const toFound: SolverMove[] = [];
  const fromTalon: SolverMove[] = [];
  const other: SolverMove[] = [];
  const back: SolverMove[] = [];
  const emptyCol = s.tab.findIndex((c) => c.up.length === 0 && c.down.length === 0);

  for (let i = 0; i < 7; i++) {
    const col = s.tab[i];
    const top = col.up[col.up.length - 1];
    if (top === undefined) continue;
    if (toFoundation(s, top)) toFound.push({ type: "tableau-foundation", from: i });

    for (let u = 0; u < col.up.length; u++) {
      const card = col.up[u];
      const whole = u === 0;
      const cardIndex = col.down.length + u;
      // A partial run is only worth moving when it frees the card beneath for a foundation.
      if (!whole && !toFoundation(s, col.up[u - 1])) continue;
      const targets: number[] = [];
      if (rankOf(card) === 13) {
        if (emptyCol !== -1 && !(whole && col.down.length === 0)) targets.push(emptyCol);
      } else {
        for (let t = 0; t < 7; t++) {
          if (t !== i && s.tab[t].up.length > 0 && fits(card, s.tab[t].up[s.tab[t].up.length - 1])) targets.push(t);
        }
      }
      for (const to of targets) {
        const m: SolverMove = { type: "tableau-tableau", from: i, cardIndex, to };
        if (whole && col.down.length > 0) reveal.push({ m, down: col.down.length });
        else other.push(m);
      }
    }
  }

  for (const position of reachable(s, drawMode)) {
    const card = s.talon[position - 1];
    if (toFoundation(s, card)) fromTalon.push({ type: "talon-foundation", position });
    if (rankOf(card) === 13) {
      if (emptyCol !== -1) fromTalon.push({ type: "talon-tableau", position, to: emptyCol });
    } else {
      for (let t = 0; t < 7; t++) {
        const col = s.tab[t];
        if (col.up.length > 0 && fits(card, col.up[col.up.length - 1])) fromTalon.push({ type: "talon-tableau", position, to: t });
      }
    }
  }

  for (let si = 0; si < 4; si++) {
    const r = s.found[si];
    if (r < 3) continue;
    const card = si * 13 + r - 1;
    // A safe card would just be played straight back, so taking it down can't help.
    if (isSafeToFoundation({ ...s, found: s.found.map((f, i) => (i === si ? f - 1 : f)) }, card)) continue;
    for (let t = 0; t < 7; t++) {
      const col = s.tab[t];
      if (col.up.length > 0 && fits(card, col.up[col.up.length - 1])) back.push({ type: "foundation-tableau", suit: SUIT_OF[si], to: t });
    }
  }

  reveal.sort((a, b) => b.down - a.down);
  return [...toFound, ...reveal.map((r) => r.m), ...fromTalon, ...other, ...back];
}

/** Plays every safe foundation move, as the search does before branching. */
function settle(s: State): { state: State; moves: SolverMove[] } {
  const moves: SolverMove[] = [];
  for (let changed = true; changed; ) {
    changed = false;
    for (let i = 0; i < 7; i++) {
      const top = s.tab[i].up[s.tab[i].up.length - 1];
      if (top !== undefined && toFoundation(s, top) && isSafeToFoundation(s, top)) {
        const m: SolverMove = { type: "tableau-foundation", from: i };
        moves.push(m);
        s = apply(s, m);
        changed = true;
      }
    }
  }
  return { state: s, moves };
}

/**
 * Searches for a win from `game`. Positions in `avoid` (e.g. the player's
 * earlier positions) are treated as already explored, so the line found never
 * leads back to where the player has been.
 */
export function solve(game: GameState, maxNodes = 40_000, avoid: GameState[] = []): SolveResult {
  const drawMode = game.drawMode;
  const seen = new Set<string>();
  const path: SolverMove[] = [];
  let nodes = 0;

  const start = fromGame(game);
  const startKeys = new Set([key(start, drawMode), key(settle(start).state, drawMode)]);
  for (const g of avoid) {
    if (g.drawMode !== drawMode) continue;
    const s = fromGame(g);
    for (const k of [key(s, drawMode), key(settle(s).state, drawMode)]) if (!startKeys.has(k)) seen.add(k);
  }

  const dfs = (from: State): boolean => {
    if (++nodes > maxNodes) return false;
    const mark = path.length;
    const settled = settle(from);
    const s = settled.state;
    path.push(...settled.moves);
    if (s.found.every((r) => r === 13)) return true;
    const k = key(s, drawMode);
    if (seen.has(k)) {
      path.length = mark;
      return false;
    }
    seen.add(k);
    const base = path.length;
    for (const m of generate(s, drawMode)) {
      path.push(m);
      if (dfs(apply(s, m))) return true;
      path.length = base;
      if (nodes > maxNodes) break;
    }
    path.length = mark;
    return false;
  };

  const solved = dfs(start);
  return { solved, nodes, moves: solved ? path : [] };
}

export type EngineAction = { kind: "draw" } | { kind: "move"; src: Source; target: Target };

function foundationSlot(g: GameState, card: Card): number {
  return g.foundations.findIndex((f) => canPlaceOnFoundation(card, f));
}

/**
 * Converts a solver line into the clicks a player would make in the real
 * game (including stock draws) and the position after each one. Every step is
 * played through the game rules, so the last frame is a win when the line is valid.
 */
export function applyAction(g: GameState, a: EngineAction): GameState | null {
  return a.kind === "draw" ? draw(g) : move(g, a.src, a.target);
}

export function planActions(start: GameState, moves: SolverMove[]): { actions: EngineAction[]; frames: GameState[] } {
  const actions: EngineAction[] = [];
  const frames: GameState[] = [];
  let g = start;
  const step = (a: EngineAction): boolean => {
    const next = applyAction(g, a);
    if (!next) return false;
    actions.push(a);
    frames.push(next);
    g = next;
    return true;
  };
  for (const m of moves) {
    if (m.type === "talon-foundation" || m.type === "talon-tableau") {
      for (let guard = 0; g.waste.length !== m.position && guard < 200; guard++) {
        if (!step({ kind: "draw" })) break;
      }
      if (g.waste.length !== m.position) break;
      const card = g.waste[g.waste.length - 1];
      const target: Target =
        m.type === "talon-foundation" ? { type: "foundation", index: foundationSlot(g, card) } : { type: "tableau", index: m.to };
      if (!step({ kind: "move", src: { type: "waste" }, target })) break;
    } else if (m.type === "tableau-foundation") {
      const pile = g.tableau[m.from];
      const src: Source = { type: "tableau", index: m.from, cardIndex: pile.length - 1 };
      if (!step({ kind: "move", src, target: { type: "foundation", index: foundationSlot(g, pile[pile.length - 1]) } })) break;
    } else if (m.type === "tableau-tableau") {
      if (!step({ kind: "move", src: { type: "tableau", index: m.from, cardIndex: m.cardIndex }, target: { type: "tableau", index: m.to } })) break;
    } else {
      const index = g.foundations.findIndex((f) => f.length > 0 && f[f.length - 1].suit === m.suit);
      if (!step({ kind: "move", src: { type: "foundation", index }, target: { type: "tableau", index: m.to } })) break;
    }
  }
  return { actions, frames };
}
