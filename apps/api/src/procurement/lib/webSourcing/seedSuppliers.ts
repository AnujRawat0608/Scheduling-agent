import type { LineItem, SupplierQuote, SupplierLead } from "../../state.js";
import { extractOffersFromHit } from "./extract.js";
import { searchCatalog, warmCatalogs, type CatalogPlatform } from "./catalog.js";
import { matchesCountries } from "./countryFilter.js";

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
  products?: { title: string; url: string; price?: number }[];
};

const FLAMEBACK_PAGE = "https://www.flamebacktech.com/product-page/";
const flamebackRows: [string, string][] = [
  ["3115 KV 400 (12S) / KV 900 (6S) BLDC Drone Motor", "3115-kv-400-12s-kv-900-6s-bldc-drone-motor"],
  ["10025 KV 110 BLDC Drone Motor", "10025-kv-110-bldc-drone-motor"],
  ["3325 KV 380 BLDC Drone Motor", "3325-kv-380-bldc-drone-motor"],
  ["8320 KV 120 BLDC Drone Motor", "8320-kv-120-bldc-drone-motor"],
  ["8106 KV 100 BLDC Drone Motor", "8106-kv-100-bldc-drone-motor"],
  ["6206 KV 300 BLDC Drone Motor", "6206-kv-300-bldc-drone-motor"],
  ["5308 KV 380 BLDC Drone Motor", "5308-kv-380-bldc-drone-motor"],
  ["3106 KV 500 BLDC Drone Motor", "3106-kv-500-bldc-drone-motor"],
  ["2408 KV 2300 BLDC Drone Motor", "2408-kv-2300-bldc-drone-motor"],
  ["2206 KV 1600 BLDC Drone Motor", "2206-kv-1600-bldc-drone-motor"],
  ["1806 KV 3000 BLDC Drone Motor", "1806-kv-3000-bldc-drone-motor"],
  ["1608 KV 3800 BLDC Drone Motor", "1608-kv-3800-bldc-drone-motor"],
  ["1606 KV 3800 BLDC Drone Motor", "1606-kv-3800-bldc-drone-motor"],
  ["2415 KV 850 / 1200 BLDC Drone Motor", "2415-bldc-drone-motor"],
  ["3120 KV 500 / 1000 BLDC Drone Motor", "3120-bldc-drone-motor"],
  ["4006 KV 320 / 380 BLDC Drone Motor", "4006-bldc-motor"],
  ["6220 KV 120 / 150 BLDC Drone Motor", "6220-bldc-motor"],
  ["4220 KV 400 / 600 BLDC Motor", "4220-kv-600-bldc-motor"],
  ["2-4S 30A Electronic Speed Controller", "2-4s-30a-electronic-speed-controller"],
  ["3-6S 45A Electronic Speed Controller", "3-6s-45a-electronic-speed-controller"],
  ["3-8S 60A Electronic Speed Controller", "3-8s-60a-electronic-speed-controller"],
  ["6-14S 80A Electronic Speed Controller", "6-14s-80a-electronic-speed-controller"],
  ["Flameback Vector Tactical IMU", "flameback-vector-tactical-imu"],
  ["FlameVector Tactical IMU (Fortified)", "flamevector-tactical-imu-fortified"],
  ["3011 X8+ Foldable Propeller", "3011-x8-foldable-propeller"],
  ["2480 X6+ Foldable Propeller", "2480-x6-foldable-propeller"],
];
const flamebackProducts = flamebackRows.map(([title, slug]) => ({ title, url: FLAMEBACK_PAGE + slug }));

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
  domain: "kdedirect.com",
  name: "KDE Direct",
  country: "USA",
  currency: "USD",
  platform: "shopify",
},
{
  domain: "modalai.com",
  name: "ModalAI",
  country: "USA",
  currency: "USD",
  platform: "shopify",
},

{
  domain: "quanteonworld.com",
  name: "Quanteon World",
  country: "India",
  currency: "INR",
  platform: "woocommerce",
},
{
  domain: "uavgarage.com",
  name: "UAVGarage",
  country: "India",
  currency: "INR",
  platform: "woocommerce",
  contactEmail: "sales@uavgarage.com",
},
{
    domain: "welkinrim.com",
    name: "Welkinrim Technologies",
    country: "India", // TODO: fill in once confirmed
    currency: "INR", // TODO: fill in once confirmed
    platform: "scrape",
    catalogUrl: "https://www.welkinrim.com/products/haemng-3df7b444",
},

{
  domain: "sequremall.com",
  name: "Sequre Mall",
  country: "USD",
  currency: "USD",
  platform: "shopify",    
},

{
  domain: "rotorriot.com",
  name: "Rotor Riot",
  country: "USA",
  currency: "USD",
  platform: "shopify",
},

{
  domain: "allient.com",
  name: "Allient",
  country: "USA",
  currency: "USD",
  platform: "woocommerce",
},
{
domain: "nwblue.com", //NDA Compliant
  name: "NW Blue",
  country: "USA",
  currency: "USD",
  platform: "shopify",

},

{
  domain: "flamebacktech.com",
  name: "Flameback Tech",
  country: "India",
  currency: "INR",
  platform: "manual",
  products: flamebackProducts,
  contactEmail: "hello@flamebacktech.com",   // shown publicly on their site
},
{
  domain: "baskaerospace.com.au",
  name: "Bask Aerospace",
  country: "Australia",
  currency: "AUD",
  platform: "woocommerce",

},

{
  domain: "www.aerodinecomposites.com",
  name: "Aerodine Composites",
  country: "USA",
  currency: "USD",
  platform: "woocommerce",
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
    // Use the name from our own list so the same supplier is never shown under two spellings.
  return {
    quotes: quotes.map((q) => ({ ...q, supplierName: seed.name, supplierCountry: seed.country })),
    leads: leads.map((l) => ({ ...l, supplierName: seed.name, supplierCountry: seed.country })),
  };
}

/* ---------- entry point ---------- */

export async function searchSeed(seed: SeedSupplier, lineItem: LineItem, signal: AbortSignal): Promise<SeedResult> {
  if (seed.platform === "scrape") return scrapeSeed(seed, lineItem, signal);
  return searchCatalog({ ...seed, platform: seed.platform }, lineItem);
}

/** Seeds to search for this request. No countries selected = all seeds. */
export function seedsForCountries(countries: string[]): SeedSupplier[] {
  return countries.length === 0 ? SEEDS : SEEDS.filter((s) => matchesCountries(s.country, countries));
}
