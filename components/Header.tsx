import Link from "next/link";
import { signOutAction } from "@/app/auth/actions";
import { getCurrentUser } from "@/lib/auth/session";

export default async function Header() {
  const user = await getCurrentUser();
  return (
    <header className="flex items-center justify-between gap-4 bg-black/25 px-4 py-3 text-white backdrop-blur sm:px-6">
      <Link href="/" className="flex items-center gap-2 text-lg font-bold tracking-tight">
        <span aria-hidden className="text-2xl">♠</span> Solitaire
      </Link>
      <nav className="flex items-center gap-3 text-sm">
        {user ? (
          <>
            <Link href="/play" className="rounded-md px-3 py-1.5 font-medium hover:bg-white/10">
              Play
            </Link>
            <span className="hidden text-white/70 sm:inline">{user.name || user.email}</span>
            <form action={signOutAction}>
              <button type="submit" className="rounded-md bg-white/15 px-3 py-1.5 font-medium hover:bg-white/25">
                Sign out
              </button>
            </form>
          </>
        ) : (
          <>
            <Link href="/auth/sign-in" className="rounded-md px-3 py-1.5 font-medium hover:bg-white/10">
              Sign in
            </Link>
            <Link href="/auth/sign-up" className="rounded-md bg-white px-3 py-1.5 font-semibold text-emerald-800 hover:bg-white/90">
              Sign up
            </Link>
          </>
        )}
      </nav>
    </header>
  );
}
