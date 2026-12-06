"use client";

import { useState, type FormEvent } from "react";
import { dailyStreak, formatDay, type DailyInfo, type DailyResult } from "@/lib/dailyShared";
import type { DrawMode } from "@/lib/solitaire";
import { formatTime } from "./Cards";

interface Props {
  today: string;
  daily: DailyInfo | null;
  loaded: boolean;
  signedIn: boolean;
  /** Resolves to an error message, or null on success. */
  onSaveName: (name: string) => Promise<string | null>;
  activeMode: DrawMode | null;
  onPlay: (mode: DrawMode) => void;
  disabled: boolean;
}

function summary(r: DailyResult): string {
  if (!r.won) return "Gave up";
  const hints = r.hints ? ` · ${r.hints} hint${r.hints === 1 ? "" : "s"}` : "";
  return `Won in ${formatTime(r.durationSeconds)} · ${r.moves} moves${hints}`;
}

function NameForm({ current, signedIn, onSave }: { current: string | null; signedIn: boolean; onSave: Props["onSaveName"] }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(current ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (current && !editing) {
    return (
      <p className="text-white/80">
        On the leaderboard as <strong className="text-white">{current}</strong>{" "}
        <button
          onClick={() => {
            setName(current);
            setEditing(true);
          }}
          className="ml-1 text-xs font-semibold text-white underline"
        >
          Change
        </button>
      </p>
    );
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const message = await onSave(name);
    setSaving(false);
    setError(message);
    if (!message) setEditing(false);
  };

  return (
    <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
      <label htmlFor="display-name" className="w-full text-white/80">
        {current ? "Change your display name:" : "Enter a display name to put your daily results on the leaderboard."}
      </label>
      <input
        id="display-name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        minLength={2}
        maxLength={24}
        required
        placeholder="Display name"
        autoComplete="nickname"
        className="min-w-0 flex-1 rounded-md bg-white px-3 py-1.5 text-slate-900 placeholder:text-slate-400"
      />
      <button
        type="submit"
        disabled={saving}
        className="rounded-md bg-amber-300 px-3 py-1.5 font-semibold text-slate-900 hover:bg-amber-200 disabled:opacity-50"
      >
        {saving ? "Saving…" : current ? "Save" : "Join leaderboard"}
      </button>
      {current && (
        <button type="button" onClick={() => setEditing(false)} className="text-xs text-white/70 underline">
          Cancel
        </button>
      )}
      {error && (
        <p role="alert" className="w-full text-xs text-red-200">
          {error}
        </p>
      )}
      {!current && !signedIn && <p className="w-full text-xs text-white/50">No account needed. Your name is remembered in this browser.</p>}
    </form>
  );
}

export default function DailyPanel({ today, daily, loaded, signedIn, onSaveName, activeMode, onPlay, disabled }: Props) {
  const results = daily?.results ?? [];
  const streak = dailyStreak(results, today);
  const boardMode: DrawMode = activeMode ?? 1;
  const board = daily?.leaderboard?.[String(boardMode) as "1" | "3"] ?? [];

  return (
    <section aria-labelledby="daily-heading" className="rounded-xl bg-black/25 p-4 text-sm">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="daily-heading" className="font-semibold">
          Daily challenge <span className="font-normal text-white/60">· {formatDay(today)}</span>
        </h2>
        <span className="text-white/80">
          Streak: <strong className="text-amber-300">{streak}</strong> day{streak === 1 ? "" : "s"}
        </span>
      </div>
      <p className="mb-3 text-xs text-white/60">
        Everyone gets the same winnable deal each day. A new one starts at midnight your time. You get one try per draw mode.
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        {([1, 3] as DrawMode[]).map((m) => {
          const r = results.find((x) => x.day === today && x.drawMode === m);
          const active = activeMode === m;
          return (
            <div key={m} className={`flex items-center justify-between gap-2 rounded-lg px-3 py-2 ${active ? "bg-white/15" : "bg-black/20"}`}>
              <div>
                <div className="font-semibold">Draw {m}</div>
                <div className={r?.won ? "text-amber-300" : "text-white/60"}>{r ? summary(r) : "Not played yet"}</div>
              </div>
              <button
                onClick={() => onPlay(m)}
                disabled={disabled || active}
                className="rounded-md bg-white px-3 py-1.5 font-semibold text-emerald-800 hover:bg-white/90 disabled:opacity-50"
              >
                {active ? "Open" : r ? "View" : "Play"}
              </button>
            </div>
          );
        })}
      </div>

      <div className="mt-4">
        <h3 className="mb-1 text-white/60">Today&apos;s leaderboard · Draw {boardMode}</h3>
        <div className="mb-3">
          {loaded ? (
            <NameForm key={daily?.displayName ?? ""} current={daily?.displayName ?? null} signedIn={signedIn} onSave={onSaveName} />
          ) : null}
        </div>
        {!loaded ? (
          <p className="text-white/60">Loading the leaderboard…</p>
        ) : !daily?.leaderboard ? (
          <p className="text-white/60">The leaderboard is unavailable right now.</p>
        ) : board.length === 0 ? (
          <p className="text-white/60">No wins yet today. Be the first!</p>
        ) : (
          <table className="w-full text-left tabular-nums">
            <thead className="text-white/60">
              <tr>
                <th className="font-medium">#</th>
                <th className="font-medium">Player</th>
                <th className="font-medium">Time</th>
                <th className="font-medium">Moves</th>
                <th className="font-medium">Hints</th>
              </tr>
            </thead>
            <tbody>
              {board.map((row) => (
                <tr key={`${row.rank}-${row.name}`} className={row.you ? "font-semibold text-amber-300" : ""}>
                  <td>{row.rank}</td>
                  <td>
                    {row.name}
                    {row.you ? " (you)" : ""}
                  </td>
                  <td>{formatTime(row.durationSeconds)}</td>
                  <td>{row.moves}</td>
                  <td>{row.hints}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
