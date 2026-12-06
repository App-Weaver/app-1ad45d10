import type { DrawMode, GameState } from "./solitaire";
import { runTask, type HintResult, type SolutionResult, type WorkerRequest, type WorkerResponse } from "./workerTasks";

interface Pending {
  req: WorkerRequest;
  resolve: (result: unknown) => void;
}

let worker: Worker | null | undefined;
let nextId = 0;
const pending = new Map<number, Pending>();

const runHere = (p: Pending) => setTimeout(() => p.resolve(runTask(p.req)), 0);

function getWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    const w = new Worker(new URL("./deal.worker.ts", import.meta.url), { type: "module" });
    w.onmessage = (e: MessageEvent<{ id: number; result: unknown }>) => {
      pending.get(e.data.id)?.resolve(e.data.result);
      pending.delete(e.data.id);
    };
    w.onerror = () => {
      w.terminate();
      worker = null;
      for (const p of pending.values()) runHere(p);
      pending.clear();
    };
    worker = w;
  } catch {
    worker = null;
  }
  return worker;
}

/** Runs solver work off the main thread when Web Workers are available. */
function run<R extends WorkerRequest>(req: R): Promise<WorkerResponse<R>> {
  return new Promise((resolve) => {
    const p: Pending = { req, resolve: resolve as (result: unknown) => void };
    const w = getWorker();
    if (!w) {
      runHere(p);
      return;
    }
    const id = ++nextId;
    pending.set(id, p);
    w.postMessage({ id, req });
  });
}

export const dealGame = (drawMode: DrawMode, tier: number): Promise<GameState> => run({ type: "deal", drawMode, tier });
export const dealDaily = (drawMode: DrawMode, day: string): Promise<GameState> => run({ type: "daily", drawMode, day });
export const findHint = (state: GameState, history: GameState[]): Promise<HintResult> =>
  run({ type: "hint", state, history });
export const findSolution = (state: GameState): Promise<SolutionResult | null> => run({ type: "solution", state });
