import type { Metadata } from "next";
import { redirect } from "next/navigation";
import AuthForm from "@/components/AuthForm";
import { getCurrentUser } from "@/lib/auth/session";
import { signUpAction } from "../actions";

export const metadata: Metadata = { title: "Sign up · Solitaire" };

export default async function SignUpPage() {
  if (await getCurrentUser()) redirect("/play");
  return (
    <main className="flex flex-1 items-center justify-center p-6">
      <AuthForm mode="sign-up" action={signUpAction} />
    </main>
  );
}
