export type Suit = "S" | "H" | "D" | "C";
export type DrawMode = 1 | 3;

export interface Card {
  id: string;
  suit: Suit;
  rank: number;
  faceUp: boolean;
}

export interface GameState {
  stock: Card[];
  waste: Card[];
  foundations: Card[][];
  tableau: Card[][];
  drawMode: DrawMode;
  moves: number;
  score: number;
  tier: number;
}

export type Source =
  | { type: "waste" }
  | { type: "foundation"; index: number }
  | { type: "tableau"; index: number; cardIndex: number };

export type Target = { type: "foundation" | "tableau"; index: number };

export const SUITS: Suit[] = ["S", "H", "D", "C"];
export const SUIT_SYMBOL: Record<Suit, string> = { S: "♠", H: "♥", D: "♦", C: "♣" };
export const RANK_LABEL = ["", "A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];

export function isRed(suit: Suit): boolean {
  return suit === "H" || suit === "D";
}

/** Returns a float in [0, 1). */
export type Rng = () => number;

export const cryptoRng: Rng = () => {
  const r = new Uint32Array(1);
  crypto.getRandomValues(r);
  return r[0] / 4294967296;
};

function shuffle<T>(items: T[], rng: Rng): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function newGame(drawMode: DrawMode, rng: Rng = cryptoRng): GameState {
  const deck: Card[] = shuffle(
    SUITS.flatMap((suit) =>
      Array.from({ length: 13 }, (_, i) => ({ id: `${suit}${i + 1}`, suit, rank: i + 1, faceUp: false })),
    ),
    rng,
  );
  const tableau: Card[][] = [];
  let k = 0;
  for (let col = 0; col < 7; col++) {
    const pile: Card[] = [];
    for (let row = 0; row <= col; row++) {
      pile.push({ ...deck[k++], faceUp: row === col });
    }
    tableau.push(pile);
  }
  return {
    stock: deck.slice(k),
    waste: [],
    foundations: [[], [], [], []],
    tableau,
    drawMode,
    moves: 0,
    score: 0,
    tier: 3,
  };
}

function clone(state: GameState): GameState {
  return {
    ...state,
    stock: [...state.stock],
    waste: [...state.waste],
    foundations: state.foundations.map((f) => [...f]),
    tableau: state.tableau.map((t) => [...t]),
  };
}

const clampScore = (n: number) => Math.max(0, n);

export function draw(state: GameState): GameState | null {
  if (state.stock.length === 0 && state.waste.length === 0) return null;
  const next = clone(state);
  if (next.stock.length === 0) {
    next.stock = next.waste.reverse().map((c) => ({ ...c, faceUp: false }));
    next.waste = [];
    if (next.drawMode === 1) next.score = clampScore(next.score - 100);
  } else {
    const n = Math.min(next.drawMode, next.stock.length);
    for (let i = 0; i < n; i++) {
      const card = next.stock.pop()!;
      next.waste.push({ ...card, faceUp: true });
    }
  }
  next.moves += 1;
  return next;
}

export function canPlaceOnFoundation(card: Card, foundation: Card[]): boolean {
  const top = foundation[foundation.length - 1];
  if (!top) return card.rank === 1;
  return top.suit === card.suit && card.rank === top.rank + 1;
}

export function canPlaceOnTableau(card: Card, pile: Card[]): boolean {
  const top = pile[pile.length - 1];
  if (!top) return card.rank === 13;
  return top.faceUp && isRed(top.suit) !== isRed(card.suit) && card.rank === top.rank - 1;
}

function isValidRun(cards: Card[]): boolean {
  for (let i = 0; i < cards.length; i++) {
    if (!cards[i].faceUp) return false;
    if (i > 0) {
      const prev = cards[i - 1];
      if (isRed(prev.suit) === isRed(cards[i].suit) || prev.rank !== cards[i].rank + 1) return false;
    }
  }
  return cards.length > 0;
}

export function getMovableCards(state: GameState, src: Source): Card[] | null {
  if (src.type === "waste") {
    const top = state.waste[state.waste.length - 1];
    return top ? [top] : null;
  }
  if (src.type === "foundation") {
    const f = state.foundations[src.index];
    const top = f?.[f.length - 1];
    return top ? [top] : null;
  }
  const pile = state.tableau[src.index];
  if (!pile || src.cardIndex < 0 || src.cardIndex >= pile.length) return null;
  const run = pile.slice(src.cardIndex);
  return isValidRun(run) ? run : null;
}

export function sameSource(a: Source | null, b: Source | null): boolean {
  if (!a || !b || a.type !== b.type) return false;
  if (a.type === "waste") return true;
  if (a.type === "foundation") return a.index === (b as typeof a).index;
  const bb = b as typeof a;
  return a.index === bb.index && a.cardIndex === bb.cardIndex;
}

export function move(state: GameState, src: Source, target: Target): GameState | null {
  const cards = getMovableCards(state, src);
  if (!cards) return null;
  if (src.type !== "waste" && src.type === target.type && src.index === target.index) return null;

  if (target.type === "foundation") {
    if (cards.length !== 1 || !canPlaceOnFoundation(cards[0], state.foundations[target.index])) return null;
  } else if (!canPlaceOnTableau(cards[0], state.tableau[target.index])) {
    return null;
  }

  const next = clone(state);
  if (src.type === "waste") next.waste.pop();
  else if (src.type === "foundation") next.foundations[src.index].pop();
  else next.tableau[src.index].splice(src.cardIndex);

  const dest = target.type === "foundation" ? next.foundations[target.index] : next.tableau[target.index];
  dest.push(...cards);

  let delta = 0;
  if (target.type === "foundation" && src.type !== "foundation") delta += 10;
  if (src.type === "waste" && target.type === "tableau") delta += 5;
  if (src.type === "foundation" && target.type === "tableau") delta -= 15;

  if (src.type === "tableau") {
    const pile = next.tableau[src.index];
    const top = pile[pile.length - 1];
    if (top && !top.faceUp) {
      pile[pile.length - 1] = { ...top, faceUp: true };
      delta += 5;
    }
  }

  next.score = clampScore(next.score + delta);
  next.moves += 1;
  return next;
}

export function autoMoveToFoundation(state: GameState, src: Source): GameState | null {
  const cards = getMovableCards(state, src);
  if (!cards || cards.length !== 1 || src.type === "foundation") return null;
  for (let i = 0; i < 4; i++) {
    if (canPlaceOnFoundation(cards[0], state.foundations[i])) {
      return move(state, src, { type: "foundation", index: i });
    }
  }
  return null;
}

export function autoMoveAnywhere(state: GameState, src: Source): GameState | null {
  const toFoundation = autoMoveToFoundation(state, src);
  if (toFoundation) return toFoundation;
  const cards = getMovableCards(state, src);
  if (!cards) return null;
  for (let i = 0; i < 7; i++) {
    if (src.type === "tableau" && src.index === i) continue;
    if (cards[0].rank === 13 && state.tableau[i].length === 0 && src.type === "tableau" && src.cardIndex === 0) continue;
    const result = move(state, src, { type: "tableau", index: i });
    if (result) return result;
  }
  return null;
}

export function isWon(state: GameState): boolean {
  return state.foundations.every((f) => f.length === 13);
}

export function canAutoComplete(state: GameState): boolean {
  return (
    !isWon(state) &&
    state.stock.length === 0 &&
    state.waste.length === 0 &&
    state.tableau.every((pile) => pile.every((c) => c.faceUp))
  );
}

export function autoCompleteStep(state: GameState): GameState | null {
  for (let i = 0; i < 7; i++) {
    const pile = state.tableau[i];
    if (pile.length === 0) continue;
    const result = autoMoveToFoundation(state, { type: "tableau", index: i, cardIndex: pile.length - 1 });
    if (result) return result;
  }
  if (state.waste.length > 0) return autoMoveToFoundation(state, { type: "waste" });
  return null;
}

export function isGameState(value: unknown): value is GameState {
  if (!value || typeof value !== "object") return false;
  const v = value as GameState;
  return (
    Array.isArray(v.stock) &&
    Array.isArray(v.waste) &&
    Array.isArray(v.foundations) &&
    v.foundations.length === 4 &&
    Array.isArray(v.tableau) &&
    v.tableau.length === 7 &&
    (v.drawMode === 1 || v.drawMode === 3) &&
    typeof v.moves === "number" &&
    typeof v.score === "number"
  );
}

/** Identifies a card layout, ignoring score and move count. */
export function boardKey(state: GameState): string {
  const pile = (cards: Card[]) => cards.map((c) => c.id + (c.faceUp ? "+" : "-")).join(",");
  return [state.stock, state.waste, ...state.foundations, ...state.tableau].map(pile).join("|");
}
