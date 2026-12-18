import type { QuoteScore, SupplierQuote } from "../state.js";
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

export function scoreQuotes(
  quotes: SupplierQuote[],
  quantity: number,
  rates: RateTable,
  buyerCurrency = "INR",
  opts: { daysUntilDeadline?: number; weights?: Weights; quantityStated?: boolean } = {}
): QuoteScore[] {
  const weights = opts.weights ?? WEIGHT_PRESETS.balanced;
  const { daysUntilDeadline } = opts;
  // If the buyer never typed a quantity, MOQ and stock are shown as info, never judged.
  const quantityStated = opts.quantityStated ?? true;

  const prepared = quotes.map((q) => {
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

  // Baselines: prefer quotes the buyer could actually order, then verified ones.
  // A below-MOQ price must not become "the cheapest" for everyone else.
  const orderable = priceable.filter((p) => p.meetsStock && p.meetsMoq);
  const pool = orderable.length > 0 ? orderable : priceable;
  const verifiedPool = pool.filter((p) => isVerifiedQuote(p.q));
  const baseline = verifiedPool.length > 0 ? verifiedPool : pool;
  const minPrice = Math.min(...baseline.map((p) => p.pricing!.converted.total));
  const minLead = Math.min(...baseline.map((p) => effectiveLead(p.q))); // was leadTimeDays

  const scored = prepared.map((p): QuoteScore => {
    if (!p.pricing) return unscored(p);

    const verified = isVerifiedQuote(p.q);
    const total = p.pricing.converted.total;
    const lead = effectiveLead(p.q); // was p.q.leadTimeDays
    const meetsDeadline = daysUntilDeadline == null || lead <= daysUntilDeadline;

    const priceScore = total > 0 ? Math.min(1, minPrice / total) : 1;
    const leadScore = Math.min(1, (minLead + 1) / (lead + 1));
    const trust = verified ? 1 : UNVERIFIED_TRUST * (p.q.confidence ?? DEFAULT_CONFIDENCE);
    const score = (priceScore * weights.price + leadScore * weights.speed) * trust;

    const parts: string[] = [];
    parts.push(
      total <= minPrice ? "Cheapest" : `${(((total - minPrice) / minPrice) * 100).toFixed(0)}% above cheapest`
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

  // 1) priced before unpriced, 2) orderable (MOQ + stock ok) before not, 3) on-time before late,
  // 4) higher score, 5) ties: lower price, then faster.
  const canOrder = (s: QuoteScore) => s.meetsMoq !== false && s.meetsStock !== false;
  scored.sort((a, b) => {
    const aValid = a.score >= 0;
    const bValid = b.score >= 0;
    if (aValid !== bValid) return aValid ? -1 : 1;

    if (canOrder(a) !== canOrder(b)) return canOrder(a) ? -1 : 1;

    const aOn = a.meetsDeadline !== false;
    const bOn = b.meetsDeadline !== false;
    if (aOn !== bOn) return aOn ? -1 : 1;

    if (Math.abs(b.score - a.score) > 1e-9) return b.score - a.score;
    return (a.totalCost ?? Infinity) - (b.totalCost ?? Infinity) || a.leadTimeDays - b.leadTimeDays;
  });

  // Only a verified, on-time, orderable quote can be "best" (best quotes feed plans and orders).
  const best = scored.find(
    (s) => s.score >= 0 && isVerifiedQuote(s) && (s.meetsDeadline ?? true) && canOrder(s)
  );
  if (best) best.isBest = true;
  return scored;
}