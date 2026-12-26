// apps/api/src/lib/planReminders.ts
import { Router } from "express";
import { and, eq, gte, inArray, isNull, lte } from "drizzle-orm";
import { db } from "../db/client.js";
import { plans, planItems } from "../db/planningSchema.js";
import { procurers } from "../db/procurersSchema.js";
import { todayIST } from "../procurement/lib/createPlan.js";
import { sendEmail } from "./mailer.js";

const DAYS_BEFORE = 3;

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function addDays(day: string, n: number) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** One email per plan, once per item. Safe to run as often as you like. */
export async function sendPlanReminders() {
  const today = todayIST();
  const due = await db
    .select({ item: planItems, planId: plans.id, title: plans.title, email: procurers.email })
    .from(planItems)
    .innerJoin(plans, eq(plans.id, planItems.planId))
    .innerJoin(procurers, eq(procurers.id, plans.procurerId))
    .where(and(
      eq(plans.status, "approved"),
      eq(procurers.isGuest, false),
      isNull(planItems.remindedAt),
      lte(planItems.orderBy, addDays(today, DAYS_BEFORE)),
      gte(planItems.needBy, today),
    ));

  let sent = 0;
  for (const planId of new Set(due.map((d) => d.planId))) {
    const rows = due.filter((d) => d.planId === planId);
    // Claim first, so two runs at once can't both send.
    const claimed = await db
      .update(planItems)
      .set({ remindedAt: new Date() })
      .where(and(inArray(planItems.id, rows.map((r) => r.item.id)), isNull(planItems.remindedAt)))
      .returning();
    if (claimed.length === 0) continue;

    const base = (process.env.WEB_APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");
    const link = `${base}/planning?plan=${planId}`;
    const lines = claimed.map(
      (i) => `${i.quantity} x ${i.item}: order by ${i.orderBy}${i.orderBy! < today ? " (late)" : ""}, needed ${i.needBy}`
    );
    try {
      await sendEmail({
        to: rows[0].email,
        subject: `Time to order: ${claimed.length} item${claimed.length === 1 ? "" : "s"} in your plan`,
        text: `${lines.join("\n")}\n\nOpen your plan: ${link}\n\nNothing is sent to suppliers until you approve it.`,
        html: `<p>Plan: <strong>${escapeHtml(rows[0].title)}</strong></p>
               <ul>${lines.map((l) => `<li>${escapeHtml(l)}</li>`).join("")}</ul>
               <p><a href="${escapeHtml(link)}">Open your plan</a></p>
               <p>Nothing is sent to suppliers until you approve it.</p>`,
      });
      sent++;
    } catch (err) {
      console.error("Plan reminder failed", err);
      await db.update(planItems).set({ remindedAt: null })
        .where(inArray(planItems.id, claimed.map((i) => i.id)));
    }
  }
  return sent;
}

export function startPlanReminders() {
  const run = () => sendPlanReminders().catch((err) => console.error("Plan reminders failed", err));
  setTimeout(run, 30_000);
  setInterval(run, 60 * 60 * 1000);
}

/** For an external scheduler, in case the server is asleep. */
export const planReminderRouter = Router();
planReminderRouter.post("/jobs/plan-reminders", async (req, res) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.get("x-cron-secret") !== secret) return res.status(401).json({ error: "Not allowed" });
  try {
    res.json({ sent: await sendPlanReminders() });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Reminder job failed" });
  }
});