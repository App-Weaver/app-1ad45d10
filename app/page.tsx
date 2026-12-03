import Link from "next/link";
import { getCurrentUser } from "@/lib/auth/session";

export default async function Home() {
  const user = await getCurrentUser();
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-8 px-6 py-16 text-center text-white">
      <div className="flex gap-3 text-5xl drop-shadow-lg" aria-hidden>
        <span className="rounded-xl bg-white px-3 py-4 text-slate-900">A♠</span>
        <span className="rounded-xl bg-white px-3 py-4 text-red-600">K♥</span>
        <span className="rounded-xl bg-white px-3 py-4 text-red-600">Q♦</span>
        <span className="rounded-xl bg-white px-3 py-4 text-slate-900">J♣</span>
      </div>
      <div className="max-w-xl">
        <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl">Klondike Solitaire</h1>
        <p className="mt-4 text-lg text-white/80">
          The classic card game. Choose <strong>Draw 1</strong> for a relaxed game or <strong>Draw 3</strong> for a
          real challenge. Your wins, best times, and scores are saved to your account.
        </p>
      </div>
      {user ? (
        <Link href="/play" className="rounded-xl bg-amber-400 px-8 py-3 text-lg font-bold text-slate-900 shadow-lg hover:bg-amber-300">
          Play now
        </Link>
      ) : (
        <div className="flex flex-wrap justify-center gap-3">
          <Link href="/auth/sign-up" className="rounded-xl bg-amber-400 px-8 py-3 text-lg font-bold text-slate-900 shadow-lg hover:bg-amber-300">
            Create an account
          </Link>
          <Link href="/auth/sign-in" className="rounded-xl bg-white/15 px-8 py-3 text-lg font-semibold hover:bg-white/25">
            Sign in
          </Link>
        </div>
      )}
    </main>
  );
}
