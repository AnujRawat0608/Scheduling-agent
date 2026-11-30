import type { LineItem, SupplierQuote, SupplierLead } from "../../state.js";
import { extractOffersFromHit } from "./extract.js";
import { searchCatalog, warmCatalogs, type CatalogPlatform } from "./catalog.js";

/**
 * Curated supplier sites that are always checked for web searches, on top of the general search.
 *
 * To add a supplier, add one entry below. Pick the platform like this:
 *  1. Open https://<domain>/products.json in a browser. JSON with "products" -> "shopify".
 *  2. Else open https://<domain>/wp-json/wc/store/v1/products. JSON list -> "woocommerce".
 *  3. Otherwise -> "scrape" (slower: the page is scraped and read by the LLM).
 *
 * "shopify" and "woocommerce" suppliers are downloaded once into a local catalogue (catalog.ts)
 * and searched locally, so they cost no tokens and answer instantly after the first load.
 *
 * The hosts below come from this file, never from user input, so fetching them directly does not
 * open a request-forgery hole. Do not build these URLs from anything a buyer types.
 */
export type SeedSupplier = {
  domain: string;
  name: string;
  country: string | null; // full country name; used by the route risk check. Fill in when you know it.
  currency: string | null; // currency the site prices in (needed for "shopify" sites)
  platform: CatalogPlatform | "scrape";
  catalogUrl?: string; // page to scrape, for "scrape" sites
  contactEmail?: string;
};

const ALL_SEEDS: SeedSupplier[] = [
  {
    domain: "zerodrag.in",
    name: "Zerodrag",
    country: "India",
    currency: "INR",
    platform: "shopify",
  },
  {
  domain: "vegadrones.in",   // or "vegadrones.in", whichever returned the JSON
  name: "Vega Drones",
  country: "India",
  currency: "INR",
  platform: "woocommerce",
},

{
  domain: "quanteonworld.com",
  name: "Quanteon World",
  country: "India",
  currency: "INR",
  platform: "woocommerce",
},
  {
    domain: "welkinrim.com",
    name: "Welkinrim Technologies",
    country: null, // TODO: fill in once confirmed
    currency: null,
    platform: "scrape",
    catalogUrl: "https://www.welkinrim.com/products/haemng-3df7b444",
  },
];

// WEB_SEEDS=off switches the seed list off (useful for comparing against the plain search).
export const SEEDS: SeedSupplier[] = process.env.WEB_SEEDS === "off" ? [] : ALL_SEEDS;

const DEBUG = process.env.WEB_DEBUG === "true";
const PAGE_TTL_MS = Number(process.env.WEB_CATALOG_TTL_MIN ?? 360) * 60_000;

export type SeedResult = { quotes: SupplierQuote[]; leads: SupplierLead[] };

/** Loads every catalogue ahead of the first search. Call once when the server starts (optional). */
export function warmSeedCatalogs(): Promise<void> {
  const catalogSeeds = SEEDS.flatMap((s) => (s.platform === "scrape" ? [] : [{ ...s, platform: s.platform }]));
  return warmCatalogs(catalogSeeds);
}

/* ---------- platform: scrape (no JSON catalogue available) ---------- */

const pageCache = new Map<string, { at: number; text: string }>();

/** Renders a page (JavaScript included) and returns it as markdown, cached so repeat searches don't re-scrape. */
async function scrapeMarkdown(url: string, signal: AbortSignal): Promise<string> {
  const cached = pageCache.get(url);
  if (cached && Date.now() - cached.at < PAGE_TTL_MS) return cached.text;

  const key = process.env.FIRECRAWL_API_KEY;
  if (!key) return "";
  // Check Firecrawl's docs for current field names.
  const res = await fetch("https://api.firecrawl.dev/v2/scrape", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({ url, formats: ["markdown"], waitFor: 2000 }),
    signal,
  });
  if (!res.ok) throw new Error(`Scrape failed (${res.status}) for ${url}`);
  const data = (await res.json()) as { data?: { markdown?: string } };
  const text = data.data?.markdown ?? "";
  if (text) pageCache.set(url, { at: Date.now(), text });
  return text;
}

async function scrapeSeed(seed: SeedSupplier, lineItem: LineItem, signal: AbortSignal): Promise<SeedResult> {
  const url = seed.catalogUrl ?? `https://${seed.domain}`;
  const text = await scrapeMarkdown(url, signal);
  if (DEBUG) {
    console.log(`[seed] ${seed.domain}: ${text.length} chars. start: ${JSON.stringify(text.slice(0, 500))}`);
  }
  if (!text) return { quotes: [], leads: [] };

  const { quotes, leads } = await extractOffersFromHit(lineItem, { url, title: seed.name, text });
  // Use the name from our own list so the same supplier is never shown under two spellings.
  return {
    quotes: quotes.map((q) => ({ ...q, supplierName: seed.name, supplierCountry: seed.country })),
    leads: leads.map((l) => ({ ...l, supplierName: seed.name })),
  };
}

/* ---------- entry point ---------- */

export async function searchSeed(seed: SeedSupplier, lineItem: LineItem, signal: AbortSignal): Promise<SeedResult> {
  if (seed.platform === "scrape") return scrapeSeed(seed, lineItem, signal);
  return searchCatalog({ ...seed, platform: seed.platform }, lineItem);
}