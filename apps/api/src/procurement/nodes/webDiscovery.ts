import type { ProcurementStateType, LineItemQuotes, SupplierLead, SupplierQuote, LineItem, WebReply } from "../state.js";
import { discoverWebQuotes } from "../lib/webSourcing/index.js";
import { composeReply } from "../lib/webSourcing/reply.js";

// "Axme Electronic Pvt Ltd" and "axme electronic" should count as the same company.
const COMPANY_SUFFIXES = /\b(pvt|private|ltd|limited|inc|llc|co|corp|corporation|gmbh|llp)\b\.?/g;
const normName = (s: string) =>
  s.toLowerCase().replace(COMPANY_SUFFIXES, "").replace(/[^a-z0-9]/g, "");

// WEB_REPLY=off switches the conversational summary off without a code change.
const REPLY_ON = process.env.WEB_REPLY !== "off";
const REPLY_TIMEOUT_MS = Number(process.env.WEB_REPLY_TIMEOUT_MS ?? 8_000);

/**
 * Writes the plain-language summary. Never throws and never waits longer than REPLY_TIMEOUT_MS:
 * if the model is slow, the template reply (no model) is used instead.
 */
async function safeReply(
  lineItem: LineItem,
  quotes: SupplierQuote[],
  leads: SupplierLead[]
): Promise<WebReply | undefined> {
  if (!REPLY_ON) return undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), REPLY_TIMEOUT_MS);
    });
    const withModel = await Promise.race([composeReply(lineItem, quotes, leads), timeout]);
    if (withModel) return withModel;
    console.warn(`[webDiscovery] reply for "${lineItem.item}" timed out; using the template reply`);
    return await composeReply(lineItem, quotes, leads, { useModel: false });
  } catch (err) {
    console.warn(`[webDiscovery] reply for "${lineItem.item}" failed:`, err instanceof Error ? err.message : err);
    return undefined;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Adds web-found quotes next to the registered ones. A failure here must never break the
 * request: registered results are already in state, so errors are logged and skipped.
 *
 * - "both": registered quotes stay, web quotes are added (web suppliers that are really a
 *   registered supplier are skipped).
 * - "web": only web results are kept, so a "Web only" search never shows registered suppliers.
 *   (If you prefer the old behaviour, change `base` to always be liq.quotes.)
 *
 * Each line item also gets `webReply`: a short, grounded summary of what the web search found.
 * It describes the web results only, not the registered quotes.
 */
export async function webDiscovery(state: ProcurementStateType) {
  const mode = state.request.sourceMode ?? "registered";
  if (mode === "registered") return { status: "comparing" as const };

  const lineItemQuotes: LineItemQuotes[] = await Promise.all(
    state.lineItemQuotes.map(async (liq) => {
      let web: Awaited<ReturnType<typeof discoverWebQuotes>> = { quotes: [], leads: [] };
      let searchFailed = false;
      try {
        web = await discoverWebQuotes(liq.lineItem, state.request.countries ?? []);
      } catch (err) {
        searchFailed = true;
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

      // No reply when the search itself broke: "I couldn't find it" would be wrong, the search just failed.
      const webReply = searchFailed ? undefined : await safeReply(liq.lineItem, fresh, leads);
      if (webReply) {
        console.log(`[webDiscovery] reply for "${liq.lineItem.item}" (model=${webReply.usedModel}): ${webReply.options.length} option(s)`);
      }

      // hasMatch stays based on priced quotes only: scoring and plans need real prices.
      // The page shows leads separately, so an item with only leads is still displayed.
      return { ...liq, quotes, leads, hasMatch: quotes.length > 0, webReply };
    })
  );

  return { lineItemQuotes, status: "comparing" as const };
}