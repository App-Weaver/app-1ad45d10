import "server-only";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getAuth } from "./server";

export interface SessionUser {
  id: string;
  email: string;
  name: string;
}

export async function getCurrentUser(): Promise<SessionUser | null> {
  await connection();
  try {
    const { data } = await getAuth().getSession();
    const user = data?.user;
    if (!user?.id) return null;
    return { id: user.id, email: user.email ?? "", name: user.name ?? "" };
  } catch (error) {
    console.error("Failed to verify session", error);
    return null;
  }
}

export async function requireUser(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/auth/sign-in");
  return user;
}
