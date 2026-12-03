import type { Metadata } from "next";
import Solitaire from "@/components/Solitaire";
import { requireUser } from "@/lib/auth/session";
import { getUserStats, type UserStats } from "@/lib/stats";

export const metadata: Metadata = { title: "Play · Solitaire" };

export default async function PlayPage() {
  const user = await requireUser();
  let stats: UserStats | null = null;
  try {
    stats = await getUserStats(user.id);
  } catch (error) {
    console.error("Failed to load stats", error);
  }
  return <Solitaire userId={user.id} initialStats={stats} />;
}
