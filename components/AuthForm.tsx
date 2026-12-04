"use client";

import Link from "next/link";
import { useActionState } from "react";
import type { AuthFormState } from "@/app/auth/actions";
import GoogleButton from "./GoogleButton";

interface Props {
  mode: "sign-in" | "sign-up";
  action: (prev: AuthFormState, formData: FormData) => Promise<AuthFormState>;
}

export default function AuthForm({ mode, action }: Props) {
  const [state, formAction, pending] = useActionState(action, {});
  const isSignUp = mode === "sign-up";

  return (
    <div className="w-full max-w-sm rounded-2xl bg-white/95 p-8 text-slate-900 shadow-2xl">
      <h1 className="mb-1 text-2xl font-bold">{isSignUp ? "Create your account" : "Welcome back"}</h1>
      <p className="mb-6 text-sm text-slate-600">
        {isSignUp ? "Sign up to save your stats to your account." : "Sign in to save your stats to your account."}
      </p>
      <GoogleButton />
      <div className="my-5 flex items-center gap-3 text-xs uppercase tracking-wide text-slate-400">
        <span className="h-px flex-1 bg-slate-200" />
        or
        <span className="h-px flex-1 bg-slate-200" />
      </div>
      <form action={formAction} className="flex flex-col gap-4">
        {isSignUp && (
          <label className="flex flex-col gap-1 text-sm font-medium">
            Name
            <input
              name="name"
              type="text"
              autoComplete="name"
              required
              defaultValue={state.name}
              className="rounded-lg border border-slate-300 px-3 py-2 font-normal outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/30"
            />
          </label>
        )}
        <label className="flex flex-col gap-1 text-sm font-medium">
          Email
          <input
            name="email"
            type="email"
            autoComplete="email"
            required
            defaultValue={state.email}
            className="rounded-lg border border-slate-300 px-3 py-2 font-normal outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/30"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Password
          <input
            name="password"
            type="password"
            autoComplete={isSignUp ? "new-password" : "current-password"}
            required
            minLength={isSignUp ? 8 : undefined}
            className="rounded-lg border border-slate-300 px-3 py-2 font-normal outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/30"
          />
        </label>
        {state.error && (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {state.error}
          </p>
        )}
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg bg-emerald-700 px-4 py-2.5 font-semibold text-white transition hover:bg-emerald-800 disabled:opacity-60"
        >
          {pending ? "Please wait…" : isSignUp ? "Sign up" : "Sign in"}
        </button>
      </form>
      <p className="mt-6 text-center text-sm text-slate-600">
        {isSignUp ? "Already have an account? " : "New here? "}
        <Link
          href={isSignUp ? "/auth/sign-in" : "/auth/sign-up"}
          className="font-semibold text-emerald-700 hover:underline"
        >
          {isSignUp ? "Sign in" : "Create an account"}
        </Link>
      </p>
      <p className="mt-2 text-center text-sm">
        <Link href="/play" className="text-slate-500 hover:text-slate-700 hover:underline">
          Continue as guest
        </Link>
      </p>
    </div>
  );
}
