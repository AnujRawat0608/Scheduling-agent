// Put this at apps/web/components/PriceFreshness.tsx
//
// Shows how fresh a registered supplier's price is, under the unit price in the buyer's table.
// Web results don't use it (they are already marked unverified).

const STALE_AFTER_DAYS = 30;

type FreshnessInput = {
  respondedAt?: string;
  productSpecs?: { priceValidUntil?: string | null } | null;
};

type Freshness = {
  text: string;
  tone: "ok" | "warn" | "bad";
  title: string;
};

const localToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

// Date-only strings ("2026-10-12") are parsed as UTC by `new Date()`, which can show the
// previous day in some timezones. Parse them as local dates instead.
function formatDay(value: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(value);
  return Number.isNaN(d.getTime())
    ? value
    : d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

/** Works out the label for a quote. Returns null when there is nothing worth showing. */
export function getFreshness(q: FreshnessInput): Freshness | null {
  // The supplier set an end date for this price and it has passed.
  const validUntil = q.productSpecs?.priceValidUntil;
  if (validUntil && validUntil < localToday()) {
    return { text: "Price validity ended", tone: "bad", title: `Valid until ${formatDay(validUntil)}` };
  }

  const t = q.respondedAt ? new Date(q.respondedAt).getTime() : NaN;
  if (Number.isNaN(t)) return null;
  const days = Math.floor((Date.now() - t) / 86_400_000);
  if (days < 0) return null;

  const text =
    days === 0
      ? "Updated today"
      : days === 1
        ? "Updated yesterday"
        : days < 60
          ? `Updated ${days}d ago`
          : `Updated ${Math.floor(days / 30)} months ago`;
  const stale = days > STALE_AFTER_DAYS;

  return {
    text,
    tone: stale ? "warn" : "ok",
    title: `${new Date(t).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}${
      stale ? ". Confirm the price with the supplier." : ""
    }`,
  };
}

const TONE_CLASS: Record<Freshness["tone"], string> = {
  ok: "text-neutral-400",
  warn: "font-medium text-amber-600",
  bad: "font-medium text-red-600",
};

/** Small line for under the unit price. Renders nothing when there is no date to show. */
export function PriceFreshness({ quote }: { quote: FreshnessInput }) {
  const f = getFreshness(quote);
  if (!f) return null;
  return (
    <div title={f.title} className={`mt-0.5 font-sans text-[10px] ${TONE_CLASS[f.tone]}`}>
      {f.text}
    </div>
  );
}