import type { QuoteFlag, QuoteScore, SupplierQuote } from "../state.js";
import type { RateTable } from "./fxMath.js";
import { priceQuote } from "./pricing.js";
import { isVerifiedQuote } from "./quoteSource.js";


type Weights = { price: number; speed: number };
export const WEIGHT_PRESETS: Record<string, Weights> = {
  balanced: { price: 0.6, speed: 0.4 },
  cheapest: { price: 0.85, speed: 0.15 },
  fastest: { price: 0.2, speed: 0.8 },
};

/** An unverified quote can never score above this share of an identical verified one. */
const UNVERIFIED_TRUST = 0.8;
const DEFAULT_CONFIDENCE = 0.5;

/** Days until the buyer has the goods: the supplier's lead time plus estimated transit. */
const effectiveLead = (q: SupplierQuote) => q.leadTimeDays + (q.estTransitDays ?? 0);

/** What the buyer actually asked for. Leave a field empty if they didn't state it. */
export type RequestedSpecs = { brand?: string; capacity?: string };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** All sizes such as "64GB" or "1 TB" found anywhere in a value, in GB. */
function capacities(value: unknown): number[] {
  if (typeof value === "string") {
    return Array.from(value.matchAll(/(\d+(?:\.\d+)?)\s*(GB|TB)\b/gi), (m) =>
      Number(m[1]) * (m[2].toUpperCase() === "TB" ? 1000 : 1)
    );
  }
  return value && typeof value === "object" ? Object.values(value).flatMap(capacities) : [];
}

function specFlags(q: SupplierQuote, wanted?: RequestedSpecs): QuoteFlag[] {
  const specs = (q as { productSpecs?: { brand?: string } }).productSpecs;
  const brand = specs?.brand;
  const sizes = capacities(specs);
  const want = capacities(wanted?.capacity)[0];

  const mismatch =
    (!!wanted?.brand && !!brand && norm(brand) !== norm(wanted.brand)) ||
    (want !== undefined && sizes.length > 0 && !sizes.includes(want));
  if (mismatch) return ["spec_mismatch"];

  const unknown = (!!wanted?.brand && !brand) || (want !== undefined && sizes.length === 0);
  return unknown ? ["specs_unconfirmed"] : [];
}

const isMismatch = (q: SupplierQuote) => !!q.flags?.includes("spec_mismatch");
const isUnconfirmed = (q: SupplierQuote) => !!q.flags?.includes("specs_unconfirmed");

export function scoreQuotes(
  quotes: SupplierQuote[],
  quantity: number,
  rates: RateTable,
  buyerCurrency = "INR",
  opts: {
    daysUntilDeadline?: number;
    weights?: Weights;
    quantityStated?: boolean;
    requested?: RequestedSpecs;
  } = {}
): QuoteScore[] {
  const weights = opts.weights ?? WEIGHT_PRESETS.balanced;
  const { daysUntilDeadline, requested } = opts;
  // If the buyer never typed a quantity, MOQ and stock are shown as info, never judged.
  const quantityStated = opts.quantityStated ?? true;

  const prepared = quotes.map((original) => {
    // Drop any old spec flags first, so scoring the same quote again can't keep a stale one.
    const otherFlags = (original.flags ?? []).filter(
      (f) => f !== "spec_mismatch" && f !== "specs_unconfirmed"
    );
    const q = { ...original, flags: [...otherFlags, ...specFlags(original, requested)] };

    try {
      const pricing = priceQuote(q, quantity, rates, buyerCurrency);
      // Web pages rarely state stock or MOQ. "Unknown" must not be treated as "none".
      const meetsStock = !quantityStated || q.stockKnown === false || q.quantityAvailable >= quantity;
      const meetsMoq = !quantityStated || q.moqKnown === false || quantity >= q.moq;
      return { q, pricing, meetsStock, meetsMoq, error: null as string | null };
    } catch (err) {
      return { q, pricing: null, meetsStock: false, meetsMoq: false, error: (err as Error).message };
    }
  });

  // Only a quote that cannot be priced is "unusable" (score -1). MOQ/stock shortfalls stay visible.
  const unscored = (p: (typeof prepared)[number]): QuoteScore => ({
    ...p.q,
    totalCost: null,
    buyerCurrency,
    pricing: null,
    score: -1,
    isBest: false,
    rationale: `Cannot price this quote: ${p.error ?? "unknown error"}`,
  });

  const priceable = prepared.filter((p) => p.pricing);
  if (priceable.length === 0) return prepared.map(unscored);

  // Baselines: prefer the right product, then confirmed specs, then quotes the buyer could
  // actually order, then verified ones. A wrong or unconfirmed product, or a below-MOQ price,
  // must not become "the cheapest" for everyone else.
  const matching = priceable.filter((p) => !isMismatch(p.q));
  const candidates = matching.length > 0 ? matching : priceable;
  const confirmed = candidates.filter((p) => !isUnconfirmed(p.q));
  const checked = confirmed.length > 0 ? confirmed : candidates;
  const orderable = checked.filter((p) => p.meetsStock && p.meetsMoq);
  const pool = orderable.length > 0 ? orderable : checked;
  const verifiedPool = pool.filter((p) => isVerifiedQuote(p.q));
  const baseline = verifiedPool.length > 0 ? verifiedPool : pool;
  const minPrice = Math.min(...baseline.map((p) => p.pricing!.converted.total));
  const minLead = Math.min(...baseline.map((p) => effectiveLead(p.q)));

  const scored = prepared.map((p): QuoteScore => {
    if (!p.pricing) return unscored(p);

    const verified = isVerifiedQuote(p.q);
    const total = p.pricing.converted.total;
    const lead = effectiveLead(p.q);
    const meetsDeadline = daysUntilDeadline == null || lead <= daysUntilDeadline;

    const priceScore = total > 0 ? Math.min(1, minPrice / total) : 1;
    const leadScore = Math.min(1, (minLead + 1) / (lead + 1));
    const trust = verified ? 1 : UNVERIFIED_TRUST * (p.q.confidence ?? DEFAULT_CONFIDENCE);
    const score = (priceScore * weights.price + leadScore * weights.speed) * trust;

    const parts: string[] = [];
    if (isMismatch(p.q)) parts.push("specs differ from your request");
    if (isUnconfirmed(p.q)) parts.push("specs not confirmed");
    parts.push(
      total < minPrice
        ? "lower price"
        : total === minPrice
          ? "Cheapest"
          : `${(((total - minPrice) / minPrice) * 100).toFixed(0)}% above cheapest`
    );
    parts.push(lead <= minLead ? "fastest" : `${lead - minLead}d slower than fastest`);
    if (daysUntilDeadline != null) {
      const slack = daysUntilDeadline - lead;
      parts.push(
        !meetsDeadline
          ? `misses deadline by ${lead - daysUntilDeadline}d`
          : slack === 0
            ? "arrives on deadline day"
            : `arrives ${slack}d before deadline`
      );
    }
    if (!p.meetsMoq) parts.push(`min. order ${p.q.moq} (you need ${quantity})`);
    if (!p.meetsStock) parts.push(`only ${p.q.quantityAvailable} in stock (you need ${quantity})`);
    if (!verified) {
      parts.push(
        `unverified ${p.q.source} quote (${Math.round((p.q.confidence ?? DEFAULT_CONFIDENCE) * 100)}% confidence), confirm with the supplier`
      );
      if (p.q.leadTimeAssumed) parts.push("lead time assumed");
      if (p.q.stockKnown === false) parts.push("stock unconfirmed");
      if (p.q.moqKnown === false) parts.push("MOQ unconfirmed");
      if (p.q.shippingKnown === false) parts.push("shipping not quoted");
    }

    return {
      ...p.q,
      totalCost: total,
      buyerCurrency,
      pricing: p.pricing,
      score,
      meetsDeadline,
      meetsMoq: p.meetsMoq,
      meetsStock: p.meetsStock,
      isBest: false,
      rationale: parts.join(" · "),
    };
  });

  // 1) priced before unpriced, 2) matching specs before mismatched, 3) confirmed before
  // unconfirmed, 4) orderable (MOQ + stock ok) before not, 5) on-time before late,
  // 6) higher score, 7) ties: lower price, then faster.
  const canOrder = (s: QuoteScore) => s.meetsMoq !== false && s.meetsStock !== false;
  scored.sort((a, b) => {
    const aValid = a.score >= 0;
    const bValid = b.score >= 0;
    if (aValid !== bValid) return aValid ? -1 : 1;

    if (isMismatch(a) !== isMismatch(b)) return isMismatch(a) ? 1 : -1;

    if (isUnconfirmed(a) !== isUnconfirmed(b)) return isUnconfirmed(a) ? 1 : -1;

    if (canOrder(a) !== canOrder(b)) return canOrder(a) ? -1 : 1;

    const aOn = a.meetsDeadline !== false;
    const bOn = b.meetsDeadline !== false;
    if (aOn !== bOn) return aOn ? -1 : 1;

    if (Math.abs(b.score - a.score) > 1e-9) return b.score - a.score;
    return (a.totalCost ?? Infinity) - (b.totalCost ?? Infinity) || a.leadTimeDays - b.leadTimeDays;
  });

  // Only a verified, on-time, orderable quote with matching, confirmed specs can be "best"
  // (best quotes feed plans and orders).
  const best = scored.find(
    (s) =>
      s.score >= 0 &&
      !isMismatch(s) &&
      !isUnconfirmed(s) &&
      isVerifiedQuote(s) &&
      (s.meetsDeadline ?? true) &&
      canOrder(s)
  );
  if (best) best.isBest = true;
  return scored;
}