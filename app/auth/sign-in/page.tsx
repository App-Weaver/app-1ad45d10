import type { Metadata } from "next";
import { redirect } from "next/navigation";
import AuthForm from "@/components/AuthForm";
import { getCurrentUser } from "@/lib/auth/session";
import { signInAction } from "../actions";

export const metadata: Metadata = { title: "Sign in · Solitaire" };

export default async function SignInPage() {
  if (await getCurrentUser()) redirect("/play");
  return (
    <main className="flex flex-1 items-center justify-center p-6">
      <AuthForm mode="sign-in" action={signInAction} />
    </main>
  );
}
