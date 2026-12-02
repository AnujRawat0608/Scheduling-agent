import type { ProcurementStateType, LineItemQuotes, SupplierLead } from "../state.js";
import { discoverWebQuotes } from "../lib/webSourcing/index.js";

// "Axme Electronic Pvt Ltd" and "axme electronic" should count as the same company.
const COMPANY_SUFFIXES = /\b(pvt|private|ltd|limited|inc|llc|co|corp|corporation|gmbh|llp)\b\.?/g;
const normName = (s: string) =>
  s.toLowerCase().replace(COMPANY_SUFFIXES, "").replace(/[^a-z0-9]/g, "");

/**
 * Adds web-found quotes next to the registered ones. A failure here must never break the
 * request: registered results are already in state, so errors are logged and skipped.
 *
 * - "both": registered quotes stay, web quotes are added (web suppliers that are really a
 *   registered supplier are skipped).
 * - "web": only web results are kept, so a "Web only" search never shows registered suppliers.
 *   (If you prefer the old behaviour, change `base` to always be liq.quotes.)
 */
export async function webDiscovery(state: ProcurementStateType) {
  const mode = state.request.sourceMode ?? "registered";
  if (mode === "registered") return { status: "comparing" as const };

  const lineItemQuotes: LineItemQuotes[] = await Promise.all(
    state.lineItemQuotes.map(async (liq) => {
      let web: Awaited<ReturnType<typeof discoverWebQuotes>> = { quotes: [], leads: [] };
      try {
        web = await discoverWebQuotes(liq.lineItem, state.request.countries ?? []);
      } catch (err) {
        console.error(`[webDiscovery] "${liq.lineItem.item}" failed:`, err);
      }

      const base = mode === "web" ? [] : liq.quotes;

      // Skip web results that are really a registered supplier we already have a quote from.
      const known = new Set(base.map((q) => normName(q.supplierName)));
      const fresh = web.quotes.filter((q) => !known.has(normName(q.supplierName)));

      // A lead is dropped if the supplier is registered or already has a priced quote.
      const priced = new Set(fresh.map((q) => normName(q.supplierName)));
      const leads: SupplierLead[] = web.leads.filter((l) => {
        const n = normName(l.supplierName);
        return !known.has(n) && !priced.has(n);
      });

      const quotes = [...base, ...fresh];
      // hasMatch stays based on priced quotes only: scoring and plans need real prices.
      // The page shows leads separately, so an item with only leads is still displayed.
      return { ...liq, quotes, leads, hasMatch: quotes.length > 0 };
    })
  );

  return { lineItemQuotes, status: "comparing" as const };
}