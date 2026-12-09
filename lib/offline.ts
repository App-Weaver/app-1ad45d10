"use client";

import { useSyncExternalStore } from "react";
import type { DailyResult } from "./dailyShared";
import type { StoredResult } from "./localStats";

const subscribe = (onChange: () => void) => {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
};

/** Whether the browser reports a network connection (always true during server rendering). */
export function useOnline(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );
}

/** Results finished while the server couldn't be reached, waiting to be sent. */
export interface Outbox {
  games: StoredResult[];
  daily: DailyResult[];
}

const outboxKey = (owner: string) => `solitaire:v1:${owner}:outbox`;
const MAX_QUEUED = 500;

export function getOutbox(owner: string): Outbox {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(outboxKey(owner)) ?? "{}") as Partial<Outbox>;
    return {
      games: Array.isArray(parsed.games) ? parsed.games : [],
      daily: Array.isArray(parsed.daily) ? parsed.daily : [],
    };
  } catch {
    return { games: [], daily: [] };
  }
}

function saveOutbox(owner: string, outbox: Outbox): void {
  try {
    if (outbox.games.length === 0 && outbox.daily.length === 0) window.localStorage.removeItem(outboxKey(owner));
    else
      window.localStorage.setItem(
        outboxKey(owner),
        JSON.stringify({ games: outbox.games.slice(-MAX_QUEUED), daily: outbox.daily.slice(-MAX_QUEUED) }),
      );
  } catch {
    /* storage unavailable */
  }
}

export function queueGame(owner: string, game: StoredResult): void {
  const outbox = getOutbox(owner);
  saveOutbox(owner, { ...outbox, games: [...outbox.games, game] });
}

export function queueDaily(owner: string, result: DailyResult): void {
  const outbox = getOutbox(owner);
  if (outbox.daily.some((r) => r.day === result.day && r.drawMode === result.drawMode)) return;
  saveOutbox(owner, { ...outbox, daily: [...outbox.daily, result] });
}

/** Removes sent items, keeping anything queued while they were being sent. */
export function removeFromOutbox(owner: string, sent: Partial<Outbox>): void {
  const outbox = getOutbox(owner);
  const gameIds = new Set((sent.games ?? []).map((g) => g.id));
  const daily = new Set((sent.daily ?? []).map((r) => `${r.day}:${r.drawMode}`));
  saveOutbox(owner, {
    games: outbox.games.filter((g) => !gameIds.has(g.id)),
    daily: outbox.daily.filter((r) => !daily.has(`${r.day}:${r.drawMode}`)),
  });
}
