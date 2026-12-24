import { Router } from "express";
import { randomUUID } from "node:crypto";
import { Command } from "@langchain/langgraph";
import { buildProcurementGraph, extractProcurementRequest } from "../procurement/graph.js";
import { webSourcingAvailable } from "../procurement/lib/webSourcing/index.js";
import { db } from "../db/client.js";
import { procurementTasks } from "../db/procurementSchema.js";
import { procurers } from "../db/procurersSchema.js";
import { eq, desc, and, inArray } from "drizzle-orm";
import { supplierOrders } from "../db/suppliersSchema.js";
import type { ProcurementRequest } from "../procurement/state.js";
import { requireProcurerAuth } from "../agent/lib/procurerAuth.js";
import { normalizeCountry } from "../procurement/lib/countryFilter.js";
import { claimGuestSearch, refundGuestSearch, blockGuests } from "../agent/lib/guestQuota.js";
import { createAgentRfq } from "../procurement/lib/createAgentRfq.js";
import type { NearbyScope, BuyerLocation } from "../procurement/lib/nearbyFilter.js";

const NEARBY_SCOPES = ["anywhere", "state", "city"] as const;

export const procurementRouter = Router();
const graphPromise = buildProcurementGraph();

const PRIORITIES = ["balanced", "cheapest", "fastest"] as const;
const SOURCE_MODES = ["registered", "both", "web"] as const;
const REJECT_CATEGORIES = ["price", "risk", "lead_time", "supplier", "other"] as const;
const MAX_TEXT_LENGTH = 20_000;
const MAX_COUNTRIES = 20;
const MAX_COUNTRY_LENGTH = 80;

function summarizeItems(lineItems: { item: string }[]): string {
  if (lineItems.length === 0) return "No items";
  if (lineItems.length === 1) return lineItems[0].item;
  return `${lineItems[0].item} +${lineItems.length - 1} more`;
}

/**
 * Cleans the country filter from the request body.
 * Returns canonical, de-duplicated names, or an error message for a malformed value.
 * Empty / missing = worldwide.
 */
function parseCountries(raw: unknown): { countries: string[] } | { error: string } {
  if (raw === undefined || raw === null) return { countries: [] };
  if (!Array.isArray(raw)) return { error: "countries must be a list of country names." };
  if (raw.length > MAX_COUNTRIES) return { error: `Choose at most ${MAX_COUNTRIES} countries.` };

  const out = new Set<string>();
  for (const c of raw) {
    if (typeof c !== "string" || c.length > MAX_COUNTRY_LENGTH) {
      return { error: "Each country must be a short text value." };
    }
    const canonical = normalizeCountry(c);
    if (canonical) out.add(canonical);
  }
  return { countries: [...out] };
}

/** True if a date-only string (YYYY-MM-DD) is before today. Unparseable values return false. */
function isPastDate(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(value);
  if (Number.isNaN(d.getTime())) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return d.getTime() < today.getTime();
}

/**
 * Loads a task only if it belongs to the logged-in buyer. A task that exists but belongs to
 * someone else is reported exactly like a missing one (null), so ids can't be probed.
 * A malformed id (not a valid UUID) makes the query throw; callers treat that as "not found".
 */
async function loadOwnedTask(
  taskId: string,
  buyerEmail: string
): Promise<typeof procurementTasks.$inferSelect | null> {
  const [task] = await db
    .select()
    .from(procurementTasks)
    .where(and(eq(procurementTasks.id, taskId), eq(procurementTasks.requesterEmail, buyerEmail)))
    .limit(1);
  return task ?? null;
}

// Every endpoint below requires a logged-in buyer, and only ever returns that buyer's own tasks.

procurementRouter.get("/procurement", requireProcurerAuth, async (req, res) => {
  try {
    const tasks = await db
      .select()
      .from(procurementTasks)
      .where(eq(procurementTasks.requesterEmail, req.procurer!.email))
      .orderBy(desc(procurementTasks.createdAt))
      .limit(50);
    res.json({ tasks });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to load procurement tasks" });
  }
});

procurementRouter.post("/procurement", requireProcurerAuth, async (req, res) => {
  // Set when a guest's search is claimed, so it can be given back if we fail before responding.
  let claimedScope: string | null = null;
  try {
    // NOTE: a destinationCountry in the body is deliberately ignored. The destination is
    // always the logged-in buyer's own country, read from their account below.
    const { text, useRiskAnalysis, priority, sourceMode, countries: rawCountries, nearby } = req.body as {
      text: string;
      useRiskAnalysis?: boolean;
      priority?: string;
      sourceMode?: string;
      countries?: unknown;
      nearby?: string;
    };

    // Identity comes from the login token, never from the form.
    const requesterEmail = req.procurer!.email;
    const requesterName = requesterEmail.split("@")[0];

    if (!text) {
      return res.status(400).json({ error: "text is required" });
    }
    if (typeof text !== "string" || text.length > MAX_TEXT_LENGTH) {
      return res.status(400).json({ error: `Request is too long (max ${MAX_TEXT_LENGTH} characters).` });
    }

    // Unknown or missing values fall back to the existing behaviour (registered suppliers only).
    const safeSourceMode = SOURCE_MODES.find((m) => m === sourceMode) ?? "registered";

    // Fail loudly instead of silently returning no web results when the search key is missing.
    if (safeSourceMode !== "registered" && !webSourcingAvailable()) {
      return res.status(400).json({
        error: "Web search isn't set up on the server (TAVILY_API_KEY is missing). Choose 'Registered suppliers' for now.",
      });
    }

    const parsedCountries = parseCountries(rawCountries);
    if ("error" in parsedCountries) {
      return res.status(400).json({ error: parsedCountries.error });
    }
    const countries = parsedCountries.countries;

    // Nearby filter: placed before claimGuestSearch so there's nothing to refund if it fails.
    // The buyer's location always comes from their account, never from the request body.
    const safeNearby: NearbyScope = NEARBY_SCOPES.find((n) => n === nearby) ?? "anywhere";
    let buyerLocation: BuyerLocation | undefined;
    if (safeNearby !== "anywhere") {
      const [b] = await db
        .select({ country: procurers.country, state: procurers.state, city: procurers.city, pincode: procurers.pincode })
        .from(procurers)
        .where(eq(procurers.id, req.procurer!.procurerId))
        .limit(1);
      if (!b?.city?.trim() || !b?.state?.trim() || !b?.country?.trim()) {
        return res.status(400).json({ error: "Add your delivery location to use the Nearby filter." });
      }
      buyerLocation = {
        country: b.country.trim(), state: b.state.trim(), city: b.city.trim(),
        pincode: b.pincode ?? undefined,
      };
    }

    // Guests get one search per search type. Claimed atomically; normal accounts pass straight through.
    const claim = await claimGuestSearch(req.procurer!.procurerId, safeSourceMode);
    if (claim === "used") {
      return res.status(403).json({
        code: "guest_limit",
        error: "You've already used your free search of this type. Create a free account to run more.",
      });
    }
    if (claim === "expired") {
      return res.status(401).json({ error: "Your trial has ended. Please create a free account." });
    }
    if (claim === "ok") claimedScope = safeSourceMode;

    const extracted = await extractProcurementRequest(text);

    // A deadline in the past would make every supplier "miss the deadline".
    if (extracted.requiredBy && isPastDate(extracted.requiredBy)) {
      if (claimedScope) await refundGuestSearch(req.procurer!.procurerId, claimedScope);
      return res.status(400).json({
        error: `The required-by date (${extracted.requiredBy}) is in the past. Please confirm the date you need the items by.`,
      });
    }

    const safePriority = PRIORITIES.find((p) => p === priority) ?? "balanced";

    // Destination for the route risk check = the buyer's country from their account.
    // Only looked up when risk analysis was requested. A buyer with no country on file
    // still gets their request; the risk step then reports "country is missing".
    let destinationCountry: string | undefined;
    if (useRiskAnalysis === true) {
      const [buyer] = await db
        .select({ country: procurers.country })
        .from(procurers)
        .where(eq(procurers.id, req.procurer!.procurerId))
        .limit(1);
      destinationCountry = buyer?.country?.trim() || undefined;
    }

    const request: ProcurementRequest = {
      requesterName,
      requesterEmail,
      procurerId: req.procurer!.procurerId,
      lineItems: extracted.lineItems.map((li) => ({
        ...li,
        specifications: li.specifications ?? undefined,
      })),
      requiredBy: extracted.requiredBy ?? undefined,
      priority: safePriority,
      sourceMode: safeSourceMode,
      destinationCountry,
      countries,
      nearby: safeNearby,
      buyerLocation,
    };

    const threadId = randomUUID();
    const graph = await graphPromise;

    const [task] = await db
      .insert(procurementTasks)
      .values({
        threadId,
        requesterEmail,
        itemsSummary: summarizeItems(request.lineItems),
        lineItemCount: request.lineItems.length,
        status: "extracting",
        request,
      })
      .returning();

    // Respond immediately so the UI can start polling and show progress.
    res.status(202).json({ taskId: task.id, threadId });

    // Run the agent in the background. Any failure marks the task as failed
    // instead of leaving it stuck in "extracting" forever.
    graph
      .invoke(
        { request, taskId: task.id, useRiskAnalysis: useRiskAnalysis ?? false },
        { configurable: { thread_id: threadId } }
      )
      .then((result) =>
        db
          .update(procurementTasks)
          .set({
            status: result.status,
            recommendedPlan: result.recommendedPlan ?? null,
            totalCost: result.recommendedPlan ? String(result.recommendedPlan.totalCost) : null,
            updatedAt: new Date(),
          })
          .where(eq(procurementTasks.id, task.id))
      )
      .catch(async (err) => {
        console.error("Procurement agent failed", err);
        await db
          .update(procurementTasks)
          .set({ status: "failed", updatedAt: new Date() })
          .where(eq(procurementTasks.id, task.id))
          .catch((dbErr) => console.error("Could not mark task as failed", dbErr));
      });
  } catch (err) {
    console.error(err);
    if (!res.headersSent) {
      if (claimedScope) await refundGuestSearch(req.procurer!.procurerId, claimedScope).catch(() => {});
      res.status(500).json({ error: "Something went wrong creating this request." });
    }
  }
});

procurementRouter.get("/procurement/:id", requireProcurerAuth, async (req, res) => {
  try {
    const task = await loadOwnedTask(req.params.id, req.procurer!.email);
    if (!task) return res.status(404).json({ error: "not found" });

    const graph = await graphPromise;
    const snapshot = await graph.getState({ configurable: { thread_id: task.threadId } });

    // Early in a run the graph snapshot can be empty; fall back to the saved task so the
    // frontend always has a status (and the request) to render.
    const values = snapshot.values ?? {};

    // The graph's rfqResults is only a snapshot taken when the RFQ was sent.
    // The real progress lives in the orders table, so overlay it on every read.
    const rawResults: any[] = values.rfqResults ?? [];
    const rfqIds = rawResults.map((r) => r.rfqId).filter(Boolean) as string[];

    const orders = rfqIds.length
      ? await db.select().from(supplierOrders).where(inArray(supplierOrders.rfqId, rfqIds))
      : [];
    const orderByRfq = new Map(orders.map((o) => [o.rfqId as string, o]));

    // Order status -> the stage the page shows
    const STAGE_BY_ORDER_STATUS: Record<string, string> = {
      pending: "confirmed", // quote accepted, awaiting payment ("Pay now")
      confirmed: "paid", // payment verified
      shipped: "shipped",
      delivered: "delivered",
      cancelled: "cancelled",
    };

    const rfqResults = rawResults.map((r) => {
      const order = r.rfqId ? orderByRfq.get(r.rfqId) : undefined;
      if (!order) return r;
      return {
        ...r,
        stage: STAGE_BY_ORDER_STATUS[order.status] ?? r.stage,
        confirmedTotal: Number(order.total),
        confirmedCurrency: order.currency,
      };
    });

    res.json({
      task,
      state: {
        ...values,
        rfqResults,
        request: values.request ?? task.request,
        // While the purchase runs in the background the graph snapshot can still say
        // "awaiting_approval", so the saved task status wins in that window.
        status: task.status === "purchasing" ? "purchasing" : (values.status ?? task.status),
      },
      next: snapshot.next,
    });
  } catch (err) {
    console.error(err);
    // A malformed id (e.g. not a valid UUID) also lands here.
    res.status(404).json({ error: "not found" });
  }
});

type Decision =
  | { approved: true; selectedPlanIndex?: number }
  | { approved: false; note: string; category?: string };

/** Resumes the graph after the response has been sent. Never throws. */
async function resumeInBackground(task: typeof procurementTasks.$inferSelect, decision: Decision) {
  try {
    const graph = await graphPromise;
    const result = await graph.invoke(new Command({ resume: decision }), {
      configurable: { thread_id: task.threadId },
    });
    await db
      .update(procurementTasks)
      .set({ status: result.status, updatedAt: new Date() })
      .where(eq(procurementTasks.id, task.id));
  } catch (err) {
    console.error("Purchase step failed", err);
    // Put the task back so it can be retried instead of being stuck in "purchasing".
    await db
      .update(procurementTasks)
      .set({ status: "awaiting_approval", updatedAt: new Date() })
      .where(eq(procurementTasks.id, task.id))
      .catch((dbErr) => console.error("Could not restore task status", dbErr));
  }
}

procurementRouter.post("/procurement/:id/approve", requireProcurerAuth, blockGuests, async (req, res) => {
  try {
    // Only the buyer who created the request can approve or reject it.
    let task: typeof procurementTasks.$inferSelect | null;
    try {
      task = await loadOwnedTask(req.params.id, req.procurer!.email);
    } catch {
      task = null; // malformed id
    }
    if (!task) return res.status(404).json({ error: "not found" });

    // Only a task that is waiting for approval can be approved or rejected.
    if (task.status !== "awaiting_approval") {
      return res.status(409).json({ error: `Task is ${task.status}, not awaiting approval` });
    }

    const body = req.body ?? {};
    if (typeof body.approved !== "boolean") {
      return res.status(400).json({ error: "approved (true/false) is required" });
    }

    const graph = await graphPromise;

    if (!body.approved) {
      // Rejections are quick, so keep them synchronous as before.
      const decision: Decision = {
        approved: false,
        note: typeof body.note === "string" ? body.note.slice(0, 2000) : "",
        // Only accept known categories; anything else is dropped, not stored.
        category: REJECT_CATEGORIES.find((c) => c === body.category),
      };
      const result = await graph.invoke(new Command({ resume: decision }), {
        configurable: { thread_id: task.threadId },
      });
      await db
        .update(procurementTasks)
        .set({ status: result.status, updatedAt: new Date() })
        .where(eq(procurementTasks.id, task.id));
      return res.json(result);
    }

    let selectedPlanIndex: number | undefined;
    if (body.selectedPlanIndex !== undefined) {
      const snapshot = await graph.getState({ configurable: { thread_id: task.threadId } });
      const planCount = 1 + (snapshot.values?.alternativePlans?.length ?? 0);
      const idx = body.selectedPlanIndex;
      if (!Number.isInteger(idx) || idx < 0 || idx >= planCount) {
        return res.status(400).json({ error: "selectedPlanIndex is out of range" });
      }
      selectedPlanIndex = idx;
    }

    // The currency the buyer had selected (used when RFQs are raised on approval).
    const rfqCurrency =
      typeof body.currency === "string" && /^[A-Za-z]{3}$/.test(body.currency)
        ? body.currency.toUpperCase()
        : null;

    // Claim the task atomically: only one request can move it out of "awaiting_approval".
    const claimed = await db
      .update(procurementTasks)
      .set({
        status: "purchasing",
        ...(rfqCurrency
          ? { request: { ...((task.request ?? {}) as Record<string, unknown>), rfqCurrency } }
          : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(procurementTasks.id, task.id), eq(procurementTasks.status, "awaiting_approval")))
      .returning({ id: procurementTasks.id });

    if (claimed.length === 0) {
      return res.status(409).json({ error: "Task was already approved" });
    }

    // Respond now; the UI polls and shows "Placing order…" while this runs.
    res.status(202).json({ ok: true, status: "purchasing" });

    // Fire and forget (resumeInBackground handles its own errors).
    void resumeInBackground(task, { approved: true, selectedPlanIndex });
  } catch (err) {
    console.error(err);
    if (!res.headersSent) {
      res.status(500).json({ error: "Something went wrong processing this decision." });
    }
  }
});

// Reasons a buyer can pick on the RFQ form. Anything else sent by the browser is dropped.
const RFQ_REASONS = ["Below MOQ", "Urgent", "Bulk discount", "Customization", "Other"];

/** A positive price under 10 million, rounded to 2 decimals. null = not a valid price. */
const validMoney = (v: unknown): number | null => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 && n < 10_000_000 ? Math.round(n * 100) / 100 : null;
};

// Sends an RFQ to one supplier for one BOM line. Used by the per-row "Send RFQ" form.
// The supplier sets the price: the buyer's target price and reasons are shared with them,
// while the maximum price stays private (it is only saved on the buyer's side).
procurementRouter.post("/procurement/:id/rfq", requireProcurerAuth, blockGuests, async (req, res) => {
  try {
    let task: typeof procurementTasks.$inferSelect | null;
    try { task = await loadOwnedTask(req.params.id, req.procurer!.email); } catch { task = null; }
    if (!task) return res.status(404).json({ error: "not found" });

    const b = req.body ?? {};
    const { lineItemIndex, supplierId } = b;
    if (!Number.isInteger(lineItemIndex) || lineItemIndex < 0 || typeof supplierId !== "string") {
      return res.status(400).json({ error: "lineItemIndex and supplierId are required" });
    }

    const graph = await graphPromise;
    const config = { configurable: { thread_id: task.threadId } };
    const snapshot = await graph.getState(config);
    const liq = snapshot.values?.lineItemQuotes?.[lineItemIndex];
    if (!liq) return res.status(400).json({ error: "Unknown line item" });

    // Use the server's own quote. Any price the browser sends as unitPrice is ignored.
    const quote = (liq.scoredQuotes ?? liq.topQuotes ?? []).find(
      (q: any) => q.supplierId === supplierId && (!q.source || q.source === "registered")
    );
    if (!quote) return res.status(400).json({ error: "That supplier isn't an option for this item" });

    const quantity = b.quantity === undefined ? liq.lineItem.quantity : b.quantity;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1_000_000) {
      return res.status(400).json({ error: "Quantity must be a whole number of at least 1" });
    }

    let requiredBy: string | undefined;
    if (b.requiredBy) {
      if (typeof b.requiredBy !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(b.requiredBy) || isPastDate(b.requiredBy)) {
        return res.status(400).json({ error: "The need-by date is invalid or in the past" });
      }
      requiredBy = b.requiredBy;
    }

    const targetUnitPrice = b.targetUnitPrice == null ? undefined : validMoney(b.targetUnitPrice);
    const maxUnitPrice = b.maxUnitPrice == null ? undefined : validMoney(b.maxUnitPrice);
    if (targetUnitPrice === null || maxUnitPrice === null) {
      return res.status(400).json({ error: "Prices must be positive numbers" });
    }

    const reasons = Array.isArray(b.reasons)
      ? b.reasons.filter((r: unknown) => typeof r === "string" && RFQ_REASONS.includes(r)).slice(0, 5)
      : [];
    const notes = typeof b.notes === "string" ? b.notes.trim().slice(0, 300) : "";

    let replyBy: string | undefined;
    if (b.replyBy) {
      if (typeof b.replyBy !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(b.replyBy) || isPastDate(b.replyBy)) {
        return res.status(400).json({ error: "The reply-by date is invalid or in the past" });
      }
      if (requiredBy && b.replyBy > requiredBy) {
        return res.status(400).json({ error: "Reply-by can't be after the need-by date" });
      }
      replyBy = b.replyBy;
    }

    const deliveryCity = typeof b.deliveryCity === "string" ? b.deliveryCity.trim().slice(0, 80) : "";
    const deliveryPincode = typeof b.deliveryPincode === "string" ? b.deliveryPincode.trim().slice(0, 12) : "";
    const alternativesAccepted =
      typeof b.alternativesAccepted === "boolean" ? b.alternativesAccepted : undefined;

    const r = task.request as ProcurementRequest;
    const result = await createAgentRfq({
      taskId: task.id,
      procurerId: req.procurer!.procurerId,
      leg: {
        supplierName: quote.supplierName,
        supplierId,
        lineItems: [{ ...liq.lineItem, quantity }],
        quotes: [quote],
        legCost: quote.totalCost ?? 0,
      },
      legIndex: lineItemIndex,
      requester: { name: r.requesterName, email: r.requesterEmail },
      requiredBy: r.requiredBy,
      custom: {
        requiredBy, targetUnitPrice, reasons, notes,
        deliveryCity, deliveryPincode, replyBy, alternativesAccepted,
      },
    });

    // The page reads RFQ progress from the graph state, so record this RFQ there too.
    const newEntry = {
      supplierName: quote.supplierName,
      supplierId,
      status: "sent" as const,
      rfqId: result.rfqId,
      referenceNumber: result.referenceNumber,
      emailed: result.emailed,
      sentAt: new Date().toISOString(),
      lineItemIndexes: [lineItemIndex],
      stage: "sent",
      quantity,
      maxUnitPrice,
    };
    // Re-read the state so an RFQ recorded a moment ago (e.g. a quick second click) isn't overwritten.
    const fresh = await graph.getState(config);
    const existing = fresh.values?.rfqResults ?? [];
    if (!existing.some((e: any) => e.rfqId === result.rfqId)) {
      await graph.updateState(config, { rfqResults: [...existing, newEntry] } as any);
    }

    res.status(201).json(result);
  } catch (err) {
    console.error("RFQ failed", err);
    res.status(500).json({ error: "Couldn't send the RFQ" });
  }
});