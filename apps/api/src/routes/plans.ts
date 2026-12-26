import { Router } from "express";
import { and, asc, desc, eq } from "drizzle-orm";
import { db } from "../db/client.js";
import { plans, planItems } from "../db/planningSchema.js";
import { requireProcurerAuth } from "../agent/lib/procurerAuth.js";
import { blockGuests } from "../agent/lib/guestQuota.js";
import { createPlan, PlanError, isDay, orderByFor, todayIST } from "../procurement/lib/createPlan.js";

export const plansRouter = Router();
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const guard = [requireProcurerAuth, blockGuests];

async function ownedPlan(id: string, procurerId: string) {
  if (!UUID.test(id)) return null;
  const [plan] = await db.select().from(plans)
    .where(and(eq(plans.id, id), eq(plans.procurerId, procurerId)));
  return plan ?? null;
}

const itemsOf = (planId: string) =>
  db.select().from(planItems).where(eq(planItems.planId, planId)).orderBy(asc(planItems.orderBy));

// Any change to the items means the buyer has to approve again.
const backToDraft = (planId: string) =>
  db.update(plans).set({ status: "draft", updatedAt: new Date() }).where(eq(plans.id, planId));

plansRouter.get("/plans", ...guard, async (req, res) => {
  try {
    const rows = await db.select().from(plans)
      .where(eq(plans.procurerId, req.procurer!.procurerId))
      .orderBy(desc(plans.createdAt)).limit(50);
    res.json({ plans: rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to load plans" });
  }
});

plansRouter.post("/plans", ...guard, async (req, res) => {
  try {
    const { text, title } = req.body ?? {};
    if (typeof text !== "string" || !text.trim() || text.length > 20_000) {
      return res.status(400).json({ error: "Plan text is required (max 20,000 characters)." });
    }
    const name = (typeof title === "string" && title.trim()) || text.trim().slice(0, 60);
    res.status(201).json(await createPlan(req.procurer!.procurerId, name.slice(0, 120), text.trim()));
  } catch (err) {
    if (err instanceof PlanError) return res.status(400).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: "Couldn't create the plan" });
  }
});

plansRouter.get("/plans/:id", ...guard, async (req, res) => {
  try {
    const plan = await ownedPlan(req.params.id, req.procurer!.procurerId);
    if (!plan) return res.status(404).json({ error: "not found" });
    res.json({ plan, items: await itemsOf(plan.id) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to load the plan" });
  }
});

plansRouter.patch("/plans/:id/items/:itemId", ...guard, async (req, res) => {
  try {
    const plan = await ownedPlan(req.params.id, req.procurer!.procurerId);
    if (!plan || !UUID.test(req.params.itemId)) return res.status(404).json({ error: "not found" });

    const { quantity, needBy } = req.body ?? {};
    const changes: Partial<typeof planItems.$inferInsert> = {};
    if (quantity !== undefined) {
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1_000_000) {
        return res.status(400).json({ error: "Quantity must be a whole number of at least 1" });
      }
      changes.quantity = quantity;
      changes.indicativeTotal = null; // the old total no longer applies
    }
    if (needBy !== undefined) {
      if (typeof needBy !== "string" || !isDay(needBy) || needBy < todayIST()) {
        return res.status(400).json({ error: "The need-by date is invalid or in the past" });
      }
      changes.needBy = needBy;
    }
    if (Object.keys(changes).length === 0) return res.status(400).json({ error: "Nothing to change" });

    const where = and(eq(planItems.id, req.params.itemId), eq(planItems.planId, plan.id));
    const [item] = await db.select().from(planItems).where(where);
    if (!item) return res.status(404).json({ error: "not found" });
    if (changes.needBy) changes.orderBy = orderByFor(changes.needBy, item.leadTimeDays ?? 21);
    // A new date deserves a new reminder.
    if (changes.needBy && changes.needBy !== item.needBy) changes.remindedAt = null;

    const [updated] = await db.update(planItems).set(changes).where(where).returning();
    await backToDraft(plan.id);
    res.json({ item: updated });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Couldn't update the item" });
  }
});

plansRouter.delete("/plans/:id/items/:itemId", ...guard, async (req, res) => {
  try {
    const plan = await ownedPlan(req.params.id, req.procurer!.procurerId);
    if (!plan || !UUID.test(req.params.itemId)) return res.status(404).json({ error: "not found" });
    await db.delete(planItems)
      .where(and(eq(planItems.id, req.params.itemId), eq(planItems.planId, plan.id)));
    await backToDraft(plan.id);
    res.status(204).end();
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Couldn't remove the item" });
  }
});

plansRouter.post("/plans/:id/approve", ...guard, async (req, res) => {
  try {
    const plan = await ownedPlan(req.params.id, req.procurer!.procurerId);
    if (!plan) return res.status(404).json({ error: "not found" });
    const items = await itemsOf(plan.id);
    if (items.length === 0 || items.some((i) => !i.quantity || !i.needBy)) {
      return res.status(400).json({ error: "Every item needs a quantity and a need-by date" });
    }
    await db.update(plans).set({ status: "approved", updatedAt: new Date() }).where(eq(plans.id, plan.id));
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Couldn't approve the plan" });
  }
});