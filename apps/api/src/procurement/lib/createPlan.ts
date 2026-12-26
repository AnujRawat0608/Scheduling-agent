import { db } from "../../db/client.js";
import { plans, planItems } from "../../db/planningSchema.js";
import { sourceOneItem } from "../nodes/contactSuppliers.js"; // adjust to your filename
import { scoreQuotes, WEIGHT_PRESETS } from "./scoreQuotes.js";
import { isVerifiedQuote } from "./quoteSource.js";
import { getRates } from "./fx.js";
import { extractPlan } from "./extractPlan.js";

// Calendar days. Starting guesses: tune these with real buyers.
const RFQ_REPLY = 5, APPROVAL = 2, BUFFER = 7, TRANSIT = 3, UNKNOWN_LEAD = 21;

export const todayIST = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

function minusDays(day: string, n: number) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

export class PlanError extends Error {}

export const isDay = (s: string) => {
  const d = new Date(`${s}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
};

export const orderByFor = (needBy: string, leadDays: number) =>
  minusDays(needBy, leadDays + TRANSIT + RFQ_REPLY + APPROVAL + BUFFER);

export async function createPlan(procurerId: string, title: string, text: string) {
  const items = await extractPlan(text, todayIST());
  if (items.length === 0) throw new PlanError("No items found in that plan.");
if (items.length > 50) throw new PlanError("A plan can have at most 50 items for now.");

  const rates = await getRates();
  const rows: Omit<typeof planItems.$inferInsert, "planId">[] = [];

  // One at a time, so a long plan doesn't flood the database.
  for (const it of items) {
    const quantity = it.quantity && it.quantity >= 1 ? Math.floor(it.quantity) : null;
    const needBy = it.needBy && isDay(it.needBy) ? it.needBy : null;

    const quotes = await sourceOneItem(it.item, quantity ?? 1, [], "anywhere");
    const best = scoreQuotes(quotes, quantity ?? 1, rates, "INR", {
      weights: WEIGHT_PRESETS.balanced,
      quantityStated: quantity !== null,
      requested: { brand: undefined, capacity: it.item },
    }).find(
      (q) =>
        q.score >= 0 && isVerifiedQuote(q) && q.meetsMoq !== false && q.meetsStock !== false &&
        !q.flags?.includes("spec_mismatch") && !q.flags?.includes("specs_unconfirmed")
    );

    const lead = best?.leadTimeDays ?? UNKNOWN_LEAD;
    const total = quantity !== null ? best?.totalCost : null;

    rows.push({
      item: it.item,
      quantity,
      needBy,
      orderBy: needBy
        ? minusDays(needBy, lead + (best?.estTransitDays ?? TRANSIT) + RFQ_REPLY + APPROVAL + BUFFER)
        : null,
      leadTimeDays: lead,
      leadTimeAssumed: !best,
      indicativeTotal: total != null ? total.toFixed(2) : null,
    });
  }

  return db.transaction(async (tx) => {
    const [plan] = await tx.insert(plans).values({ procurerId, title, sourceText: text }).returning();
    const saved = await tx.insert(planItems).values(rows.map((r) => ({ ...r, planId: plan.id }))).returning();
    return { plan, items: saved };
  });
}