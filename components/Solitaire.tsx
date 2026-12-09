"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import {
  importBrowserGamesAction,
  loadDailyAction,
  recordDailyAction,
  recordGameAction,
  setDisplayNameAction,
} from "@/app/play/actions";
import { dailyStreak, formatDay, localDay, type DailyInfo, type DailyResult } from "@/lib/dailyShared";
import { dealDaily, dealGame, findHint, findSolution } from "@/lib/dealer";
import {
  MAX_TIER,
  TIERS,
  WINS_TO_LEVEL_UP,
  advanceProgress,
  clampTier,
  tierName,
  tierProgress,
  type TierProgress,
} from "@/lib/difficulty";
import { getLocalDaily, recordLocalDaily } from "@/lib/localDaily";
import {
  getBrowserId,
  getLocalStats,
  getPromotionAnswers,
  getUnimportedResults,
  markResultsHandled,
  recordLocalGame,
  savePromotionAnswer,
  type PromotionAnswer,
  type StoredResult,
} from "@/lib/localStats";
import { getOutbox, queueDaily, queueGame, removeFromOutbox, useOnline } from "@/lib/offline";
import { useMotionSetting } from "@/lib/settings";
import { applyAction, type EngineAction } from "@/lib/solver";
import type { UserStats } from "@/lib/stats";
import { DAILY_TIER, type HintResult } from "@/lib/workerTasks";
import {
  autoCompleteStep,
  autoMoveAnywhere,
  autoMoveToFoundation,
  boardKey,
  canAutoComplete,
  draw,
  getMovableCards,
  isGameState,
  isWon,
  move,
  sameSource,
  type Card,
  type DrawMode,
  type GameState,
  type Source,
  type Target,
} from "@/lib/solitaire";
import { CardBack, CardFace, formatTime } from "./Cards";
import DailyPanel from "./DailyPanel";
import StatsPanel from "./StatsPanel";
import { useCardMotion } from "./useCardMotion";

interface Props {
  userId: string | null;
  initialStats: UserStats | null;
}

type Slot = "classic" | "daily-1" | "daily-3";

interface Saved {
  game: GameState;
  elapsed: number;
  recorded: boolean;
  initial?: GameState | null;
  hints?: number;
  gaveUp?: boolean;
  day?: string | null;
}

type HintState =
  | { game: GameState; status: "checking" }
  | { game: GameState; status: "ready"; result: HintResult; revealed: boolean };

type ReplayState =
  | { status: "loading" }
  | { status: "failed" }
  | { status: "ready"; frames: GameState[]; actions: EngineAction[]; index: number; playing: boolean };

interface DragState {
  src: Source;
  cards: Card[];
  x: number;
  y: number;
  valid: string[];
}

const MAX_HISTORY = 300;
const REPLAY_STEP_MS = 450;
const RADIUS = "calc(var(--cw) * 0.09)";
const ALL_TARGETS: Target[] = [
  ...[0, 1, 2, 3].map((index) => ({ type: "foundation" as const, index })),
  ...[0, 1, 2, 3, 4, 5, 6].map((index) => ({ type: "tableau" as const, index })),
];

const targetId = (t: Target) => `${t.type}:${t.index}`;
const dailyMode = (slot: Slot): DrawMode | null => (slot === "daily-1" ? 1 : slot === "daily-3" ? 3 : null);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Whether source `b` is part of the cards picked up from source `a`. */
function covers(a: Source, b: Source): boolean {
  if (a.type === "tableau" && b.type === "tableau") return a.index === b.index && b.cardIndex >= a.cardIndex;
  return sameSource(a, b);
}

type Answers = Partial<Record<"1" | "3", PromotionAnswer>>;

interface Planned extends TierProgress {
  /** How the player answered this mode's current level-up offer, if they have. */
  answered: "up" | "stay" | null;
}

/** Level progress for a mode, with the player's answer to a pending level-up offer applied. */
function planned(stats: UserStats | null, answers: Answers, mode: DrawMode): Planned {
  const key = String(mode) as "1" | "3";
  const m = stats?.modes[key];
  if (!m) return { ...tierProgress([]), answered: null };
  const a = answers[key];
  if (m.promotion && a && a.played === m.played) {
    return { nextTier: a.tier, streak: m.streak, promotion: false, answered: a.tier > m.nextTier ? "up" : "stay" };
  }
  return { nextTier: m.nextTier, streak: m.streak, promotion: m.promotion, answered: null };
}

/** Optimistically applies a finished game while the server records it. */
function withResult(stats: UserStats | null, g: { drawMode: DrawMode; won: boolean; tier: number }): UserStats | null {
  if (!stats) return stats;
  const key = String(g.drawMode) as "1" | "3";
  const m = stats.modes[key];
  const progress = advanceProgress(m, g);
  return {
    ...stats,
    modes: { ...stats.modes, [key]: { ...m, ...progress, played: m.played + 1, wins: m.wins + (g.won ? 1 : 0) } },
  };
}

function TierMeter({ tier, wins }: { tier: number; wins: number | null }) {
  return (
    <div className="flex items-center gap-2 text-sm" aria-label={`Difficulty: ${tierName(tier)}, level ${tier} of ${MAX_TIER}`}>
      <span className="text-white/60">Difficulty</span>
      <span className="flex gap-0.5" aria-hidden>
        {TIERS.map((_, i) => (
          <span
            key={i}
            className={`h-3 w-1.5 rounded-sm transition-colors duration-500 motion-reduce:transition-none ${i < tier ? "bg-amber-300" : "bg-white/20"}`}
          />
        ))}
      </span>
      <strong>{tierName(tier)}</strong>
      {wins !== null && (
        <span
          className="flex items-center gap-1 text-xs text-white/60"
          title={`Win ${WINS_TO_LEVEL_UP} in a row to be offered ${tierName(tier + 1)}`}
          aria-label={`${wins} of ${WINS_TO_LEVEL_UP} wins in a row toward ${tierName(tier + 1)}`}
        >
          {Array.from({ length: WINS_TO_LEVEL_UP }, (_, i) => (
            <span
              key={i}
              aria-hidden
              className={`h-2 w-2 rounded-full transition duration-300 motion-reduce:transition-none ${i < wins ? "scale-110 bg-emerald-300" : "bg-white/20"}`}
            />
          ))}
          <span aria-hidden>
            {wins}/{WINS_TO_LEVEL_UP} wins
          </span>
        </span>
      )}
    </div>
  );
}

function PromotionDialog({ from, onAnswer }: { from: number; onAnswer: (up: boolean) => void }) {
  const upRef = useRef<HTMLButtonElement>(null);
  const answer = useRef(onAnswer);
  useEffect(() => {
    answer.current = onAnswer;
  });
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    upRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") answer.current(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      opener?.focus?.();
    };
  }, []);
  const to = from + 1;
  return (
    <div className="anim-fade fixed inset-0 z-[60] flex items-center justify-center bg-black/50 px-4" role="presentation">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="promotion-title"
        aria-describedby="promotion-body"
        className="anim-pop w-full max-w-sm rounded-2xl bg-white px-6 py-6 text-center text-slate-900 shadow-2xl"
      >
        <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700">{WINS_TO_LEVEL_UP} wins in a row</p>
        <h2 id="promotion-title" className="mt-1 text-2xl font-extrabold">
          Move up to {tierName(to)}?
        </h2>
        <p id="promotion-body" className="mt-2 text-slate-600">
          You&apos;ve mastered {tierName(from)}. Your next deal can be harder, or you can stay at {tierName(from)} for now.
        </p>
        <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-center">
          <button
            ref={upRef}
            onClick={() => onAnswer(true)}
            className="rounded-lg bg-emerald-700 px-5 py-2.5 font-semibold text-white transition duration-150 hover:bg-emerald-800 active:scale-95 motion-reduce:transition-none"
          >
            Move up to {tierName(to)}
          </button>
          <button
            onClick={() => onAnswer(false)}
            className="rounded-lg bg-slate-100 px-5 py-2.5 font-semibold text-slate-800 transition duration-150 hover:bg-slate-200 active:scale-95 motion-reduce:transition-none"
          >
            Stay at {tierName(from)}
          </button>
        </div>
      </div>
    </div>
  );
}

const btn =
  "rounded-md px-3 py-1.5 font-semibold transition duration-150 enabled:active:scale-95 motion-reduce:transition-none disabled:opacity-40";
const btnGhost = `${btn} bg-white/15 hover:bg-white/25`;
const btnSolid = `${btn} bg-white text-emerald-800 hover:bg-white/90`;

export default function Solitaire({ userId, initialStats }: Props) {
  const baseKey = `solitaire:v1:${userId ?? "guest"}`;
  const [slot, setSlot] = useState<Slot>("classic");
  const [today, setToday] = useState("");
  const [game, setGame] = useState<GameState | null>(null);
  const [initial, setInitial] = useState<GameState | null>(null);
  const [history, setHistory] = useState<GameState[]>([]);
  const [elapsed, setElapsed] = useState(0);
  const [recorded, setRecorded] = useState(false);
  const [gaveUp, setGaveUp] = useState(false);
  const [hints, setHints] = useState(0);
  const [day, setDay] = useState<string | null>(null);
  const [selected, setSelected] = useState<Source | null>(null);
  const [stats, setStats] = useState<UserStats | null>(initialStats);
  const [answers, setAnswers] = useState<Answers>({});
  const [daily, setDaily] = useState<DailyInfo | null>(null);
  const [dailyLoaded, setDailyLoaded] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [syncNote, setSyncNote] = useState<string | null>(null);
  const online = useOnline();
  const owner = userId ?? "guest";
  const [autoRunning, setAutoRunning] = useState(false);
  const [tierChange, setTierChange] = useState<{ from: number; to: number } | null>(null);
  const [lastDeal, setLastDeal] = useState<GameState | null>(null);
  const [dealing, setDealing] = useState(false);
  const [hint, setHint] = useState<HintState | null>(null);
  const [replay, setReplay] = useState<ReplayState | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [importOffer, setImportOffer] = useState<StoredResult[] | null>(null);
  const [importState, setImportState] = useState<{ busy: boolean; message: string | null }>({ busy: false, message: null });
  const dealId = useRef(0);
  const ghostRef = useRef<HTMLDivElement>(null);
  const suppressClick = useRef(false);
  // Read once on mount; later prop identity changes (e.g. after a cookie is set) must not reset the board.
  const initialStatsRef = useRef(initialStats);
  const boardRef = useRef<HTMLDivElement>(null);
  const dropRects = useRef(new Map<string, DOMRect>());
  const hintLine = useRef<{ start: GameState; actions: EngineAction[] } | null>(null);
  const motionSetting = useMotionSetting();
  const motion = motionSetting.motion;

  const keyFor = useCallback((s: Slot) => (s === "classic" ? baseKey : `${baseKey}:${s}`), [baseKey]);

  const readSaved = useCallback(
    (s: Slot, forDay: string): Saved | null => {
      try {
        const raw = window.localStorage.getItem(keyFor(s));
        if (!raw) return null;
        const parsed = JSON.parse(raw) as Saved;
        if (!isGameState(parsed?.game)) return null;
        if (s !== "classic" && parsed.day !== forDay) return null;
        return parsed;
      } catch {
        return null;
      }
    },
    [keyFor],
  );

  const showGame = useCallback((s: Slot, saved: Saved) => {
    setSlot(s);
    setGame({ ...saved.game, tier: clampTier(saved.game.tier) });
    setInitial(saved.initial && isGameState(saved.initial) ? saved.initial : null);
    setElapsed(saved.elapsed ?? 0);
    setRecorded(saved.recorded ?? false);
    setGaveUp(saved.gaveUp ?? false);
    setHints(saved.hints ?? 0);
    setDay(saved.day ?? null);
    setHistory([]);
    setSelected(null);
    setAutoRunning(false);
    setHint(null);
    setReplay(null);
    setNotice(null);
    setDealing(false);
  }, []);

  const dealInto = useCallback(
    (s: Slot, mode: DrawMode, tier: number, forDay: string | null) => {
      setDealing(true);
      setHint(null);
      setReplay(null);
      setSelected(null);
      setAutoRunning(false);
      const id = ++dealId.current;
      void (forDay ? dealDaily(mode, forDay) : dealGame(mode, tier)).then((g) => {
        if (id !== dealId.current) return;
        showGame(s, { game: g, elapsed: 0, recorded: false, initial: g, hints: 0, gaveUp: false, day: forDay });
      });
    },
    [showGame],
  );

  useEffect(() => {
    const d = localDay();
    const startStats = userId ? initialStatsRef.current : getLocalStats();
    const startAnswers = getPromotionAnswers(userId ?? "guest");
    // Hydrate from browser-only storage after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setToday(d);
    setAnswers(startAnswers);
    if (!userId) {
      setStats(startStats);
      setDaily(getLocalDaily());
    } else {
      const pending = getUnimportedResults(userId);
      if (pending.length > 0) setImportOffer(pending);
    }
    void loadDailyAction(d)
      .catch(() => null)
      .then((info) => {
        setDaily(
          userId
            ? (info ?? { results: getOutbox(userId).daily, leaderboard: null, displayName: null })
            : { ...getLocalDaily(), leaderboard: info?.leaderboard ?? null, displayName: info?.displayName ?? null },
        );
        setDailyLoaded(true);
      });
    const saved = readSaved("classic", d);
    if (saved) showGame("classic", saved);
    else dealInto("classic", 1, planned(startStats, startAnswers, 1).nextTier, null);
  }, [userId, readSaved, showGame, dealInto]);

  // Roll the daily panel over at local midnight while the page stays open.
  useEffect(() => {
    if (!today) return;
    const check = () => {
      const now = localDay();
      if (now === today) return;
      setToday(now);
      void loadDailyAction(now)
        .catch(() => null)
        .then((info) =>
          setDaily((d) =>
            userId
              ? (info ?? { results: d?.results ?? [], leaderboard: null, displayName: d?.displayName ?? null })
              : { ...getLocalDaily(), leaderboard: info?.leaderboard ?? null, displayName: info?.displayName ?? d?.displayName ?? null },
          ),
        );
    };
    const id = window.setInterval(check, 60_000);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", check);
    };
  }, [today, userId]);

  useEffect(() => {
    if (!game) return;
    try {
      const saved: Saved = { game, elapsed, recorded, initial, hints, gaveUp, day };
      window.localStorage.setItem(keyFor(slot), JSON.stringify(saved));
    } catch {
      /* storage unavailable */
    }
  }, [game, elapsed, recorded, initial, hints, gaveUp, day, slot, keyFor]);

  const isDaily = slot !== "classic";
  const won = game ? isWon(game) : false;
  const finished = won || recorded;
  const dailyDone =
    isDaily && daily && game ? (daily.results.find((r) => r.day === day && r.drawMode === game.drawMode) ?? null) : null;
  const playedElsewhere = isDaily && !!dailyDone && !recorded;
  const locked = !game || dealing || autoRunning || finished || !!replay || playedElsewhere;
  const running = !!game && game.moves > 0 && !finished && !dealing && !replay && !playedElsewhere;

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") setElapsed((e) => e + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [running]);

  const recordClassic = useCallback(
    async (g: GameState, didWin: boolean, seconds: number, usedHints: number) => {
      const input = {
        drawMode: g.drawMode,
        won: didWin,
        moves: g.moves,
        durationSeconds: seconds,
        score: g.score,
        tier: clampTier(g.tier),
        hints: usedHints,
      };
      if (!userId) {
        setStats(recordLocalGame(input));
        return;
      }
      setStats((s) => withResult(s, input));
      const queued = { ...input, id: crypto.randomUUID(), createdAt: new Date().toISOString() };
      try {
        const result = await recordGameAction(input);
        if (result.ok) setStats(result.stats);
        else setNotice(result.error);
      } catch {
        queueGame(userId, queued);
        setSyncNote("You're offline. This game is saved on this device and will be added to your account when you reconnect.");
      }
    },
    [userId],
  );

  /** Guests keep their own results in the browser; the server supplies the leaderboard and display name. */
  const fromServer = useCallback(
    (info: DailyInfo): DailyInfo => (userId ? info : { ...info, results: getLocalDaily().results }),
    [userId],
  );

  const displayName = daily?.displayName ?? null;

  const recordDaily = useCallback(
    async (r: DailyResult) => {
      if (!userId) {
        const results = recordLocalDaily(r);
        setDaily((d) => ({ results, leaderboard: d?.leaderboard ?? null, displayName: d?.displayName ?? null }));
        if (!displayName) return;
      } else {
        setDaily((d) =>
          d && !d.results.some((x) => x.day === r.day && x.drawMode === r.drawMode) ? { ...d, results: [...d.results, r] } : d,
        );
      }
      try {
        const result = await recordDailyAction(r);
        if (result.ok) setDaily(fromServer(result.daily));
        else setNotice(result.error);
      } catch {
        queueDaily(owner, r);
        setSyncNote("You're offline. Your daily result is saved on this device and will be posted when you reconnect.");
      }
    },
    [userId, owner, displayName, fromServer],
  );

  /** Sends results finished while offline, then refreshes the daily panel. */
  const syncing = useRef(false);
  const syncOutbox = useCallback(async (reconnected: boolean) => {
    if (syncing.current || !navigator.onLine || !today) return;
    const outbox = getOutbox(owner);
    if (!reconnected && outbox.games.length === 0 && outbox.daily.length === 0) return;
    syncing.current = true;
    let sent = 0;
    try {
      if (userId && outbox.games.length > 0) {
        const result = await importBrowserGamesAction({ browserId: getBrowserId(), results: outbox.games });
        if (result.ok) {
          removeFromOutbox(owner, { games: outbox.games });
          setStats(result.stats);
          sent += outbox.games.length;
        }
      }
      for (const r of outbox.daily) {
        const result = await recordDailyAction(r);
        removeFromOutbox(owner, { daily: [r] });
        if (result.ok) sent++;
      }
      const info = await loadDailyAction(today);
      if (info) setDaily((d) => (userId ? info : { ...getLocalDaily(), leaderboard: info.leaderboard, displayName: info.displayName ?? d?.displayName ?? null }));
      if (sent > 0) setSyncNote(`Back online. Synced ${plural(sent, "result")} played offline.`);
      else setSyncNote((n) => (n?.startsWith("You're offline") ? null : n));
    } catch {
      /* still unreachable; try again on the next reconnect */
    } finally {
      syncing.current = false;
    }
  }, [owner, userId, today]);

  useEffect(() => {
    // State updates only happen after the server responds.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void syncOutbox(false);
    const onOnline = () => void syncOutbox(true);
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [syncOutbox]);

  const declineImport = (forever: boolean) => {
    if (forever && userId && importOffer) markResultsHandled(userId, importOffer);
    setImportOffer(null);
  };

  const copyBrowserGames = async () => {
    if (!userId || !importOffer || importState.busy) return;
    const pending = importOffer;
    setImportState({ busy: true, message: null });
    const result = await importBrowserGamesAction({ browserId: getBrowserId(), results: pending }).catch(() => ({
      ok: false as const,
      error: "You're offline. Connect to the internet to copy your games.",
    }));
    if (!result.ok) {
      setImportState({ busy: false, message: result.error });
      return;
    }
    markResultsHandled(userId, pending);
    setStats(result.stats);
    setImportOffer(null);
    const already = pending.length - result.imported;
    setImportState({
      busy: false,
      message: `Copied ${plural(result.imported, "game")} into your account${already > 0 ? ` (${already} were already there)` : ""}. Your difficulty levels carry over.`,
    });
    // An untouched deal was dealt at the account's old level; re-deal it at the carried-over level.
    if (game && slot === "classic" && game.moves === 0 && !dealing) {
      const carried = planned(result.stats, answers, game.drawMode).nextTier;
      if (carried !== clampTier(game.tier)) dealInto("classic", game.drawMode, carried, null);
    }
  };

  const saveDisplayName = async (name: string): Promise<string | null> => {
    const pending = userId ? [] : getLocalDaily().results.filter((r) => r.day === today);
    let result: Awaited<ReturnType<typeof setDisplayNameAction>>;
    try {
      result = await setDisplayNameAction({ name, today, results: pending });
    } catch {
      return "You're offline. Connect to the internet to join the leaderboard.";
    }
    if (!result.ok) return result.error;
    setDaily(fromServer(result.daily));
    setDailyLoaded(true);
    return null;
  };

  const recordResult = useCallback(
    (g: GameState, didWin: boolean) => {
      if (slot === "classic") {
        void recordClassic(g, didWin, elapsed, hints);
      } else if (day) {
        void recordDaily({
          day,
          drawMode: g.drawMode,
          won: didWin,
          moves: g.moves,
          durationSeconds: elapsed,
          score: g.score,
          hints,
        });
      }
    },
    [slot, day, elapsed, hints, recordClassic, recordDaily],
  );

  useEffect(() => {
    if (game && won && !recorded) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setRecorded(true);
      setAutoRunning(false);
      recordResult(game, true);
    }
  }, [game, won, recorded, recordResult]);

  useEffect(() => {
    if (!autoRunning || !game) return;
    const id = window.setTimeout(() => {
      const next = autoCompleteStep(game);
      if (next) setGame(next);
      else setAutoRunning(false);
    }, motion ? 160 : 90);
    return () => window.clearTimeout(id);
  }, [autoRunning, game, motion]);

  useEffect(() => {
    if (replay?.status !== "ready" || !replay.playing) return;
    const id = window.setTimeout(() => {
      setReplay((r) =>
        r?.status !== "ready" ? r : r.index >= r.frames.length - 1 ? { ...r, playing: false } : { ...r, index: r.index + 1 },
      );
    }, REPLAY_STEP_MS);
    return () => window.clearTimeout(id);
  }, [replay]);

  const apply = useCallback(
    (next: GameState | null) => {
      if (!next || !game) return false;
      setHistory((h) => [...h.slice(-MAX_HISTORY + 1), game]);
      setGame(next);
      setSelected(null);
      return true;
    },
    [game],
  );

  const startNew = useCallback(
    (mode: DrawMode) => {
      if (!game) return;
      const abandoning = game.moves > 0 && !recorded && !won;
      if (abandoning) {
        setRecorded(true);
        recordResult(game, false);
      }
      const lost = abandoning || gaveUp;
      setLastDeal(lost ? initial : null);
      let tier = planned(stats, answers, mode).nextTier;
      if (game.drawMode === mode) {
        const current = clampTier(game.tier);
        tier = won ? tier : lost ? clampTier(current - 1) : current;
        setTierChange(tier !== current ? { from: current, to: tier } : null);
      } else {
        setTierChange(null);
      }
      dealInto("classic", mode, tier, null);
    },
    [game, recorded, won, gaveUp, initial, stats, answers, recordResult, dealInto],
  );

  const openSlot = (s: Slot, classicMode: DrawMode = 1) => {
    if (!today || dealing) return;
    setTierChange(null);
    setLastDeal(null);
    const saved = readSaved(s, today);
    if (saved) {
      dealId.current++;
      showGame(s, saved);
      return;
    }
    const dm = dailyMode(s);
    if (dm) dealInto(s, dm, DAILY_TIER, today);
    else dealInto(s, classicMode, planned(stats, answers, classicMode).nextTier, null);
  };

  const motionView = replay?.status === "ready" ? replay.frames[replay.index] : game;
  useCardMotion(boardRef, motionView, motion, dropRects);

  if (!game) {
    return <div className="flex flex-1 items-center justify-center text-white/80">Shuffling a winnable deal…</div>;
  }

  const replayReady = replay?.status === "ready" ? replay : null;
  const view = replayReady ? replayReady.frames[replayReady.index] : game;
  const activeHint = hint && hint.game === game ? hint : null;
  const highlight: EngineAction | null = replayReady
    ? (replayReady.actions[replayReady.index] ?? null)
    : activeHint?.status === "ready" && activeHint.revealed
      ? activeHint.result.action
      : null;

  const changeMode = (mode: DrawMode) => {
    if (dealing || mode === game.drawMode) return;
    if (isDaily) {
      openSlot(mode === 1 ? "daily-1" : "daily-3");
      return;
    }
    if (
      game.moves > 0 &&
      !finished &&
      !window.confirm(
        `Switching modes starts a new game. The current game counts as a loss and your next Draw ${game.drawMode} deal will be easier. Continue?`,
      )
    ) {
      return;
    }
    startNew(mode);
  };

  const giveUp = () => {
    if (locked) return;
    const message = isDaily
      ? "Give up today's challenge? It counts as a loss and can't be replayed today."
      : "Give up this game? It counts as a loss and the next deal will be easier.";
    if (!window.confirm(message)) return;
    setRecorded(true);
    setGaveUp(true);
    setSelected(null);
    setHint(null);
    recordResult(game, false);
  };

  const undo = (steps = 1) => {
    if (locked || history.length === 0) return;
    const n = Math.min(steps, history.length);
    setGame(history[history.length - n]);
    setHistory((h) => h.slice(0, -n));
    setSelected(null);
  };

  const canRestart = !!initial && !locked && boardKey(game) !== boardKey(initial);

  const restart = () => {
    if (!canRestart || !initial) return;
    if (!window.confirm("Restart this deal from the beginning? Your time, moves and hints keep counting, and Undo can take the restart back.")) {
      return;
    }
    setHint(null);
    apply({ ...initial, tier: game.tier, moves: game.moves + 1 });
  };

  /** The rest of the last hint's winning line, if the player is still on it. */
  const continueLine = (g: GameState): EngineAction[] | null => {
    const line = hintLine.current;
    if (!line || line.start.drawMode !== g.drawMode) return null;
    const target = boardKey(g);
    let at: GameState | null = line.start;
    for (let i = 0; at && i < line.actions.length; i++) {
      if (boardKey(at) === target) return line.actions.slice(i);
      at = applyAction(at, line.actions[i]);
    }
    return null;
  };

  const askHint = () => {
    if (locked) return;
    const g = game;
    setSelected(null);
    // Following a hint keeps you on the same winning line, so the next hint continues it.
    const rest = continueLine(g);
    if (rest) {
      setHint({ game: g, status: "ready", result: { winnable: true, action: rest[0], undoSteps: null, line: rest }, revealed: false });
      return;
    }
    setHint({ game: g, status: "checking" });
    void findHint(g, history).then((result) => {
      if (result.line) hintLine.current = { start: g, actions: result.line };
      setHint((h) => (h && h.game === g ? { game: g, status: "ready", result, revealed: false } : h));
    });
  };

  const revealHint = () => {
    if (activeHint?.status !== "ready" || activeHint.revealed) return;
    setHints((n) => n + 1);
    setHint({ ...activeHint, revealed: true });
  };

  const watchSolution = (deal: GameState) => {
    setSelected(null);
    setHint(null);
    setReplay({ status: "loading" });
    void findSolution(deal).then((solution) =>
      setReplay((r) =>
        r?.status !== "loading"
          ? r
          : solution
            ? { status: "ready", frames: [deal, ...solution.frames], actions: solution.actions, index: 0, playing: true }
            : { status: "failed" },
      ),
    );
  };

  const stepReplay = (delta: number) =>
    setReplay((r) =>
      r?.status === "ready" ? { ...r, playing: false, index: Math.max(0, Math.min(r.frames.length - 1, r.index + delta)) } : r,
    );

  const togglePlay = () =>
    setReplay((r) =>
      r?.status === "ready"
        ? { ...r, playing: !r.playing, index: !r.playing && r.index >= r.frames.length - 1 ? 0 : r.index }
        : r,
    );

  const targetOf = (src: Source): Target | null => (src.type === "waste" ? null : { type: src.type, index: src.index });

  const tryMoveTo = (target: Target) => {
    if (!selected) return false;
    return apply(move(game, selected, target));
  };

  const onSourceClick = (src: Source) => {
    if (locked || suppressClick.current) return;
    if (selected) {
      if (sameSource(selected, src)) {
        setSelected(null);
        return;
      }
      const target = targetOf(src);
      if (target && tryMoveTo(target)) return;
    }
    setSelected(getMovableCards(game, src) ? src : null);
  };

  const onEmptyClick = (target: Target) => {
    if (locked || suppressClick.current) return;
    if (selected) tryMoveTo(target);
  };

  const onDoubleClick = (src: Source) => {
    if (locked) return;
    if (!apply(autoMoveToFoundation(game, src))) apply(autoMoveAnywhere(game, src));
  };

  const onStockClick = () => {
    if (locked) return;
    apply(draw(game));
  };

  // Pointer-event dragging works for mouse, pen and touch alike.
  const onPointerDown = (src: Source) => (e: ReactPointerEvent<HTMLElement>) => {
    if (locked || (e.pointerType === "mouse" && e.button !== 0)) return;
    const cards = getMovableCards(game, src);
    if (!cards) return;
    const g = game;
    const doApply = apply;
    const pointerId = e.pointerId;
    const rect = e.currentTarget.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    let active = false;
    const findTarget = (x: number, y: number) =>
      (document.elementFromPoint(x, y)?.closest("[data-drop]") as HTMLElement | null)?.dataset.drop ?? null;

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      if (!active) {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return;
        active = true;
        setSelected(null);
        setDrag({
          src,
          cards,
          x: rect.left,
          y: rect.top,
          valid: ALL_TARGETS.filter((t) => move(g, src, t)).map(targetId),
        });
      }
      ev.preventDefault();
      if (ghostRef.current) {
        ghostRef.current.style.transform = `translate(${ev.clientX - startX}px, ${ev.clientY - startY}px)`;
      }
      setHover(findTarget(ev.clientX, ev.clientY));
    };
    const finish = (ev: PointerEvent, drop: boolean) => {
      if (ev.pointerId !== pointerId) return;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      if (!active) return;
      suppressClick.current = true;
      window.setTimeout(() => {
        suppressClick.current = false;
      }, 0);
      const id = drop ? findTarget(ev.clientX, ev.clientY) : null;
      ghostRef.current?.querySelectorAll<HTMLElement>("[data-ghost]").forEach((n) => {
        dropRects.current.set(n.dataset.ghost!, n.getBoundingClientRect());
      });
      setDrag(null);
      setHover(null);
      if (id) {
        const [type, index] = id.split(":");
        doApply(move(g, src, { type: type as Target["type"], index: Number(index) }));
      }
    };
    const onUp = (ev: PointerEvent) => finish(ev, true);
    const onCancel = (ev: PointerEvent) => finish(ev, false);
    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
  };

  const dropRing = (t: Target) => {
    const id = targetId(t);
    if (drag?.valid.includes(id)) return hover === id ? "ring-4 ring-amber-300" : "ring-2 ring-sky-300";
    if (highlight?.kind === "move" && highlight.target.type === t.type && highlight.target.index === t.index) {
      return "ring-4 ring-fuchsia-400 motion-safe:animate-pulse";
    }
    return "";
  };

  const cardRing = (src: Source) => {
    if (selected && covers(selected, src)) return "ring-4 ring-amber-300";
    if (highlight?.kind === "move" && covers(highlight.src, src)) return "ring-4 ring-fuchsia-400";
    return "";
  };

  const dragged = (src: Source) => (drag && covers(drag.src, src) ? "opacity-30" : "");

  // A few cards beneath the visible ones are rendered stacked under them, so playing the top card reveals no gap.
  const fanned = view.drawMode === 3 ? Math.min(3, view.waste.length) : Math.min(1, view.waste.length);
  const wasteShown = view.waste.slice(-(fanned + view.drawMode));
  const fanStart = wasteShown.length - fanned;
  const tier = clampTier(game.tier);
  const progress = planned(stats, answers, game.drawMode);
  const streakWins =
    progress.nextTier !== tier ? 0 : progress.promotion ? WINS_TO_LEVEL_UP : progress.streak % WINS_TO_LEVEL_UP;
  const askPromotion =
    !isDaily && !replay && !dealing && progress.promotion && progress.nextTier === tier && (won || game.moves === 0);
  let nextGameText = `You're at the top difficulty: ${tierName(tier)}`;
  if (progress.answered === "up") nextGameText = `Next game: ${tierName(progress.nextTier)} (harder)`;
  else if (progress.answered === "stay") nextGameText = `Staying at ${tierName(tier)}. Win ${WINS_TO_LEVEL_UP} more in a row to be offered ${tierName(tier + 1)} again.`;
  else if (tier < MAX_TIER && !progress.promotion) {
    const left = WINS_TO_LEVEL_UP - (progress.streak % WINS_TO_LEVEL_UP);
    nextGameText = `Win ${left} more in a row to be offered ${tierName(tier + 1)}.`;
  }

  const answerPromotion = (up: boolean) => {
    const mode = game.drawMode;
    const key = String(mode) as "1" | "3";
    const m = stats?.modes[key];
    if (!m) return;
    const answer: PromotionAnswer = { played: m.played, tier: up ? clampTier(m.nextTier + 1) : m.nextTier };
    savePromotionAnswer(userId ?? "guest", mode, answer);
    setAnswers((a) => ({ ...a, [key]: answer }));
    // An untouched deal (e.g. after a reload) was dealt at the old level; deal one at the new level.
    if (up && !won && game.moves === 0) {
      setTierChange({ from: tier, to: answer.tier });
      dealInto("classic", mode, answer.tier, null);
    }
  };
  const streak = daily && today ? dailyStreak(daily.results, today) : 0;
  const showOverlays = !replay;

  let hintText: string | null = null;
  if (activeHint?.status === "ready") {
    const { result, revealed } = activeHint;
    if (!revealed) {
      hintText = result.winnable
        ? "Good news: you can still win from here without using Undo."
        : "The solver couldn't find a win from here without using Undo.";
    } else if (result.winnable) {
      const a = result.action;
      hintText =
        !a || a.kind === "draw"
          ? "Hint: draw from the stock (highlighted)."
          : `Hint: move the highlighted card${a.src.type === "tableau" && game.tableau[a.src.index].length - a.src.cardIndex > 1 ? "s" : ""} onto the highlighted pile.`;
    } else if (result.undoSteps !== null) {
      hintText = `Undo ${plural(result.undoSteps, "move")} to get back to a position that can be won.`;
    } else {
      hintText =
        history.length === 0
          ? "There's no undo history to go back through (it resets when you reload or switch games)."
          : "No earlier position in your undo history could be shown to be winnable.";
    }
  }

  return (
    <main data-motion={motion ? "on" : "off"} className="board mx-auto flex w-full max-w-[760px] flex-1 flex-col gap-4 px-2 py-4 sm:px-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <div role="tablist" aria-label="Game type" className="flex rounded-lg bg-black/30 p-1 text-sm font-semibold">
            {(
              [
                ["classic", "Classic"],
                [game.drawMode === 3 ? "daily-3" : "daily-1", "Daily"],
              ] as [Slot, string][]
            ).map(([s, label]) => {
              const active = s === "classic" ? !isDaily : isDaily;
              return (
                <button
                  key={label}
                  role="tab"
                  aria-selected={active}
                  disabled={dealing}
                  onClick={() => !active && openSlot(s, game.drawMode)}
                  className={`rounded-md px-3 py-1.5 transition ${active ? "bg-amber-300 text-slate-900 shadow" : "text-white/80 hover:text-white"}`}
                >
                  {label}
                </button>
              );
            })}
          </div>
          <div role="radiogroup" aria-label="Draw mode" className="flex rounded-lg bg-black/30 p-1 text-sm font-semibold">
            {([1, 3] as DrawMode[]).map((m) => (
              <button
                key={m}
                role="radio"
                aria-checked={game.drawMode === m}
                onClick={() => changeMode(m)}
                disabled={dealing}
                className={`rounded-md px-3 py-1.5 transition ${game.drawMode === m ? "bg-white text-emerald-800 shadow" : "text-white/80 hover:text-white"}`}
              >
                Draw {m}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-4 text-sm tabular-nums">
          <span>
            <span className="text-white/60">Score</span> <strong>{game.score}</strong>
          </span>
          <span>
            <span className="text-white/60">Moves</span> <strong>{game.moves}</strong>
          </span>
          <span>
            <span className="text-white/60">Time</span> <strong>{formatTime(elapsed)}</strong>
          </span>
          <span>
            <span className="text-white/60">Hints</span> <strong>{hints}</strong>
          </span>
        </div>
      </div>

      <div className="-mt-1 flex flex-wrap items-center justify-between gap-2">
        {isDaily ? (
          <p className="text-sm">
            <span className="text-white/60">Daily challenge</span> <strong>{day ? formatDay(day) : ""}</strong>
          </p>
        ) : (
          <TierMeter tier={tier} wins={tier < MAX_TIER ? streakWins : null} />
        )}
        <div className="flex w-full flex-wrap items-center gap-2 text-sm sm:w-auto sm:flex-1 sm:pl-2">
          {canAutoComplete(game) && !autoRunning && !locked && (
            <button onClick={() => setAutoRunning(true)} className={`${btn} anim-pop bg-amber-400 text-slate-900 hover:bg-amber-300`}>
              Auto-complete
            </button>
          )}
          <button onClick={() => undo()} disabled={locked || history.length === 0} className={btnGhost}>
            Undo
          </button>
          <button onClick={askHint} disabled={locked || activeHint !== null} className={btnGhost}>
            Hint
          </button>
          <div className="ml-auto flex gap-2" role="group" aria-label="End or restart this game">
            <button onClick={restart} disabled={!canRestart} className={btnGhost} title="Start this deal again from the beginning">
              Restart
            </button>
            <button onClick={giveUp} disabled={locked} className={btnGhost} title="End this game as a loss">
              Give up
            </button>
          </div>
        </div>
      </div>

      {replay ? (
        <div className="anim-in flex flex-wrap items-center gap-2 rounded-lg bg-black/40 px-3 py-2 text-sm" role="region" aria-label="Solution replay">
          <strong className="mr-1">Solution replay</strong>
          {replay.status === "loading" && <span className="text-white/70">Solving the deal…</span>}
          {replay.status === "failed" && <span className="text-white/70">Couldn&apos;t find the solution for this deal.</span>}
          {replayReady && (
            <>
              <button onClick={() => stepReplay(-Infinity)} disabled={replayReady.index === 0} className={btnGhost}>
                Restart
              </button>
              <button onClick={() => stepReplay(-1)} disabled={replayReady.index === 0} className={btnGhost} aria-label="Previous step">
                ◀ Back
              </button>
              <button onClick={togglePlay} className={btnSolid}>
                {replayReady.playing ? "Pause" : "Play"}
              </button>
              <button
                onClick={() => stepReplay(1)}
                disabled={replayReady.index >= replayReady.frames.length - 1}
                className={btnGhost}
                aria-label="Next step"
              >
                Next ▶
              </button>
              <span className="tabular-nums text-white/70">
                Step {replayReady.index} of {replayReady.frames.length - 1}
              </span>
            </>
          )}
          <button onClick={() => setReplay(null)} className={`${btnGhost} ml-auto`}>
            Close
          </button>
        </div>
      ) : activeHint ? (
        <div role="status" className="anim-in flex flex-wrap items-center gap-3 rounded-lg bg-black/30 px-3 py-2 text-sm">
          <span>{activeHint.status === "checking" ? "Checking whether this position can still be won…" : hintText}</span>
          {activeHint.status === "ready" && !activeHint.revealed && (
            <button onClick={revealHint} className={btnSolid}>
              See hint?
            </button>
          )}
          {activeHint.status === "ready" && activeHint.revealed && activeHint.result.undoSteps !== null && (
            <button onClick={() => undo(activeHint.result.undoSteps ?? 1)} className={btnSolid}>
              Undo {plural(activeHint.result.undoSteps, "move")}
            </button>
          )}
          <button onClick={() => setHint(null)} className="ml-auto text-white/60 hover:text-white" aria-label="Dismiss hint">
            ✕
          </button>
        </div>
      ) : (
        (tierChange || lastDeal) &&
        game.moves === 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            {tierChange && (
              <p role="status" className="text-amber-200">
                {tierChange.to > tierChange.from
                  ? `Nice win! Difficulty up to ${tierName(tierChange.to)}.`
                  : `Difficulty eased to ${tierName(tierChange.to)}.`}
              </p>
            )}
            {lastDeal && (
              <button onClick={() => watchSolution(lastDeal)} className="font-semibold text-white underline">
                Watch the solution to your last deal
              </button>
            )}
          </div>
        )
      )}

      {importOffer && (
        <div role="region" aria-label="Copy browser games" className="anim-in flex flex-wrap items-center gap-3 rounded-lg bg-sky-900/60 px-3 py-2 text-sm">
          <span className="flex-1">
            You have {plural(importOffer.length, "game")} saved in this browser from playing as a guest. Copy them and your
            difficulty levels into your account?
          </span>
          <button onClick={copyBrowserGames} disabled={importState.busy} className={btnSolid}>
            {importState.busy ? "Copying…" : "Copy to my account"}
          </button>
          <button onClick={() => declineImport(false)} disabled={importState.busy} className={btnGhost}>
            Not now
          </button>
          <button
            onClick={() => declineImport(true)}
            disabled={importState.busy}
            className="text-xs text-white/70 underline hover:text-white"
          >
            Don&apos;t ask again
          </button>
        </div>
      )}

      {importState.message && (
        <p role="status" className="flex items-center gap-2 rounded-md bg-sky-900/60 px-3 py-2 text-sm">
          <span className="flex-1">{importState.message}</span>
          <button onClick={() => setImportState({ busy: false, message: null })} className="text-white/60 hover:text-white" aria-label="Dismiss">
            ✕
          </button>
        </p>
      )}

      {notice && (
        <p role="status" className="rounded-md bg-red-600/80 px-3 py-2 text-sm">
          {notice}
        </p>
      )}

      {!online ? (
        <p role="status" className="anim-in flex items-center gap-2 rounded-md bg-amber-300/15 px-3 py-2 text-sm text-amber-50 ring-1 ring-amber-200/30">
          <span aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-amber-300 motion-safe:animate-pulse" />
          <span>
            {syncNote ??
              `You're offline. Keep playing: ${userId ? "results are saved on this device and added to your account when you reconnect" : "your games are saved in this browser"}. The leaderboard returns when you're back online.`}
          </span>
        </p>
      ) : (
        syncNote && (
          <p role="status" className="anim-in flex items-center gap-2 rounded-md bg-sky-900/60 px-3 py-2 text-sm">
            <span className="flex-1">{syncNote}</span>
            <button onClick={() => setSyncNote(null)} className="text-white/60 transition hover:text-white active:scale-90" aria-label="Dismiss">
              ✕
            </button>
          </p>
        )
      )}

      <div className="relative" ref={boardRef}>
        <div className="grid justify-between" style={{ gridTemplateColumns: "repeat(7, var(--cw))" }}>
          {view.foundations.map((pile, index) => {
            const target: Target = { type: "foundation", index };
            const src: Source = { type: "foundation", index };
            const top = pile[pile.length - 1];
            const under = pile[pile.length - 2];
            return (
              <div key={index} className="relative" data-drop={targetId(target)} style={{ height: "var(--ch)" }}>
                {under ? (
                  <div key={under.id} data-card={under.id} data-up="1" className="pointer-events-none absolute left-0 top-0">
                    <CardFace card={under} />
                  </div>
                ) : (
                  <div
                    className={`slot absolute left-0 top-0 flex cursor-pointer items-center justify-center text-2xl font-bold text-white/30 ${top ? "" : dropRing(target)}`}
                    onClick={() => onEmptyClick(target)}
                  >
                    A
                  </div>
                )}
                {top && (
                  <div
                    key={top.id}
                    data-card={top.id}
                    data-up="1"
                    className={`absolute left-0 top-0 cursor-pointer ${cardRing(src)} ${dropRing(target)} ${dragged(src)}`}
                    style={{ borderRadius: RADIUS, touchAction: "none" }}
                    onPointerDown={onPointerDown(src)}
                    onClick={() => onSourceClick(src)}
                  >
                    <CardFace card={top} />
                  </div>
                )}
              </div>
            );
          })}

          <div className="relative" style={{ height: "var(--ch)" }}>
            {wasteShown.length === 0 && <div className="slot" />}
            {wasteShown.map((card, i) => {
              const isTop = i === wasteShown.length - 1;
              const src: Source = { type: "waste" };
              const fan = Math.max(0, i - fanStart);
              return (
                <div
                  key={card.id}
                  data-card={card.id}
                  data-up="1"
                  className={`absolute top-0 ${isTop ? `cursor-pointer ${cardRing(src)} ${dragged(src)}` : "pointer-events-none"}`}
                  style={{ left: `calc(var(--cw) * ${fan * 0.42})`, borderRadius: RADIUS, touchAction: isTop ? "none" : undefined }}
                  onPointerDown={isTop ? onPointerDown(src) : undefined}
                  onClick={isTop ? () => onSourceClick(src) : undefined}
                  onDoubleClick={isTop ? () => onDoubleClick(src) : undefined}
                >
                  <CardFace card={card} />
                </div>
              );
            })}
          </div>

          <div />

          <button
            onClick={onStockClick}
            aria-label={view.stock.length ? `Stock, ${view.stock.length} cards` : "Recycle waste"}
            className="relative transition-transform duration-100 active:scale-95 motion-reduce:transition-none"
            data-stock
          >
            <div
              className={highlight?.kind === "draw" ? "motion-safe:animate-pulse ring-4 ring-fuchsia-400" : ""}
              style={{ borderRadius: RADIUS }}
            >
              {view.stock.length > 0 ? (
                <CardBack />
              ) : (
                <div className="slot flex items-center justify-center text-3xl text-white/50">{view.waste.length > 0 ? "↻" : ""}</div>
              )}
            </div>
            {view.stock.length > 0 && (
              <span className="absolute -bottom-5 left-0 right-0 text-center text-xs text-white/70">{view.stock.length}</span>
            )}
          </button>
        </div>

        <div className="mt-8 grid justify-between" style={{ gridTemplateColumns: "repeat(7, var(--cw))" }}>
          {view.tableau.map((pile, index) => {
            const target: Target = { type: "tableau", index };
            let offset = "0px";
            const positions = pile.map((card, i) => {
              const top = offset;
              offset = `calc(${offset} + ${card.faceUp ? "var(--fan-up)" : "var(--fan-down)"})`;
              return { card, top, i };
            });
            return (
              <div
                key={index}
                className="relative"
                data-drop={targetId(target)}
                style={{ minHeight: `calc(${offset} + var(--ch) * 1.2)` }}
              >
                {pile.length === 0 && (
                  <div
                    className={`slot flex cursor-pointer items-center justify-center text-2xl font-bold text-white/30 ${dropRing(target)}`}
                    onClick={() => onEmptyClick(target)}
                  >
                    K
                  </div>
                )}
                {positions.map(({ card, top, i }) => {
                  const src: Source = { type: "tableau", index, cardIndex: i };
                  const last = i === pile.length - 1;
                  return (
                    <div
                      key={card.id}
                      data-card={card.id}
                      data-up={card.faceUp ? "1" : "0"}
                      className={`absolute left-0 ${card.faceUp ? "cursor-pointer" : ""} ${cardRing(src)} ${last ? dropRing(target) : ""} ${dragged(src)}`}
                      style={{ top, borderRadius: RADIUS, touchAction: card.faceUp ? "none" : undefined }}
                      onPointerDown={card.faceUp ? onPointerDown(src) : undefined}
                      onClick={card.faceUp ? () => onSourceClick(src) : undefined}
                      onDoubleClick={card.faceUp && last ? () => onDoubleClick(src) : undefined}
                    >
                      {card.faceUp ? <CardFace card={card} /> : <CardBack />}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>

        {showOverlays && dealing && (
          <div role="status" className="anim-fade absolute inset-0 z-50 flex items-start justify-center rounded-xl bg-emerald-950/60 pt-24">
            <p className="rounded-lg bg-black/50 px-5 py-3 font-semibold">Shuffling a winnable deal…</p>
          </div>
        )}

        {showOverlays && !dealing && (won || gaveUp || playedElsewhere) && (
          <div className="absolute inset-0 z-50 flex items-start justify-center pt-24">
            <div className="anim-pop max-w-sm rounded-2xl bg-white/95 px-8 py-6 text-center text-slate-900 shadow-2xl">
              {won ? (
                <>
                  <h2 className="text-3xl font-extrabold text-emerald-700">{isDaily ? "Daily complete!" : "You won!"}</h2>
                  <p className="mt-2 text-slate-600">
                    Draw {game.drawMode} · {isDaily ? "Daily" : tierName(tier)} · {game.moves} moves · {formatTime(elapsed)}
                    {hints ? ` · ${plural(hints, "hint")}` : ""}
                  </p>
                  <p className="mt-1 text-sm font-semibold text-emerald-800">
                    {isDaily ? `Daily streak: ${plural(streak, "day")}` : nextGameText}
                  </p>
                </>
              ) : playedElsewhere && dailyDone ? (
                <>
                  <h2 className="text-2xl font-extrabold text-emerald-700">Already played today</h2>
                  <p className="mt-2 text-slate-600">
                    Draw {game.drawMode} daily:{" "}
                    {dailyDone.won ? `won in ${formatTime(dailyDone.durationSeconds)}, ${dailyDone.moves} moves` : "gave up"}.
                    Come back tomorrow for a new deal.
                  </p>
                </>
              ) : (
                <>
                  <h2 className="text-2xl font-extrabold text-slate-800">Game over</h2>
                  <p className="mt-2 text-slate-600">
                    Every deal here can be won. Watch the solution to see how this one could have been won.
                  </p>
                </>
              )}
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {!won && initial && (
                  <button
                    onClick={() => watchSolution(initial)}
                    className="rounded-lg bg-slate-800 px-5 py-2.5 font-semibold text-white transition duration-150 hover:bg-slate-900 active:scale-95 motion-reduce:transition-none"
                  >
                    Watch solution
                  </button>
                )}
                {!isDaily && (
                  <button
                    onClick={() => startNew(game.drawMode)}
                    className="rounded-lg bg-emerald-700 px-5 py-2.5 font-semibold text-white transition duration-150 hover:bg-emerald-800 active:scale-95 motion-reduce:transition-none"
                  >
                    {won ? "Play again" : "New game"}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {drag && (
        <div ref={ghostRef} className="pointer-events-none fixed z-50" style={{ left: drag.x, top: drag.y }} aria-hidden>
          {drag.cards.map((card, i) => (
            <div key={card.id} data-ghost={card.id} className="absolute left-0 drop-shadow-2xl" style={{ top: `calc(var(--fan-up) * ${i})` }}>
              <CardFace card={card} />
            </div>
          ))}
        </div>
      )}

      {today && (
        <DailyPanel
          today={today}
          daily={daily}
          loaded={dailyLoaded}
          signedIn={!!userId}
          onSaveName={saveDisplayName}
          activeMode={dailyMode(slot)}
          onPlay={(m) => openSlot(m === 1 ? "daily-1" : "daily-3")}
          disabled={dealing}
        />
      )}

      <label className="flex items-center gap-2 self-start text-sm text-white/80">
        <input
          type="checkbox"
          className="h-4 w-4 accent-amber-300"
          checked={motion}
          disabled={motionSetting.reduced}
          onChange={(e) => motionSetting.setAnimations(e.target.checked)}
        />
        Animate card moves
        {motionSetting.reduced && <span className="text-white/50">(off because your device asks for reduced motion)</span>}
      </label>

      {askPromotion && <PromotionDialog from={tier} onAnswer={answerPromotion} />}

      <StatsPanel stats={stats} signedIn={!!userId} mode={game.drawMode} />
    </main>
  );
}
