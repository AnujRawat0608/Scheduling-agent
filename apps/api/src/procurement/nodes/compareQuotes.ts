import { scoreQuotes, WEIGHT_PRESETS } from "../lib/scoreQuotes.js";
import { isVerifiedQuote } from "../lib/quoteSource.js";
import { getRates, type RateTable } from "../lib/fx.js";
import type {
  ProcurementStateType,
  LineItemQuotes,
  FulfillmentPlan,
  FulfillmentLeg,
  QuoteScore,
  LineItem,
} from "../state.js";
import { logPriceObservations } from "../../db/logPriceObservations.js";
import { applyCountryFilter } from "../lib/countryFilter.js";
import { applyNearbyFilter } from "../lib/nearbyFilter.js";


const MAX_COMBINATIONS = 5000; // safety cap — see note below buildAllPlans
const TOP_QUOTES_LIMIT = 5;
const TOP_WEB_QUOTES_LIMIT = 3; // web quotes shown next to registered ones (up to 5 when there are none)
const MAX_LISTINGS_PER_SUPPLIER = 3; // listings of one item per supplier that can form plans
const MAX_ALTERNATIVE_PLANS = 25;    // keeps the "other combinations" list short
const BUYER_CURRENCY = "INR";

/** Totals are in INR with 2 decimals; round after every sum so float drift can't creep in. */
const round2 = (n: number) => Math.round(n * 100) / 100;

type Priority = keyof typeof WEIGHT_PRESETS;

/**
 * Whole days from today until `requiredBy`. Date-only strings ("2026-10-12") are parsed
 * as LOCAL dates so the day doesn't shift with the server's timezone.
 * Returns undefined when there is no usable deadline (then nothing is judged against it).
 */
function daysUntil(requiredBy?: string | null): number | undefined {
  if (!requiredBy) return undefined;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(requiredBy);
  const due = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(requiredBy);
  if (Number.isNaN(due.getTime())) return undefined;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((due.getTime() - today.getTime()) / 86_400_000);
}

// Brands recognised even when no offer lists them. Add the ones your catalog carries.
const KNOWN_BRANDS = ["SanDisk", "Samsung", "Kingston", "Analog Devices"];

/** Brand and capacity the buyer asked for, read from the line item. */
function requestedSpecs(liq: LineItemQuotes) {
  const text = `${liq.lineItem.item} ${liq.lineItem.specifications ?? ""}`;
  const offerBrands = liq.quotes.map((q) => q.productSpecs?.brand?.trim() ?? "");
  const brand = [...KNOWN_BRANDS, ...offerBrands].find((b) => {
    if (!b) return false;
    const escaped = b.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(^|\\W)${escaped}($|\\W)`, "i").test(text);
  });
  return { brand, capacity: text }; // scoreQuotes picks the size (e.g. 64GB) out of the text
}

/** Score every line item's quotes and cap a display-only top-N. */
function scoreAllLineItems(
  lineItemQuotes: LineItemQuotes[],
  rates: RateTable,
  opts: { daysUntilDeadline?: number; weights: (typeof WEIGHT_PRESETS)[Priority] }
): LineItemQuotes[] {
  return lineItemQuotes.map((liq) => {
    // CHANGED (Edit 1): pass whether the buyer actually typed a quantity.
    // `!== false` means older tasks with no flag behave exactly as before.
    const scoredQuotes = scoreQuotes(liq.quotes, liq.lineItem.quantity, rates, BUYER_CURRENCY, {
      ...opts,
      quantityStated: liq.lineItem.quantityStated !== false,
      requested: requestedSpecs(liq),
    });
    // scoreQuotes already returns on-time quotes first, then by score. Do NOT re-sort by
    // score here, or a cheap late quote would jump back above an on-time one.
    // score -1 means "cannot fulfill / cannot price"; 0 is a valid (worst-ranked) quote.
    const valid = scoredQuotes.filter((q) => q.score >= 0);

    // Web quotes score lower than verified ones, so a plain top-5 would hide them whenever
    // there are 5+ registered quotes. Keep the top verified quotes AND a few web quotes.
    const verifiedTop = valid.filter(isVerifiedQuote).slice(0, TOP_QUOTES_LIMIT);
    const webLimit = verifiedTop.length > 0 ? TOP_WEB_QUOTES_LIMIT : TOP_QUOTES_LIMIT;
    const webTop = valid.filter((q) => !isVerifiedQuote(q)).slice(0, webLimit);

    return {
      ...liq,
      scoredQuotes,
      topQuotes: [...verifiedTop, ...webTop],
      hasMatch: valid.length > 0,
    };
  });
}

/**
 * For one item, the best viable VERIFIED quotes, up to MAX_LISTINGS_PER_SUPPLIER per supplier.
 * Each listing is its own candidate, so a supplier with several listings of the same product
 * gets a plan for each one and every row in the buyer's table can be approved.
 * Web quotes are never part of a plan, because plans can be approved and turned into orders.
 * Quotes below the supplier's MOQ or stock are shown in the table but never put in a plan.
 */
function candidatesFor(liq: LineItemQuotes): Map<string, QuoteScore> {
  const result = new Map<string, QuoteScore>();
  const perSupplier = new Map<string, number>();

  // scoredQuotes is already ordered best-first (on-time first, then by score).
  for (const q of liq.scoredQuotes) {
    if (q.score < 0) continue; // only skip unfulfillable quotes (-1), not a valid score of 0
    if (!isVerifiedQuote(q)) continue;
    // CHANGED (Edit 2): visible in the table, but not orderable, so never part of a plan.
    if (q.meetsMoq === false || q.meetsStock === false) continue;
        if (q.flags?.includes("spec_mismatch") || q.flags?.includes("specs_unconfirmed")) continue;

    const supplierKey = q.supplierId ?? q.supplierName;
    const used = perSupplier.get(supplierKey) ?? 0;
    if (used >= MAX_LISTINGS_PER_SUPPLIER) continue;

    const listingKey = `${supplierKey}|${q.offerItem ?? ""}|${q.unitPrice}|${q.currency}`;
    if (result.has(listingKey)) continue;

    result.set(listingKey, q);
    perSupplier.set(supplierKey, used + 1);
  }
  return result;
}

function legsFromAssignment(assignment: { lineItem: LineItem; quote: QuoteScore }[]): FulfillmentLeg[] {
  const bySupplier = new Map<string, FulfillmentLeg>();
  for (const { lineItem, quote } of assignment) {
    const key = quote.supplierId ?? quote.supplierName;
    if (!bySupplier.has(key)) {
      bySupplier.set(key, {
        supplierName: quote.supplierName,
        supplierId: quote.supplierId,
        lineItems: [],
        quotes: [],
        legCost: 0,
      });
    }
    const leg = bySupplier.get(key)!;
    leg.lineItems.push(lineItem);
    leg.quotes.push(quote);
    // Unpriced quotes have score -1 and are filtered out in candidatesFor, so this should
    // never fire. If it does, something upstream is wrong and we want to know.
    if (quote.totalCost === null) {
      throw new Error(`Cannot add unpriced quote from ${quote.supplierName} to a plan`);
    }
    leg.legCost = round2(leg.legCost + quote.totalCost);
  }
  return Array.from(bySupplier.values());
}

/** True when every quote in the plan arrives by the deadline (or there is no deadline). */
function planMeetsDeadline(plan: FulfillmentPlan): boolean {
  return plan.legs.every((leg) => leg.quotes.every((q) => q.meetsDeadline !== false));
}

function planFromLegs(legs: FulfillmentLeg[], unmatchedItems: LineItem[]): FulfillmentPlan {
  const totalCost = round2(legs.reduce((sum, l) => sum + l.legCost, 0));
  const type: FulfillmentPlan["type"] =
    unmatchedItems.length > 0 ? "partial" : legs.length === 1 ? "single_supplier" : "split";

  const rationale =
    legs.length === 1
      ? `${legs[0].supplierName} can fulfill your entire order in one place.`
      : `Best combination across ${legs.length} suppliers by consolidation and cost.`;

  return { type, legs, unmatchedItems, totalCost, rationale };
}

/** Average QuoteScore.score across a plan's legs — reflects price + lead time together. */
function avgScore(plan: FulfillmentPlan): number {
  const allQuotes = plan.legs.flatMap((leg) => leg.quotes);
  if (allQuotes.length === 0) return 0;
  return allQuotes.reduce((sum, q) => sum + q.score, 0) / allQuotes.length;
}

/**
 * Sort order:
 *  1. plans that meet the deadline come first
 *  2. fewer suppliers
 *  3. higher average score (price + lead time)
 *  4. lower total cost (final tiebreaker, so identical scores are deterministic)
 */
function comparePlans(a: FulfillmentPlan, b: FulfillmentPlan): number {
  const onTime = Number(planMeetsDeadline(b)) - Number(planMeetsDeadline(a));
  if (onTime !== 0) return onTime;
  if (a.legs.length !== b.legs.length) return a.legs.length - b.legs.length;
  const score = avgScore(b) - avgScore(a);
  if (Math.abs(score) > 1e-9) return score;
  return a.totalCost - b.totalCost;
}

/**
 * Generate every valid one-supplier-per-item assignment across fulfillable
 * items, score each as a FulfillmentPlan, and return them sorted best-first.
 *
 * Items with no VERIFIED quote (for example only web quotes were found) are treated as
 * unmatched here. If no item has a verified quote, there are no plans at all.
 *
 * Safety cap: the number of combinations is the product of each item's
 * candidate-supplier count. For a small request (2-3 items, a handful of
 * suppliers each) this is trivial. For a large BOM this can explode
 * (e.g. 5 suppliers x 20 items = 5^20), so if the combination count would
 * exceed MAX_COMBINATIONS, we skip exhaustive search entirely and fall
 * back to a single greedy plan (best supplier per item, independently)
 * instead of hanging the process. This is a guard rail, not a redesign —
 * worth revisiting (e.g. capped beam search) if large BOMs become common.
 */
function buildAllPlans(scored: LineItemQuotes[]): { plans: FulfillmentPlan[]; capped: boolean } {
  const withCandidates = scored.map((liq) => ({ liq, cands: [...candidatesFor(liq).entries()] }));

  const unmatchedItems = withCandidates.filter((p) => p.cands.length === 0).map((p) => p.liq.lineItem);
  const fulfillableEntries = withCandidates.filter((p) => p.cands.length > 0);
  const fulfillable = fulfillableEntries.map((p) => p.liq);
  const perItemCandidates = fulfillableEntries.map((p) => p.cands);

  if (fulfillable.length === 0) return { plans: [], capped: false };

  const combinationCount = perItemCandidates.reduce((n, cands) => n * Math.max(cands.length, 1), 1);

  if (combinationCount > MAX_COMBINATIONS) {
    // Greedy fallback: prefer on-time quotes, then the highest score.
    const assignment = fulfillable.map((liq, i) => ({
      lineItem: liq.lineItem,
      quote: perItemCandidates[i].reduce((best, [, q]) => {
        const qOn = q.meetsDeadline !== false;
        const bOn = best.meetsDeadline !== false;
        if (qOn !== bOn) return qOn ? q : best;
        return q.score > best.score ? q : best;
      }, perItemCandidates[i][0][1]),
    }));
    const legs = legsFromAssignment(assignment);
    return { plans: [planFromLegs(legs, unmatchedItems)], capped: true };
  }

  const plans: FulfillmentPlan[] = [];

  function recurse(i: number, assignment: { lineItem: LineItem; quote: QuoteScore }[]) {
    if (i === fulfillable.length) {
      plans.push(planFromLegs(legsFromAssignment(assignment), unmatchedItems));
      return;
    }
    for (const [, quote] of perItemCandidates[i]) {
      assignment.push({ lineItem: fulfillable[i].lineItem, quote });
      recurse(i + 1, assignment);
      assignment.pop();
    }
  }

  recurse(0, []);
  plans.sort(comparePlans);
  return { plans, capped: false };
}

export async function compareQuotes(state: ProcurementStateType) {
  const rates = await getRates();

  // Deadline and priority come from the request. Unknown/missing priority falls back to balanced.
  const daysUntilDeadline = daysUntil(state.request?.requiredBy);
  const requested = state.request?.priority as Priority | undefined;
  const weights = (requested && WEIGHT_PRESETS[requested]) || WEIGHT_PRESETS.balanced;

  // Last line of defence: nothing from outside the selected countries, or outside the buyer's
  // chosen nearby scope, can reach scoring, plans or RFQs, whichever path it came from.
  // Both filters return the list untouched when no filter is on.
  const countries = state.request?.countries ?? [];
  const nearby = state.request?.nearby ?? "anywhere";
  const lineItemQuotes: LineItemQuotes[] = state.lineItemQuotes.map((liq) => ({
    ...liq,
    quotes: applyNearbyFilter(applyCountryFilter(liq.quotes, countries), nearby),
    leads: liq.leads ? applyCountryFilter(liq.leads, countries) : liq.leads,
  }));

  const scored = scoreAllLineItems(lineItemQuotes, rates, { daysUntilDeadline, weights });
  void logPriceObservations(state.taskId, scored.map((l) => ({ ...l, scoredQuotes: l.scoredQuotes.filter(isVerifiedQuote) }))); // fire-and-forget, never throws

  // A lead (a web supplier that lists the product but shows no price) is not a priced match,
  // but it is still a result the buyer can act on, so it must not turn the request into "failed".
  const anyMatch = scored.some((liq) => liq.hasMatch || (liq.leads?.length ?? 0) > 0);

  if (!anyMatch) {
    const mode = state.request?.sourceMode ?? "registered";
    const where = nearby !== "anywhere"
      ? ` in your ${nearby}`
      : countries.length > 0 ? ` in ${countries.join(", ")}` : "";
    return {
      lineItemQuotes: scored,
      recommendedPlan: null,
      alternativePlans: [],
      status: "failed" as const,
      failureReason:
        mode === "registered"
          ? `No supplier${where} in the catalog could fulfill any of the requested items.`
          : `No supplier${where} (registered or found on the web) could fulfill any of the requested items.`,
    };
  }

  const { plans, capped } = buildAllPlans(scored);

  // Quotes or leads exist but none can go into a plan (web-only results, or every registered
  // quote is below MOQ/stock). There is nothing to approve, so finish here: the buyer reviews
  // the results and requests quotes directly.
  if (plans.length === 0) {
    return {
      lineItemQuotes: scored,
      recommendedPlan: null,
      alternativePlans: [],
      status: "done" as const,
    };
  }

  const recommendedPlan = plans[0];
  const alternativePlans = capped ? [] : plans.slice(1, 1 + MAX_ALTERNATIVE_PLANS);

  if (capped) {
    recommendedPlan.rationale += " (Large item list — showing the best match found rather than every possible combination.)";
  } else if (recommendedPlan.legs.length === 1 && recommendedPlan.unmatchedItems.length === 0) {
    recommendedPlan.rationale = `${recommendedPlan.legs[0].supplierName} can fulfill your entire order in one place.`;
  } else if (recommendedPlan.unmatchedItems.length === 0) {
    recommendedPlan.rationale = `No single supplier covers everything — best split across ${recommendedPlan.legs.length} suppliers by consolidation and cost.`;
  }

  // If even the best plan is late, say so plainly instead of recommending it silently.
  if (daysUntilDeadline !== undefined && !planMeetsDeadline(recommendedPlan)) {
    recommendedPlan.rationale += " Warning: no combination of suppliers can deliver by the required date.";
  }

  return {
    lineItemQuotes: scored,
    recommendedPlan,
    alternativePlans,
    status: "awaiting_approval" as const,
  };
}