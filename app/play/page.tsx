import type { Metadata } from "next";
import Solitaire from "@/components/Solitaire";
import { getCurrentUser } from "@/lib/auth/session";
import { getUserStats, type UserStats } from "@/lib/stats";

export const metadata: Metadata = { title: "Play · Solitaire" };

export default async function PlayPage() {
  const user = await getCurrentUser();
  let stats: UserStats | null = null;
  if (user) {
    try {
      stats = await getUserStats(user.id);
    } catch (error) {
      console.error("Failed to load stats", error);
    }
  }
  return <Solitaire key={user?.id ?? "guest"} userId={user?.id ?? null} initialStats={stats} />;
}
