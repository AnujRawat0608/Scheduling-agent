import type { LineItem, SupplierQuote, SupplierLead } from "../../state.js";
import { getSearchProvider, type SearchHit } from "./search.js";
import { extractOffersFromHit } from "./extract.js";
import { SEEDS, searchSeed, seedsForCountries, type SeedResult } from "./seedSuppliers.js";
import { applyCountryFilter } from "../countryFilter.js";

const MAX_PAGES = Number(process.env.WEB_MAX_PAGES ?? 8);
const CONCURRENCY = Number(process.env.WEB_CONCURRENCY ?? 2);
const STEP_TIMEOUT_MS = Number(process.env.WEB_TIMEOUT_MS ?? 45_000);
const EXTRACT_TIMEOUT_MS = Number(process.env.WEB_EXTRACT_TIMEOUT_MS ?? 180_000);
const MAX_QUOTES_PER_ITEM = Number(process.env.WEB_MAX_QUOTES_PER_ITEM ?? 10);
const MAX_LEADS_PER_ITEM = Number(process.env.WEB_MAX_LEADS_PER_ITEM ?? 8);
// Most results one site can contribute (a store can list several matching products).
const MAX_PER_HOST = Number(process.env.WEB_MAX_PER_HOST ?? 3);
// A second search runs when the first one finds fewer valid quotes than this.
const MIN_QUOTES = Number(process.env.WEB_MIN_QUOTES ?? 3);
// Used in the search queries when the buyer picked NO country, so results lean towards a default region
// (e.g. "India"). When the buyer picks countries, those are used instead.
const REGION = (process.env.WEB_REGION ?? "").trim();

const GENERAL_SEARCH = process.env.WEB_GENERAL_SEARCH !== "off";

// Optional: sites that should never be searched, comma separated (e.g. "pinterest.com,quora.com").
const EXCLUDE_DOMAINS = (process.env.WEB_EXCLUDE_DOMAINS ?? "")
  .split(",")
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean);

// Skip pages that can't contain an offer: articles/listicles and pages with no price-like text.
// Each skipped page saves a model call (time and tokens).
// "Get quote" pages count as price-like so suppliers that only sell on request still reach the extractor.
const NOT_A_SHOP = /\/(blog|articles?|news|guides?|cart|searchpage|search)\b|[?&](q|k|query|keyword)=/i;
const PRICE_LIKE =
  /[$€£₹]|\b(?:rs|inr)\.?\s?\d|\b(usd|inr|eur|gbp|aud|cad)\b|\bprice\b|\b(?:get|request)(?: a)? quote\b|\bmoq\b|\bin stock\b/i;

type Found = { quotes: SupplierQuote[]; leads: SupplierLead[] };
type Provider = NonNullable<ReturnType<typeof getSearchProvider>>;

/**
 * Runs `fn` with an AbortSignal that fires after `ms`. On timeout the underlying request is
 * cancelled (not just ignored), so it stops using credits and connections.
 */
function withTimeout<T>(fn: (signal: AbortSignal) => Promise<T>, ms: number, label: string): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return fn(controller.signal)
    .catch((err) => {
      if (controller.signal.aborted) throw new Error(`${label} timed out after ${ms}ms`);
      throw err;
    })
    .finally(() => clearTimeout(timer));
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return url.toLowerCase();
  }
}

/** True when web sourcing is configured (a search API key exists). */
export function webSourcingAvailable(): boolean {
  return getSearchProvider() !== null;
}

/** Reads the pages that could hold an offer and returns the quotes and leads that pass validation. */
async function readHits(lineItem: LineItem, hits: SearchHit[]): Promise<Found> {
  const candidates = hits.filter((h) => !NOT_A_SHOP.test(h.url) && PRICE_LIKE.test(h.text));
  console.log(`[webSourcing] "${lineItem.item}": ${hits.length} result(s), ${candidates.length} worth reading`);

  const quotes: SupplierQuote[] = [];
  const leads: SupplierLead[] = [];
  for (let i = 0; i < candidates.length; i += CONCURRENCY) {
    const batch = candidates.slice(i, i + CONCURRENCY);
    const settled = await Promise.allSettled(
      batch.map((hit) =>
        withTimeout(() => extractOffersFromHit(lineItem, hit), EXTRACT_TIMEOUT_MS, `extract ${hit.url}`)
      )
    );
    settled.forEach((r, idx) => {
      if (r.status === "fulfilled") {
        quotes.push(...r.value.quotes);
        leads.push(...r.value.leads);
      } else {
        console.warn(
          `[webSourcing] could not read ${batch[idx].url}:`,
          r.reason instanceof Error ? r.reason.message : r.reason
        );
      }
    });
  }
  return { quotes, leads };
}

/**
 * Runs the general web search once per selected country, so one country can't dominate the results.
 * With no country selected it runs a single search using WEB_REGION (or nothing) as before.
 * The page budget (MAX_PAGES) is split across the countries so cost stays about the same.
 * A failing search is logged and skipped; this never throws.
 */
async function searchAcross(
  provider: Provider,
  makeQuery: (region: string) => string,
  countries: string[],
  exclude: string[],
  label: string
): Promise<SearchHit[]> {
  const regions = countries.length > 0 ? countries : [REGION];
  const perRegion = Math.max(3, Math.ceil(MAX_PAGES / regions.length));

  const settled = await Promise.allSettled(
    regions.map((region) =>
      withTimeout(
        (signal) =>
          provider.search(makeQuery(region).replace(/\s+/g, " ").trim(), perRegion, signal, exclude),
        STEP_TIMEOUT_MS * 2,
        `${label} (${region || "worldwide"})`
      )
    )
  );

  const seen = new Set<string>();
  const out: SearchHit[] = [];
  settled.forEach((r, i) => {
    if (r.status === "fulfilled") {
      for (const hit of r.value) {
        if (seen.has(hit.url)) continue;
        seen.add(hit.url);
        out.push(hit);
      }
    } else {
      console.warn(
        `[webSourcing] ${label} failed for ${regions[i] || "worldwide"}:`,
        r.reason instanceof Error ? r.reason.message : r.reason
      );
    }
  });
  return out;
}

/** Searches the curated seed sites (only those in the selected countries) at the same time. One failing site never affects the others. */
async function runSeeds(lineItem: LineItem, countries: string[]): Promise<Found> {
  const seeds = seedsForCountries(countries);
  if (seeds.length === 0) return { quotes: [], leads: [] };

  const settled = await Promise.allSettled(
    seeds.map((seed) =>
      withTimeout((signal) => searchSeed(seed, lineItem, signal), STEP_TIMEOUT_MS * 2, `seed ${seed.domain}`)
    )
  );

  const out: SeedResult = { quotes: [], leads: [] };
  settled.forEach((r, i) => {
    if (r.status === "fulfilled") {
      out.quotes.push(...r.value.quotes);
      out.leads.push(...r.value.leads);
      console.log(
        `[webSourcing] seed ${seeds[i].domain}: ${r.value.quotes.length} quote(s), ${r.value.leads.length} lead(s)`
      );
    } else {
      console.warn(
        `[webSourcing] seed ${seeds[i].domain} failed:`,
        r.reason instanceof Error ? r.reason.message : r.reason
      );
    }
  });
  return out;
}

/**
 * Search the web for suppliers of one line item.
 * Returns validated, unverified quotes (a price was found) and leads (the product is listed but
 * the price is on request). Never throws for a bad page: failures on single pages are skipped.
 *
 * `countries` is the buyer's supplier-country filter. Empty = worldwide (nothing is filtered).
 * When set:
 *  - only seed sites in those countries are searched,
 *  - the general search runs once per country,
 *  - quotes and leads whose supplier country is not in the list (or unknown) are dropped
 *    BEFORE the per-site and per-item limits, so out-of-country results never use up the slots.
 *
 * Sources, all run for every item:
 *  1. Curated seed sites (seedSuppliers.ts), searched directly and in parallel with the general search.
 *  2. A general web search.
 *  3. When fewer than MIN_QUOTES (in-country) quotes were found, a second seller-oriented search
 *     WITHOUT the sites already read, to reach retailers and distributors. Its results are ADDED.
 */
export async function discoverWebQuotes(lineItem: LineItem, countries: string[] = []): Promise<Found> {
  const provider = GENERAL_SEARCH ? getSearchProvider() : null;
  const base = [lineItem.item, lineItem.specifications].filter(Boolean).join(" ");

  /** Country filter. No-op when no country is selected. */
  const keep = <T extends { supplierCountry?: string | null }>(items: T[]): T[] =>
    applyCountryFilter(items, countries);

  // Seeds start right away and run while the general search is in progress.
  const seedPromise = runSeeds(lineItem, countries);

  // Pass 1. If the search itself fails, carry on with no hits so the seeds and pass 2 can still contribute.
  let hits1: SearchHit[] = [];
  if (provider) {
    hits1 = await searchAcross(provider, (region) => `${base} buy price ${region}`, countries, EXCLUDE_DOMAINS, "web search");
  } else if (GENERAL_SEARCH) {
    console.warn("[webSourcing] No search API key set (FIRECRAWL_API_KEY or TAVILY_API_KEY); using seed sites only.");
  }
  const pass1 = await readHits(lineItem, hits1);
  const seeded = await seedPromise;

  const beforeFilter = pass1.quotes.length + seeded.quotes.length;
  let quotes: SupplierQuote[] = keep([...pass1.quotes, ...seeded.quotes]);
  let leads: SupplierLead[] = keep([...pass1.leads, ...seeded.leads]);
  if (countries.length > 0) {
    console.log(
      `[webSourcing] "${lineItem.item}": country filter [${countries.join(", ")}] kept ${quotes.length} of ${beforeFilter} quote(s)`
    );
  }

  // Pass 2: only when there are still fewer than MIN_QUOTES. Skips every site already read.
  if (provider && quotes.length < MIN_QUOTES) {
    const tried = [...new Set([...hits1.map((h) => hostOf(h.url)), ...SEEDS.map((s) => s.domain)])];
    console.log(
      `[webSourcing] "${lineItem.item}": only ${quotes.length} quote(s), searching again without ${tried.join(", ") || "any site"}`
    );
    const hits2 = await searchAcross(
      provider,
      (region) => `${base} ${region} distributor in stock`,
      countries,
      [...EXCLUDE_DOMAINS, ...tried],
      "web search (second pass)"
    );
    const pass2 = await readHits(
      lineItem,
      hits2.filter((h) => !tried.includes(hostOf(h.url)))
    );
    quotes = keep([...quotes, ...pass2.quotes]); // add to the earlier results, don't replace them
    leads = keep([...leads, ...pass2.leads]);
  }

  console.log(
    `[webSourcing] "${lineItem.item}": ${quotes.length} valid quote(s), ${leads.length} lead(s) extracted`
  );

  // Quotes: de-duplicate (same site, same product, same price and currency), keep the most confident
  // first, and let one site contribute at most MAX_PER_HOST results so one big site can't fill the list.
  const seenQuotes = new Set<string>();
  const quotesPerHost = new Map<string, number>();
  const finalQuotes = quotes
    .sort((a, b) => (b.confidence ?? 0) - (a.confidence ?? 0))
    .filter((q) => {
      const host = hostOf(q.sourceUrl!);
      const key = `${host}|${(q.offerItem ?? "").toLowerCase()}|${q.unitPrice}|${q.currency}`;
      if (seenQuotes.has(key)) return false;
      seenQuotes.add(key);
      const n = quotesPerHost.get(host) ?? 0;
      if (n >= MAX_PER_HOST) return false;
      quotesPerHost.set(host, n + 1);
      return true;
    })
    .slice(0, MAX_QUOTES_PER_ITEM);

  // Leads: skip sites that already have a priced quote, de-duplicate by site and product.
  const pricedHosts = new Set(finalQuotes.map((q) => hostOf(q.sourceUrl!)));
  const seenLeads = new Set<string>();
  const leadsPerHost = new Map<string, number>();
  const finalLeads = leads
    .sort((a, b) => b.confidence - a.confidence)
    .filter((l) => {
      const host = hostOf(l.sourceUrl);
      if (pricedHosts.has(host)) return false;
      const key = `${host}|${l.productTitle.toLowerCase()}`;
      if (seenLeads.has(key)) return false;
      seenLeads.add(key);
      const n = leadsPerHost.get(host) ?? 0;
      if (n >= MAX_PER_HOST) return false;
      leadsPerHost.set(host, n + 1);
      return true;
    })
    .slice(0, MAX_LEADS_PER_ITEM);

  return { quotes: finalQuotes, leads: finalLeads };
}