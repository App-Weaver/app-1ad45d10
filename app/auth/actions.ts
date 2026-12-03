"use server";

import { redirect } from "next/navigation";
import { getAuth } from "@/lib/auth/server";

export interface AuthFormState {
  error?: string;
  email?: string;
  name?: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function field(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function messageFrom(error: unknown, fallback: string): string {
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string" && error.message) {
    return error.message;
  }
  return fallback;
}

export async function signUpAction(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const name = field(formData, "name");
  const email = field(formData, "email").toLowerCase();
  const password = typeof formData.get("password") === "string" ? (formData.get("password") as string) : "";

  if (!name) return { error: "Please enter your name.", email, name };
  if (!EMAIL_RE.test(email)) return { error: "Please enter a valid email address.", email, name };
  if (password.length < 8) return { error: "Password must be at least 8 characters.", email, name };

  try {
    const { error } = await getAuth().signUp.email({ name, email, password });
    if (error) return { error: messageFrom(error, "Could not create your account."), email, name };
  } catch (error) {
    console.error("Sign-up failed", error);
    return { error: "Could not create your account. Please try again.", email, name };
  }
  redirect("/play");
}

export async function signInAction(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const email = field(formData, "email").toLowerCase();
  const password = typeof formData.get("password") === "string" ? (formData.get("password") as string) : "";

  if (!EMAIL_RE.test(email) || !password) return { error: "Enter your email and password.", email };

  try {
    const { error } = await getAuth().signIn.email({ email, password });
    if (error) return { error: messageFrom(error, "Invalid email or password."), email };
  } catch (error) {
    console.error("Sign-in failed", error);
    return { error: "Could not sign you in. Please try again.", email };
  }
  redirect("/play");
}

export async function signOutAction(): Promise<void> {
  try {
    await getAuth().signOut();
  } catch (error) {
    console.error("Sign-out failed", error);
  }
  redirect("/");
}
