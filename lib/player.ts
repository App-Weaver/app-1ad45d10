import "server-only";
import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { getCurrentUser, type SessionUser } from "./auth/session";

const COOKIE = "solitaire_player";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface Player {
  /** Account id for signed-in players, `guest:<uuid>` from an httpOnly cookie otherwise. */
  id: string;
  user: SessionUser | null;
}

/**
 * Identifies the current player. Guests get a random id in an httpOnly cookie
 * (only created when `create` is set, which requires a Server Function).
 */
export async function getPlayer(create: boolean): Promise<Player | null> {
  const user = await getCurrentUser();
  if (user) return { id: user.id, user };
  const store = await cookies();
  let guestId = store.get(COOKIE)?.value;
  if (!guestId || !UUID.test(guestId)) {
    if (!create) return null;
    guestId = randomUUID();
    store.set(COOKIE, guestId, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 400 * 24 * 3600,
    });
  }
  return { id: `guest:${guestId}`, user: null };
}

export const DISPLAY_NAME_MIN = 2;
export const DISPLAY_NAME_MAX = 24;

export function cleanDisplayName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = raw
    .normalize("NFKC")
    .replace(/\p{C}/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  return name.length >= DISPLAY_NAME_MIN && name.length <= DISPLAY_NAME_MAX ? name : null;
}
