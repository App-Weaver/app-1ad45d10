"use client";

import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import { recordGameAction } from "@/app/play/actions";
import { dealGame } from "@/lib/dealer";
import { DEFAULT_TIER, MAX_TIER, TIERS, clampTier, nextTier, tierName } from "@/lib/difficulty";
import { getLocalStats, recordLocalGame } from "@/lib/localStats";
import type { UserStats } from "@/lib/stats";
import {
  RANK_LABEL,
  SUIT_SYMBOL,
  autoCompleteStep,
  autoMoveAnywhere,
  autoMoveToFoundation,
  canAutoComplete,
  draw,
  getMovableCards,
  isGameState,
  isRed,
  isWon,
  move,
  sameSource,
  type Card,
  type DrawMode,
  type GameState,
  type Source,
  type Target,
} from "@/lib/solitaire";

interface Props {
  userId: string | null;
  initialStats: UserStats | null;
}

interface Saved {
  game: GameState;
  elapsed: number;
  recorded: boolean;
}

const MAX_HISTORY = 300;

function withNextTier(stats: UserStats | null, mode: DrawMode, tier: number): UserStats | null {
  if (!stats) return stats;
  const key = String(mode) as "1" | "3";
  return { ...stats, modes: { ...stats.modes, [key]: { ...stats.modes[key], nextTier: tier } } };
}

function TierMeter({ tier }: { tier: number }) {
  return (
    <div className="flex items-center gap-2 text-sm" aria-label={`Difficulty: ${tierName(tier)}, level ${tier} of ${MAX_TIER}`}>
      <span className="text-white/60">Difficulty</span>
      <span className="flex gap-0.5" aria-hidden>
        {TIERS.map((_, i) => (
          <span key={i} className={`h-3 w-1.5 rounded-sm ${i < tier ? "bg-amber-300" : "bg-white/20"}`} />
        ))}
      </span>
      <strong>{tierName(tier)}</strong>
    </div>
  );
}

function formatTime(total: number): string {
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function CardFace({ card }: { card: Card }) {
  const red = isRed(card.suit);
  const label = `${RANK_LABEL[card.rank]}${SUIT_SYMBOL[card.suit]}`;
  return (
    <div
      className={`card relative flex flex-col border border-slate-300 bg-white shadow-md ${red ? "text-red-600" : "text-slate-900"}`}
      aria-label={label}
    >
      <div
        className="absolute left-[6%] top-[2%] flex items-baseline gap-[2%] font-bold leading-none tracking-tight"
        style={{ fontSize: "calc(var(--cw) * 0.36)" }}
      >
        <span>{RANK_LABEL[card.rank]}</span>
        <span style={{ fontSize: "calc(var(--cw) * 0.24)" }}>{SUIT_SYMBOL[card.suit]}</span>
      </div>
      <div
        className="absolute bottom-[2%] right-[6%] rotate-180 font-bold leading-none tracking-tight"
        style={{ fontSize: "calc(var(--cw) * 0.36)" }}
      >
        {RANK_LABEL[card.rank]}
      </div>
      <div className="m-auto leading-none" style={{ fontSize: "calc(var(--cw) * 0.3)" }}>
        {SUIT_SYMBOL[card.suit]}
      </div>
    </div>
  );
}

function CardBack() {
  return <div className="card card-back shadow-md" aria-label="Face-down card" />;
}

export default function Solitaire({ userId, initialStats }: Props) {
  const storageKey = `solitaire:v1:${userId ?? "guest"}`;
  const [game, setGame] = useState<GameState | null>(null);
  const [history, setHistory] = useState<GameState[]>([]);
  const [elapsed, setElapsed] = useState(0);
  const [recorded, setRecorded] = useState(false);
  const [selected, setSelected] = useState<Source | null>(null);
  const [stats, setStats] = useState<UserStats | null>(initialStats);
  const [notice, setNotice] = useState<string | null>(null);
  const [autoRunning, setAutoRunning] = useState(false);
  const [tierChange, setTierChange] = useState<{ from: number; to: number } | null>(null);
  const [dealing, setDealing] = useState(false);
  const dealId = useRef(0);
  const dragSrc = useRef<Source | null>(null);

  useEffect(() => {
    let restored: Saved | null = null;
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as Saved;
        if (isGameState(parsed?.game)) restored = parsed;
      }
    } catch {
      restored = null;
    }
    const initial = userId ? initialStats : getLocalStats();
    // Hydrate from browser-only storage after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!userId) setStats(initial);
    if (restored) {
      setGame({ ...restored.game, tier: clampTier(restored.game.tier) });
      setElapsed(restored.elapsed ?? 0);
      setRecorded(restored.recorded ?? false);
      return;
    }
    const id = ++dealId.current;
    void dealGame(1, initial?.modes["1"].nextTier ?? DEFAULT_TIER).then((g) => {
      if (id !== dealId.current) return;
      setGame(g);
      setElapsed(0);
      setRecorded(false);
    });
  }, [storageKey, userId, initialStats]);

  useEffect(() => {
    if (!game) return;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify({ game, elapsed, recorded } satisfies Saved));
    } catch {
      /* storage unavailable */
    }
  }, [game, elapsed, recorded, storageKey]);

  const won = game ? isWon(game) : false;
  const running = !!game && game.moves > 0 && !won && !dealing;

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") setElapsed((e) => e + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [running]);

  const record = useCallback(
    async (g: GameState, didWin: boolean, seconds: number) => {
      const input = {
        drawMode: g.drawMode,
        won: didWin,
        moves: g.moves,
        durationSeconds: seconds,
        score: g.score,
        tier: clampTier(g.tier),
      };
      if (!userId) {
        setStats(recordLocalGame(input));
        return;
      }
      setStats((s) => withNextTier(s, g.drawMode, nextTier(input.tier, didWin)));
      const result = await recordGameAction(input);
      if (result.ok) setStats(result.stats);
      else setNotice(result.error);
    },
    [userId],
  );

  useEffect(() => {
    if (game && won && !recorded) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setRecorded(true);
      setAutoRunning(false);
      void record(game, true, elapsed);
    }
  }, [game, won, recorded, elapsed, record]);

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
      const abandoning = !!game && game.moves > 0 && !recorded && !isWon(game);
      if (abandoning) {
        setRecorded(true);
        void record(game, false, elapsed);
      }
      let tier = stats?.modes[String(mode) as "1" | "3"].nextTier ?? DEFAULT_TIER;
      if (game && game.drawMode === mode) {
        const current = clampTier(game.tier);
        tier = isWon(game) ? nextTier(current, true) : abandoning ? nextTier(current, false) : current;
        setTierChange(tier !== current ? { from: current, to: tier } : null);
      } else {
        setTierChange(null);
      }
      setSelected(null);
      setAutoRunning(false);
      setDealing(true);
      const id = ++dealId.current;
      void dealGame(mode, tier).then((g) => {
        if (id !== dealId.current) return;
        setGame(g);
        setHistory([]);
        setElapsed(0);
        setRecorded(false);
        setNotice(null);
        setDealing(false);
      });
    },
    [game, recorded, elapsed, record, stats],
  );

  const changeMode = (mode: DrawMode) => {
    if (!game || dealing || mode === game.drawMode) return;
    if (game.moves > 0 && !won && !window.confirm("Switching modes starts a new game. The current game counts as a loss and your next Draw " + game.drawMode + " deal will be easier. Continue?")) {
      return;
    }
    startNew(mode);
  };

  const onNewGame = () => {
    if (!game || dealing) return;
    if (game.moves > 0 && !won && !window.confirm("Start a new game? The current game counts as a loss and the next deal will be easier.")) return;
    startNew(game.drawMode);
  };

  const undo = () => {
    if (won || dealing || history.length === 0) return;
    setGame(history[history.length - 1]);
    setHistory((h) => h.slice(0, -1));
    setSelected(null);
  };

  useEffect(() => {
    if (!autoRunning || !game) return;
    const id = window.setTimeout(() => {
      const next = autoCompleteStep(game);
      if (next) setGame(next);
      else setAutoRunning(false);
    }, 90);
    return () => window.clearTimeout(id);
  }, [autoRunning, game]);

  if (!game) {
    return <div className="flex flex-1 items-center justify-center text-white/80">Shuffling a winnable deal…</div>;
  }

  const targetOf = (src: Source): Target | null =>
    src.type === "waste" ? null : { type: src.type, index: src.index };

  const tryMoveTo = (target: Target) => {
    if (!selected) return false;
    return apply(move(game, selected, target));
  };

  const onSourceClick = (src: Source) => {
    if (autoRunning || won || dealing) return;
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
    if (autoRunning || won || dealing) return;
    if (selected) tryMoveTo(target);
  };

  const onDoubleClick = (src: Source) => {
    if (autoRunning || won || dealing) return;
    if (!apply(autoMoveToFoundation(game, src))) apply(autoMoveAnywhere(game, src));
  };

  const onStockClick = () => {
    if (autoRunning || won || dealing) return;
    apply(draw(game));
  };

  const onDragStart = (src: Source) => (e: DragEvent) => {
    if (autoRunning || won || dealing || !getMovableCards(game, src)) {
      e.preventDefault();
      return;
    }
    dragSrc.current = src;
    setSelected(src);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", "card");
  };

  const dropProps = (target: Target) => ({
    onDragOver: (e: DragEvent) => {
      if (dragSrc.current) e.preventDefault();
    },
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      const src = dragSrc.current;
      dragSrc.current = null;
      if (src) apply(move(game, src, target));
    },
  });

  const onDragEnd = () => {
    dragSrc.current = null;
  };

  const isSelected = (src: Source) => {
    if (!selected) return false;
    if (selected.type === "tableau" && src.type === "tableau") {
      return selected.index === src.index && src.cardIndex >= selected.cardIndex;
    }
    return sameSource(selected, src);
  };

  const wasteShown = game.drawMode === 3 ? game.waste.slice(-3) : game.waste.slice(-1);
  const wasteStart = game.waste.length - wasteShown.length;
  const modeStats = stats?.modes[String(game.drawMode) as "1" | "3"];
  const tier = clampTier(game.tier);
  const tierAfterWin = nextTier(tier, true);

  return (
    <main className="board mx-auto flex w-full max-w-[760px] flex-1 flex-col gap-4 px-2 py-4 sm:px-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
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
        </div>
        <div className="flex gap-2 text-sm font-semibold">
          {canAutoComplete(game) && !autoRunning && (
            <button onClick={() => setAutoRunning(true)} className="rounded-md bg-amber-400 px-3 py-1.5 text-slate-900 hover:bg-amber-300">
              Auto-complete
            </button>
          )}
          <button
            onClick={undo}
            disabled={history.length === 0 || won || autoRunning || dealing}
            className="rounded-md bg-white/15 px-3 py-1.5 hover:bg-white/25 disabled:opacity-40"
          >
            Undo
          </button>
          <button
            onClick={onNewGame}
            disabled={dealing}
            className="rounded-md bg-white px-3 py-1.5 text-emerald-800 hover:bg-white/90 disabled:opacity-60"
          >
            New game
          </button>
        </div>
      </div>

      <div className="-mt-2 flex flex-wrap items-center justify-between gap-2">
        <TierMeter tier={tier} />
        {tierChange && game.moves === 0 && (
          <p role="status" className="text-sm text-amber-200">
            {tierChange.to > tierChange.from
              ? `Nice win! Difficulty up to ${tierName(tierChange.to)}.`
              : `Difficulty eased to ${tierName(tierChange.to)}.`}
          </p>
        )}
      </div>

      {notice && (
        <p role="status" className="rounded-md bg-red-600/80 px-3 py-2 text-sm">
          {notice}
        </p>
      )}

      <div className="relative">
        <div className="grid justify-between" style={{ gridTemplateColumns: "repeat(7, var(--cw))" }}>
          {game.foundations.map((pile, index) => {
            const target: Target = { type: "foundation", index };
            const src: Source = { type: "foundation", index };
            const top = pile[pile.length - 1];
            return (
              <div key={index} className="relative" {...dropProps(target)}>
                {top ? (
                  <div
                    className={`cursor-pointer ${isSelected(src) ? "rounded-[inherit] ring-4 ring-amber-300" : ""}`}
                    style={{ borderRadius: "calc(var(--cw) * 0.09)" }}
                    draggable
                    onDragStart={onDragStart(src)}
                    onDragEnd={onDragEnd}
                    onClick={() => onSourceClick(src)}
                  >
                    <CardFace card={top} />
                  </div>
                ) : (
                  <div
                    className="slot flex cursor-pointer items-center justify-center text-2xl font-bold text-white/30"
                    onClick={() => onEmptyClick(target)}
                  >
                    A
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
              return (
                <div
                  key={card.id}
                  className={`absolute top-0 ${isTop ? "cursor-pointer" : "pointer-events-none"} ${isTop && isSelected(src) ? "rounded-[inherit] ring-4 ring-amber-300" : ""}`}
                  style={{ left: `calc(var(--cw) * ${i * 0.42})`, borderRadius: "calc(var(--cw) * 0.09)" }}
                  draggable={isTop}
                  onDragStart={isTop ? onDragStart(src) : undefined}
                  onDragEnd={onDragEnd}
                  onClick={isTop ? () => onSourceClick(src) : undefined}
                  onDoubleClick={isTop ? () => onDoubleClick(src) : undefined}
                  data-index={wasteStart + i}
                >
                  <CardFace card={card} />
                </div>
              );
            })}
          </div>

          <div />

          <button
            onClick={onStockClick}
            aria-label={game.stock.length ? `Stock, ${game.stock.length} cards` : "Recycle waste"}
            className="relative"
          >
            {game.stock.length > 0 ? (
              <>
                <CardBack />
                <span className="absolute -bottom-5 left-0 right-0 text-center text-xs text-white/70">{game.stock.length}</span>
              </>
            ) : (
              <div className="slot flex items-center justify-center text-3xl text-white/50">
                {game.waste.length > 0 ? "↻" : ""}
              </div>
            )}
          </button>
        </div>

        <div className="mt-8 grid justify-between" style={{ gridTemplateColumns: "repeat(7, var(--cw))" }}>
          {game.tableau.map((pile, index) => {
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
                style={{ minHeight: `calc(${offset} + var(--ch) * 1.2)` }}
                {...dropProps(target)}
              >
                {pile.length === 0 && (
                  <div className="slot flex cursor-pointer items-center justify-center text-2xl font-bold text-white/30" onClick={() => onEmptyClick(target)}>
                    K
                  </div>
                )}
                {positions.map(({ card, top, i }) => {
                  const src: Source = { type: "tableau", index, cardIndex: i };
                  return (
                    <div
                      key={card.id}
                      className={`absolute left-0 ${card.faceUp ? "cursor-pointer" : ""} ${isSelected(src) ? "ring-4 ring-amber-300" : ""}`}
                      style={{ top, borderRadius: "calc(var(--cw) * 0.09)" }}
                      draggable={card.faceUp}
                      onDragStart={card.faceUp ? onDragStart(src) : undefined}
                      onDragEnd={onDragEnd}
                      onClick={card.faceUp ? () => onSourceClick(src) : undefined}
                      onDoubleClick={card.faceUp && i === pile.length - 1 ? () => onDoubleClick(src) : undefined}
                    >
                      {card.faceUp ? <CardFace card={card} /> : <CardBack />}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>

        {dealing && (
          <div role="status" className="absolute inset-0 flex items-start justify-center rounded-xl bg-emerald-950/60 pt-24">
            <p className="rounded-lg bg-black/50 px-5 py-3 font-semibold">Shuffling a winnable deal…</p>
          </div>
        )}

        {won && !dealing && (
          <div className="absolute inset-0 flex items-start justify-center pt-24">
            <div className="rounded-2xl bg-white/95 px-8 py-6 text-center text-slate-900 shadow-2xl">
              <h2 className="text-3xl font-extrabold text-emerald-700">You won!</h2>
              <p className="mt-2 text-slate-600">
                Draw {game.drawMode} · {tierName(tier)} · {game.moves} moves · {formatTime(elapsed)} · {game.score} points
              </p>
              <p className="mt-1 text-sm font-semibold text-emerald-800">
                {tierAfterWin > tier
                  ? `Next game: ${tierName(tierAfterWin)} (harder)`
                  : `You're at the top difficulty: ${tierName(tier)}`}
              </p>
              <button
                onClick={() => startNew(game.drawMode)}
                className="mt-4 rounded-lg bg-emerald-700 px-6 py-2.5 font-semibold text-white hover:bg-emerald-800"
              >
                Play again
              </button>
            </div>
          </div>
        )}
      </div>

      <section className="mt-auto rounded-xl bg-black/25 p-4 text-sm">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold">Your stats</h2>
          <span className="text-xs text-white/60">
            {userId ? "Saved to your account" : "Saved in this browser"}
          </span>
        </div>
        {stats ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <table className="w-full text-left tabular-nums">
              <thead className="text-white/60">
                <tr>
                  <th className="font-medium">Mode</th>
                  <th className="font-medium">Played</th>
                  <th className="font-medium">Won</th>
                  <th className="font-medium">Win %</th>
                  <th className="font-medium">Best time</th>
                  <th className="font-medium">Best score</th>
                </tr>
              </thead>
              <tbody>
                {(["1", "3"] as const).map((k) => {
                  const s = stats.modes[k];
                  return (
                    <tr key={k} className={modeStats?.drawMode === s.drawMode ? "font-semibold" : "text-white/80"}>
                      <td>Draw {k}</td>
                      <td>{s.played}</td>
                      <td>{s.wins}</td>
                      <td>{s.played ? Math.round((s.wins / s.played) * 100) : 0}%</td>
                      <td>{s.bestTime === null ? "—" : formatTime(s.bestTime)}</td>
                      <td>{s.bestScore ?? "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div>
              <h3 className="mb-1 text-white/60">Recent games</h3>
              {stats.recent.length === 0 ? (
                <p className="text-white/60">No games finished yet.</p>
              ) : (
                <ul className="space-y-0.5 tabular-nums">
                  {stats.recent.map((g) => (
                    <li key={g.id} className="flex justify-between gap-2">
                      <span className={g.won ? "text-amber-300" : "text-white/70"}>{g.won ? "Won" : "Lost"}</span>
                      <span>Draw {g.drawMode}</span>
                      <span className="text-white/70">{g.tier === null ? "—" : tierName(g.tier)}</span>
                      <span>{g.moves} moves</span>
                      <span>{formatTime(g.durationSeconds)}</span>
                      <span>{g.score} pts</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : (
          <p className="text-white/60">Stats are unavailable right now.</p>
        )}
        <p className="mt-3 text-xs text-white/50">
          Win to move up a difficulty level, lose to move down. There are {MAX_TIER} levels per draw mode, from{" "}
          {TIERS[0]} to {TIERS[MAX_TIER - 1]}.
          <br />
          Tip: click a card then a destination, drag and drop, or double-click to send a card to the foundation.
        </p>
      </section>
    </main>
  );
}
