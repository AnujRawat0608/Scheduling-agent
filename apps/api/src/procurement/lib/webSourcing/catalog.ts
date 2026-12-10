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
 *
 * Matching has three outcomes: "exact", "close" (same family, one soft difference such as an
 * extra "Plus"), and "none" (a different product, never shown). Close matches are shown as
 * quotes flagged "close_match" with notes saying what differs.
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

export type CatalogVariant = { title: string; price: number | null; inStock: boolean };

export type CatalogItem = {
  title: string;
  url: string; // absolute
  price: number | null; // null = listed without a price
  currency: string | null;
  inStock: boolean;
  variants?: CatalogVariant[]; // only set when a product has 2+ variants (Shopify)
  priceVaries?: boolean; // WooCommerce variable product with a price range
};

type CacheEntry = { at: number; items: CatalogItem[] };
const cache = new Map<string, CacheEntry>();
const loading = new Map<string, Promise<CatalogItem[]>>(); // one load per site at a time

/* ---------- matching (also used by seeds.ts) ---------- */
const norm = (s: string) =>
  s.toLowerCase().replace(/æ/g, "ae").replace(/electronic speed controller/g, "esc");

// "HÆMNG1550", "XT-60" and "XT60" all split the same way: letter runs and digit runs.
// "380KV" and "KV380" both become "380" and "kv".
const STOP = new Set(["for", "the", "and", "with", "of", "to", "in", "on", "an", "from", "need", "buy", "suppliers", "supplier"]);
// Words that describe the context, not the product. Helpful but never required.
const CONTEXT = new Set(["drone", "uav", "uas", "fpv", "quadcopter", "multirotor"]);

// "motors" -> "motor", "drones" -> "drone". Tokens with digits (2306, 4500kv) are left alone.
const stem = (t: string) => (/\d/.test(t) || t.length <= 3 || t.endsWith("ss") ? t : t.replace(/s$/, ""));

// Hard rules: a mismatch means a different product. Never shown.
const HARD_CRITICAL = new Set(["cw", "ccw"]);
// Soft rules: a mismatch means "same family, different version". Shown as a labeled close match.
const SOFT_CRITICAL_WORDS = ["plus", "pro", "max", "lite", "mini", "micro", "nano", "se"];
const SOFT_CRITICAL = new Set(SOFT_CRITICAL_WORDS.map(stem));
// Variant words: if the TITLE has one the request did not ask for, it is a different version.
const VARIANT_WORD_LIST = ["plus", "pro", "max", "lite", "mini", "se", "ultra"];
const VARIANT_WORDS = new Set(VARIANT_WORD_LIST.map(stem));
// Accessories: rejected unless the request itself contains the word.
const ACCESSORY = new Set(
  ["carrier", "case", "enclosure", "cable", "mount", "bracket", "adapter", "holder", "cover", "stand"].map(stem)
);

// Product types. If the request names one, the main part of the title must be the same type.
const NOUN: Record<string, string> = {
  motor: "motor", propeller: "prop", prop: "prop", esc: "esc",
  battery: "battery", batterie: "battery", charger: "charger", camera: "camera",
  gps: "gps", servo: "servo", receiver: "receiver", transmitter: "transmitter",
};
const nounsOf = (tokens: string[]) => new Set(tokens.map((x) => NOUN[x]).filter(Boolean) as string[]);
// "Board + USB Cable" or "Motor with Prop" is a bundle, not an accessory: only look at the part before it.
const mainPart = (title: string) => title.split(/\s\+\s|\s(?:with|w\/|including)\s/i)[0];

// stemmed token -> readable word, for the notes shown to the buyer ("plu" -> "plus")
const READABLE = new Map([...SOFT_CRITICAL_WORDS, ...VARIANT_WORD_LIST].map((w) => [stem(w), w] as [string, string]));
const say = (x: string) => READABLE.get(x) ?? x;

export type TitleMatch = { tier: "exact" | "close" | "none"; notes: string[] };
const NONE: TitleMatch = { tier: "none", notes: [] };

const toks = (s: string) =>
  (norm(s).match(/[a-z]+|\d+/g) ?? [])
    .filter((t) => t.length >= 2 || /\d/.test(t))
    .map(stem);

export function matchTitle(request: string, title: string): TitleMatch {
  const r = toks(request).filter((x) => !STOP.has(x));
  const t = new Set(toks(title));
  const rSet = new Set(r);

  // Hard rejects: wrong rotation, accessory, or a model number that isn't in the title.
  if (r.some((x) => HARD_CRITICAL.has(x) && !t.has(x))) return NONE;
  for (const w of toks(mainPart(title))) if (ACCESSORY.has(w) && !rSet.has(w)) return NONE;
    // Hard reject: the buyer asked for one type of product (motor, propeller, ...) and the title is another.
  const wantNouns = nounsOf(r);
  if (wantNouns.size > 0) {
    const haveNouns = nounsOf(toks(mainPart(title)));
    for (const n of wantNouns) if (!haveNouns.has(n)) return NONE;
  }
  if (r.filter((x) => /\d/.test(x)).some((m) => !t.has(m))) return NONE;

  // The product words (motor, charger, ...) must be there. "drone", "uav" etc. are optional.
  const required = r.filter((x) => !/\d/.test(x) && !CONTEXT.has(x) && !SOFT_CRITICAL.has(x));
  if (required.length > 0) {
    const hits = required.filter((x) => t.has(x)).length;
    const ok = required.length <= 2 ? hits === required.length : hits >= Math.ceil(required.length * 0.6);
    if (!ok) return NONE;
  } else if (r.filter((x) => t.has(x)).length < Math.min(2, r.length)) {
    return NONE; // request was only model numbers or context words
  }

  // Soft differences make it a close match instead of an exact one.
  const notes: string[] = [];
  for (const x of r) if (SOFT_CRITICAL.has(x) && !t.has(x)) notes.push(`title lacks "${say(x)}"`);
  for (const w of t) if (VARIANT_WORDS.has(w) && !rSet.has(w)) notes.push(`title adds "${say(w)}"`);
  const unique = [...new Set(notes)];
  return { tier: unique.length > 0 ? "close" : "exact", notes: unique };
}

/** Plain yes/no for other files: exact matches only. */
export const titleMatches = (request: string, title: string) => matchTitle(request, title).tier === "exact";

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

      const allVariants: CatalogVariant[] = variants.map((v) => ({
        title: decode(String(v.title ?? "")),
        price: valid(toPrice(v)) ? toPrice(v) : null,
        inStock: v.available !== false,
      }));

      items.push({
        title: decode(String(p.title)),
        url: `https://${seed.domain}/products/${p.handle}`,
        price: prices.length > 0 ? Math.min(...prices) : null,
        currency: seed.currency,
        inStock,
        variants: allVariants.length > 1 ? allVariants : undefined,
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
      const range = p.prices?.price_range;
      const priceVaries = !!range && String(range.min_amount) !== String(range.max_amount);

      items.push({
        title: decode(String(p.name)),
        url: String(p.permalink),
        price,
        currency: (p.prices?.currency_code as string | undefined) ?? seed.currency,
        inStock: p.is_in_stock !== false,
        priceVaries,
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

/** Picks the price and stock of the variant the buyer asked for. `varies` = we could not tell which one. */
function resolveVariant(item: CatalogItem, request: string) {
  const vs = item.variants;
  if (!vs || vs.length < 2) {
    return { price: item.price, inStock: item.inStock, varies: item.priceVaries === true };
  }
  const allPrices = new Set(vs.map((v) => v.price).filter((p): p is number => p != null));
  if (allPrices.size <= 1) {
    return { price: [...allPrices][0] ?? null, inStock: vs.some((v) => v.inStock), varies: false };
  }

  const r = toks(request);
  const scored = vs.map((v) => {
    const vt = new Set(toks(v.title));
    return { v, score: r.filter((x) => vt.has(x)).length };
  });
  const best = Math.max(...scored.map((s) => s.score));
  const top = best > 0 ? scored.filter((s) => s.score === best).map((s) => s.v) : [];
  const topPrices = [...new Set(top.map((v) => v.price).filter((p): p is number => p != null))];

  if (topPrices.length === 1) {
    return { price: topPrices[0], inStock: top.some((v) => v.inStock), varies: false };
  }
  // Could not single out one variant: show the lowest price but say so.
  return { price: Math.min(...allPrices), inStock: vs.some((v) => v.inStock), varies: true };
}

/** Matches the request against a supplier's cached catalogue. No network call unless the catalogue isn't loaded yet. */
export async function searchCatalog(seed: CatalogSeed, lineItem: LineItem): Promise<CatalogResult> {
  const items = await getCatalog(seed);
  const request = [lineItem.item, lineItem.specifications].filter(Boolean).join(" ");
  const matches = items
    .filter((i) => SHOW_OUT_OF_STOCK || i.inStock)
    .map((item) => {
      const m = matchTitle(request, item.title);
      const q = missingQualifier(request, item.title);
      const tier: "exact" | "close" | "none" = m.tier === "none" ? "none" : q ? "close" : m.tier;
      const notes = [...new Set(q ? [...m.notes, `title lacks "${q}"`] : m.notes)];
      return { item, tier, notes };
    })
    .filter((x) => x.tier !== "none");


  if (DEBUG) console.log(`[catalog] ${seed.domain}: "${request}" -> ${matches.length} of ${items.length} product(s)`);

  const now = new Date().toISOString();
  const quotes: SupplierQuote[] = [];
  const leads: SupplierLead[] = [];

  for (const { item: m, tier, notes } of matches) {
    const pv = resolveVariant(m, request);

    if (pv.price == null) {
      // Listed without a price. Only worth showing when it can actually be bought,
      // and only for exact matches (a close match with no price isn't worth a lead).
      if (!pv.inStock || tier === "close") continue;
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

    const flags: QuoteFlag[] = pv.inStock ? [] : ["out_of_stock"];
    if (pv.varies) flags.push("price_varies");
    if (tier === "close") flags.push("close_match");

    quotes.push({
      supplierName: seed.name,
      supplierId: null,
      supplierRegion: null,
      supplierCountry: seed.country,
      offerItem: m.title,
      unitPrice: pv.price,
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
      matchNotes: tier === "close" ? notes : undefined,
      // The price comes from the store's own data, not from a model reading page text.
      // Out-of-stock listings, ambiguous variants and close matches rank lower.
      // Manual-list prices are a snapshot (and may be ex-GST), so they rank below live prices.
      confidence:
        (pv.inStock ? (seed.platform === "manual" ? 0.7 : 0.85) : 0.5) -
        (pv.varies ? 0.15 : 0) -
        (tier === "close" ? 0.3 : 0),
    });
  }
  return { quotes, leads };
}