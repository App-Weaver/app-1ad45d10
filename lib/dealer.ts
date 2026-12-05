import { newGameForTier } from "./difficulty";
import type { DrawMode, GameState } from "./solitaire";

interface Request {
  drawMode: DrawMode;
  tier: number;
  resolve: (game: GameState) => void;
}

let worker: Worker | null | undefined;
let nextId = 0;
const pending = new Map<number, Request>();

const dealHere = (r: Request) => setTimeout(() => r.resolve(newGameForTier(r.drawMode, r.tier)), 0);

function getWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    const w = new Worker(new URL("./deal.worker.ts", import.meta.url), { type: "module" });
    w.onmessage = (e: MessageEvent<{ id: number; game: GameState }>) => {
      pending.get(e.data.id)?.resolve(e.data.game);
      pending.delete(e.data.id);
    };
    w.onerror = () => {
      w.terminate();
      worker = null;
      for (const r of pending.values()) dealHere(r);
      pending.clear();
    };
    worker = w;
  } catch {
    worker = null;
  }
  return worker;
}

/** Deals a winnable game for the tier, off the main thread when Web Workers are available. */
export function dealGame(drawMode: DrawMode, tier: number): Promise<GameState> {
  return new Promise((resolve) => {
    const request: Request = { drawMode, tier, resolve };
    const w = getWorker();
    if (!w) {
      dealHere(request);
      return;
    }
    const id = ++nextId;
    pending.set(id, request);
    w.postMessage({ id, drawMode, tier });
  });
}
