import { and, eq, sql } from "drizzle-orm";
import type { Request, Response, NextFunction } from "express";
import { db } from "../../db/client.js";
import { procurers } from "../../db/procurersSchema.js";

export const GUEST_SCOPES = ["registered", "both", "web"] as const;

export async function claimGuestSearch(
  procurerId: string,
  scope: string
): Promise<"ok" | "used" | "expired" | "not_guest"> {
  const [p] = await db
    .select({ isGuest: procurers.isGuest, expires: procurers.guestExpiresAt })
    .from(procurers)
    .where(eq(procurers.id, procurerId))
    .limit(1);
  if (!p || !p.isGuest) return "not_guest";
  if (p.expires && p.expires.getTime() < Date.now()) return "expired";

  const claimed = await db
    .update(procurers)
    .set({ guestUsedScopes: sql`array_append(${procurers.guestUsedScopes}, ${scope})` })
    .where(
      and(
        eq(procurers.id, procurerId),
        eq(procurers.isGuest, true),
        sql`NOT (${scope} = ANY(${procurers.guestUsedScopes}))`
      )
    )
    .returning({ id: procurers.id });

  return claimed.length > 0 ? "ok" : "used";
}

export async function refundGuestSearch(procurerId: string, scope: string) {
  await db
    .update(procurers)
    .set({ guestUsedScopes: sql`array_remove(${procurers.guestUsedScopes}, ${scope})` })
    .where(eq(procurers.id, procurerId));
}

export async function blockGuests(req: Request, res: Response, next: NextFunction) {
  const [p] = await db
    .select({ isGuest: procurers.isGuest })
    .from(procurers)
    .where(eq(procurers.id, req.procurer!.procurerId))
    .limit(1);
  if (!p) return res.status(401).json({ error: "Session no longer valid" });
  if (p.isGuest) {
    return res.status(403).json({ code: "guest_blocked", error: "Create a free account to approve orders." });
  }
  next();
}