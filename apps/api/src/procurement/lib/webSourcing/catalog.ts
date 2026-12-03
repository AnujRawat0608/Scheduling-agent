import type { LineItem, SupplierQuote, SupplierLead, QuoteFlag } from "../../state.js";
import { DEFAULT_LEAD_TIME_DAYS } from "./extract.js";
import { missingQualifier } from "./offerChecks.js";

/**
 * Local catalogue of the curated supplier sites.
 *
 * Instead of asking a supplier's site (or an LLM) about every request, each supplier's whole
 * product list is downloaded once, kept in memory, and searched locally. A search is then a
 * string match: instant, no LLM tokens, no scraping credits, and it still works when the
 * supplier's site is slow.
 *
 * Works for any store that publishes its product list as JSON:
 *  - "shopify":     /products.json
 *  - "woocommerce": /wp-json/wc/store/v1/products (WooCommerce Store API, enabled on most stores)
 *
 * Refresh: a catalogue younger than WEB_CATALOG_TTL_MIN (default 6 hours) is used as is. An older
 * one is still used right away while a fresh copy loads in the background, so a search never
 * waits for a refresh. Only the very first load after a server start waits.
 *
 * Prices and stock are "as of the last refresh", so keep the TTL in hours, not days.
 *
 * Out-of-stock products are kept in the catalogue and shown (flagged "out_of_stock", lower
 * confidence) so the buyer still learns that the supplier sells the product. Set
 * WEB_SHOW_OUT_OF_STOCK=off to leave them out of search results.
 */

const DEBUG = process.env.WEB_DEBUG === "true";
const TTL_MS = Number(process.env.WEB_CATALOG_TTL_MIN ?? 360) * 60_000;
const LOAD_TIMEOUT_MS = Number(process.env.WEB_CATALOG_LOAD_TIMEOUT_MS ?? 30_000);
const SHOW_OUT_OF_STOCK = process.env.WEB_SHOW_OUT_OF_STOCK !== "off";
const MAX_PAGES = Number(process.env.WEB_CATALOG_MAX_PAGES ?? 30);

export type CatalogPlatform = "shopify" | "woocommerce" | "manual";

/** The part of a seed supplier the catalogue needs (kept here so this file imports nothing from seeds.ts). */
export type CatalogSeed = {
  domain: string;
  name: string;
  country: string | null;
  currency: string | null;
  platform: CatalogPlatform;
  /** Public sales/enquiry email, if the supplier shows one. Makes the "Request quote" button open an email. */
  contactEmail?: string;
  /** For platform "manual": the products to match against. Add `price` only if the supplier publishes one. */
products?: { title: string; url: string; price?: number }[];
};

export type CatalogItem = {
  title: string;
  url: string; // absolute
  price: number | null; // null = listed without a price
  currency: string | null;
  inStock: boolean;
};

type CacheEntry = { at: number; items: CatalogItem[] };
const cache = new Map<string, CacheEntry>();
const loading = new Map<string, Promise<CatalogItem[]>>(); // one load per site at a time

/* ---------- matching (also used by seeds.ts) ---------- */

const norm = (s: string) => s.toLowerCase().replace(/æ/g, "ae");

// "HÆMNG1550", "XT-60" and "XT60" all split the same way: letter runs and digit runs.
// "380KV" and "KV380" both become "380" and "kv".
const STOP = new Set(["for", "the", "and", "with", "of", "to", "in", "on", "an", "from", "need", "buy", "suppliers", "supplier"]);
// Words that describe the context, not the product. Helpful but never required.
const CONTEXT = new Set(["drone", "uav", "uas", "fpv", "quadcopter", "multirotor"]);

// "motors" -> "motor", "drones" -> "drone". Tokens with digits (2306, 4500kv) are left alone.
const stem = (t: string) => (/\d/.test(t) || t.length <= 3 || t.endsWith("ss") ? t : t.replace(/s$/, ""));

const toks = (s: string) =>
  (norm(s).match(/[a-z]+|\d+/g) ?? [])
    .filter((t) => t.length >= 2 || /\d/.test(t))
    .map(stem);

export function titleMatches(request: string, title: string): boolean {
  const r = toks(request).filter((x) => !STOP.has(x));
  const t = new Set(toks(title));

  // Every model token (digits) must be in the title.
  if (r.filter((x) => /\d/.test(x)).some((m) => !t.has(m))) return false;

  // The product words (motor, charger, ...) must be there. "drone", "uav" etc. are optional.
  const required = r.filter((x) => !/\d/.test(x) && !CONTEXT.has(x));
  if (required.length > 0) {
    const hits = required.filter((x) => t.has(x)).length;
    return required.length <= 2 ? hits === required.length : hits >= Math.ceil(required.length * 0.6);
  }

  // Request was only model numbers or context words: old rule.
  return r.filter((x) => t.has(x)).length >= Math.min(2, r.length);
}

/* ---------- loaders ---------- */

const decode = (s: string) =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&#8211;|&ndash;/g, "-")
    .replace(/&#8243;|&#8217;/g, "'")
    .replace(/&#215;/g, "x");

/**
 * Fetches JSON. A failure is logged with the reason (so a store that has switched its API off is
 * easy to spot) and returns null, which ends the page loop for that site.
 */
async function getJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(LOAD_TIMEOUT_MS),
      headers: { Accept: "application/json" },
    });
    if (!res.ok) {
      console.warn(`[catalog] ${url} returned HTTP ${res.status}`);
      return null;
    }
    return (await res.json()) as T;
  } catch (err) {
    console.warn(`[catalog] ${url} failed:`, err instanceof Error ? err.message : err);
    return null;
  }
}

async function loadShopify(seed: CatalogSeed): Promise<CatalogItem[]> {
  const items: CatalogItem[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const data = await getJson<{ products?: any[] }>(`https://${seed.domain}/products.json?limit=250&page=${page}`);
    const batch = data?.products ?? [];
    if (batch.length === 0) break;
    for (const p of batch) {
      if (!p?.title || !p?.handle) continue;

      // The price lives on the variants. In stock = at least one variant can be bought
      // (a product with no variants at all is treated as in stock).
      const variants: any[] = p.variants ?? [];
      const toPrice = (v: any) => Number(v.price);
      const valid = (n: number) => Number.isFinite(n) && n > 0;
      const inStockPrices = variants.filter((v) => v.available !== false).map(toPrice).filter(valid);
      const inStock = inStockPrices.length > 0 || variants.length === 0;
      // Out of stock: still show the price (cheapest variant) so the buyer can compare.
      const prices = inStock ? inStockPrices : variants.map(toPrice).filter(valid);

      items.push({
        title: decode(String(p.title)),
        url: `https://${seed.domain}/products/${p.handle}`,
        price: prices.length > 0 ? Math.min(...prices) : null,
        currency: seed.currency,
        inStock,
      });
    }
    if (batch.length < 250) break;
  }
  return items;
}

async function loadWoo(seed: CatalogSeed): Promise<CatalogItem[]> {
  const items: CatalogItem[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const batch =
      (await getJson<any[]>(`https://${seed.domain}/wp-json/wc/store/v1/products?per_page=100&page=${page}`)) ?? [];
    if (!Array.isArray(batch) || batch.length === 0) break;
    for (const p of batch) {
      if (!p?.name || !p?.permalink) continue;
      // Store API prices are integers in the currency's smallest unit (e.g. 164900 = 1649.00).
      // `price` is the current price (the sale price when the product is on sale).
      const minor = Number(p.prices?.currency_minor_unit ?? 2);
      const raw = Number(p.prices?.price);
      const price = Number.isFinite(raw) && raw > 0 ? raw / 10 ** minor : null;
      items.push({
        title: decode(String(p.name)),
        url: String(p.permalink),
        price,
        currency: (p.prices?.currency_code as string | undefined) ?? seed.currency,
        inStock: p.is_in_stock !== false,
      });
    }
    if (batch.length < 100) break;
  }
  return items;
}

function loadManual(seed: CatalogSeed): CatalogItem[] {
  return (seed.products ?? []).map((p) => ({
    title: p.title,
    url: p.url,
    price: p.price ?? null,
    currency: seed.currency,
    inStock: true,
  }));
}

async function loadCatalog(seed: CatalogSeed): Promise<CatalogItem[]> {
  const started = Date.now();
  const items =
    seed.platform === "manual"
      ? loadManual(seed)
      : seed.platform === "shopify"
        ? await loadShopify(seed)
        : await loadWoo(seed);
  const outOfStock = items.filter((i) => !i.inStock).length;
  console.log(
    `[catalog] ${seed.domain}: loaded ${items.length} product(s) (${outOfStock} out of stock) in ${Date.now() - started}ms`
  );
  return items;
}

/* ---------- cache ---------- */

function refresh(seed: CatalogSeed): Promise<CatalogItem[]> {
  let pending = loading.get(seed.domain);
  if (!pending) {
    pending = loadCatalog(seed)
      .then((items) => {
        // An empty result (site down, endpoint turned off) never replaces a catalogue we already have.
        if (items.length > 0) cache.set(seed.domain, { at: Date.now(), items });
        return items;
      })
      .finally(() => loading.delete(seed.domain));
    loading.set(seed.domain, pending);
  }
  return pending;
}

export async function getCatalog(seed: CatalogSeed): Promise<CatalogItem[]> {
  const cached = cache.get(seed.domain);
  if (cached && Date.now() - cached.at < TTL_MS) return cached.items;

  if (cached) {
    // Stale: answer from the old copy now and refresh behind the scenes.
    refresh(seed).catch((err) =>
      console.warn(`[catalog] ${seed.domain}: background refresh failed:`, err instanceof Error ? err.message : err)
    );
    return cached.items;
  }
  return refresh(seed); // first load: wait for it
}

/** Loads the catalogues ahead of the first search (call once when the server starts). */
export async function warmCatalogs(seeds: CatalogSeed[]): Promise<void> {
  const results = await Promise.allSettled(seeds.map((s) => getCatalog(s)));
  results.forEach((r, i) => {
    if (r.status === "rejected") {
      console.warn(
        `[catalog] ${seeds[i].domain}: warm-up failed:`,
        r.reason instanceof Error ? r.reason.message : r.reason
      );
    }
  });
}

/* ---------- search ---------- */

export type CatalogResult = { quotes: SupplierQuote[]; leads: SupplierLead[] };

/** Matches the request against a supplier's cached catalogue. No network call unless the catalogue isn't loaded yet. */
export async function searchCatalog(seed: CatalogSeed, lineItem: LineItem): Promise<CatalogResult> {
  const items = await getCatalog(seed);
  const request = [lineItem.item, lineItem.specifications].filter(Boolean).join(" ");
  const matches = items.filter(
    (i) =>
      titleMatches(request, i.title) &&
      !missingQualifier(request, i.title) &&
      (SHOW_OUT_OF_STOCK || i.inStock)
  );

  if (DEBUG) console.log(`[catalog] ${seed.domain}: "${request}" -> ${matches.length} of ${items.length} product(s)`);

  const now = new Date().toISOString();
  const quotes: SupplierQuote[] = [];
  const leads: SupplierLead[] = [];

  for (const m of matches) {
    if (m.price == null) {
      // Listed without a price. Only worth showing when it can actually be bought.
      if (!m.inStock) continue;
      leads.push({
        supplierName: seed.name,
        supplierCountry: seed.country,
        productTitle: m.title,
        sourceUrl: m.url,
        contactEmail: seed.contactEmail,
        confidence: 0.6,
        fetchedAt: now,
      });
      continue;
    }

    const flags: QuoteFlag[] = m.inStock ? [] : ["out_of_stock"];
    quotes.push({
      supplierName: seed.name,
      supplierId: null,
      supplierRegion: null,
      supplierCountry: seed.country,
      offerItem: m.title,
      unitPrice: m.price,
      currency: m.currency ?? seed.currency ?? "INR",
      quantityAvailable: 0,
      stockKnown: false,
      leadTimeDays: DEFAULT_LEAD_TIME_DAYS,
      leadTimeAssumed: true,
      shippingCost: 0,
      shippingKnown: false,
      moq: 1,
      moqKnown: false,
      taxType: null,
      taxRate: null,
      taxInclusive: false,
      respondedAt: now,
      source: "web",
      sourceUrl: m.url,
      fetchedAt: now,
      contactEmail: seed.contactEmail,
      flags,
      // The price comes from the store's own data, not from a model reading page text.
      // Out-of-stock listings rank lower.
      confidence: m.inStock ? 0.85 : 0.5,
    });
  }
  return { quotes, leads };
}