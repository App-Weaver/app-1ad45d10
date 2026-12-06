import type { DrawMode } from "@/lib/solitaire";
import { MAX_TIER, TIERS, tierName } from "@/lib/difficulty";
import type { UserStats } from "@/lib/stats";
import { formatTime } from "./Cards";

export default function StatsPanel({ stats, signedIn, mode }: { stats: UserStats | null; signedIn: boolean; mode: DrawMode }) {
  return (
    <section className="rounded-xl bg-black/25 p-4 text-sm">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold">Your stats</h2>
        <span className="text-xs text-white/60">{signedIn ? "Saved to your account" : "Saved in this browser"}</span>
      </div>
      {stats ? (
        <div className="grid gap-4">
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
                  <tr key={k} className={mode === s.drawMode ? "font-semibold" : "text-white/80"}>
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
              <table className="w-full text-left text-xs tabular-nums sm:text-sm">
                <thead className="text-white/60">
                  <tr>
                    <th className="font-medium">Result</th>
                    <th className="font-medium">Mode</th>
                    <th className="font-medium">Level</th>
                    <th className="font-medium">Moves</th>
                    <th className="font-medium">Time</th>
                    <th className="font-medium">Score</th>
                    <th className="font-medium">Hints</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.recent.map((g) => (
                    <tr key={g.id}>
                      <td className={g.won ? "text-amber-300" : "text-white/70"}>{g.won ? "Won" : "Lost"}</td>
                      <td>Draw {g.drawMode}</td>
                      <td className="text-white/70">{g.tier === null ? "—" : tierName(g.tier)}</td>
                      <td>{g.moves}</td>
                      <td>{formatTime(g.durationSeconds)}</td>
                      <td>{g.score}</td>
                      <td>{g.hints}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      ) : (
        <p className="text-white/60">Stats are unavailable right now.</p>
      )}
      <p className="mt-3 text-xs text-white/50">
        Win to move up a difficulty level, lose to move down. There are {MAX_TIER} levels per draw mode, from {TIERS[0]} to{" "}
        {TIERS[MAX_TIER - 1]}.
        <br />
        Tip: drag cards (works with touch too), tap a card then a destination, or double-tap to send a card to the foundation.
      </p>
    </section>
  );
}
