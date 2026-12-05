import { newGameForTier } from "./difficulty";
import type { DrawMode } from "./solitaire";

self.onmessage = (e: MessageEvent<{ id: number; drawMode: DrawMode; tier: number }>) => {
  const { id, drawMode, tier } = e.data;
  self.postMessage({ id, game: newGameForTier(drawMode, tier) });
};
