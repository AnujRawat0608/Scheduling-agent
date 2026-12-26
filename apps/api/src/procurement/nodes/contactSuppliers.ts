import { sql, eq, and, or } from "drizzle-orm";
import { db } from "../../db/client.js";
import { supplierOffers } from "../../db/supplyChainSchema.js";
import { suppliers } from "../../db/suppliersSchema.js";
import { fetchSimulatedSupplierQuotes } from "../lib/mockSupplierTool.js";
import { countryVariants, applyCountryFilter } from "../lib/countryFilter.js";
import { annotateProximity, norm, type NearbyScope, type BuyerLocation } from "../lib/nearbyFilter.js";
import { offerToSpecs } from "../lib/offerSpecs.js";
import type { ProcurementStateType, SupplierQuote, LineItemQuotes } from "../state.js";

const MAX_CANDIDATES = 50;

// Simulated quotes are fake suppliers. They are OFF unless explicitly enabled (dev/demo only),
// so a buyer can never be shown, or approve, a supplier that doesn't exist.
const ALLOW_SIMULATED = process.env.ALLOW_SIMULATED_SUPPLIERS === "true";

// Words that usually mean "accessory", not the product itself. A listing whose TITLE contains
// one of these is dropped unless the buyer's own request contains the same word.
const ACCESSORY_WORDS = [
  "case", "enclosure", "cable", "adapter", "adaptor", "charger", "power supply", "psu",
  "heatsink", "heat sink", "cooler", "fan", "mount", "bracket", "stand", "cover",
  "screen protector", "sd card", "memory card", "hdmi", "hat", "shield", "gpio extension",
  // Evaluation boards sold next to a chip ("ADAR1000-EVALZ"). Not the chip itself.
  "evalz", "eval board", "eval kit", "evaluation board", "evaluation kit",
];

function wordIn(text: string, word: string): boolean {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\b${escaped}s?\\b`, "i").test(text);
}

/** Drops listings that look like accessories of the requested product. */
function isAccessoryOfOtherProduct(listingTitle: string, requestedItem: string): boolean {
  return ACCESSORY_WORDS.some((w) => wordIn(listingTitle, w) && !wordIn(requestedItem, w));
}

/** Lowercase, strip punctuation, collapse spaces: "Test Product-A" -> "test product a". */
function normalize(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/**
 * 0 = title is exactly what the buyer asked for
 * 1 = title contains the requested words as a phrase ("test product" in "test product b")
 * 2 = title only matched by full-text search (stopwords like "a" were ignored)
 */
function matchTier(listingTitle: string, requestedItem: string): 0 | 1 | 2 {
  const title = normalize(listingTitle);
  const wanted = normalize(requestedItem);
  if (!wanted) return 2;
  if (title === wanted) return 0;
  if (` ${title} `.includes(` ${wanted} `)) return 1;
  return 2;
}

/* ---------- part number (MPN) matching ---------- */

/** Letters and digits only, lower case: "SDSQUAB-064G" and "sdsquab 064g" both become "sdsquab064g". */
const normalizePart = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Words in the request that look like a manufacturer part number: they contain both a letter
 * and a digit and are at least 5 characters long once punctuation is removed
 * ("ADAR1000", "SDSQUAB-064G-GN6MA"). Short model words ("64GB", "R3") and plain numbers
 * are ignored so they don't match random parts.
 */
function partNumberTokens(request: string): string[] {
  const tokens = request
    .split(/\s+/)
    .map((w) => w.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, "")) // trim commas, brackets, etc.
    .filter((w) => /[a-z]/i.test(w) && /\d/.test(w))
    .map(normalizePart)
    .filter((t) => t.length >= 5);
  return [...new Set(tokens)].slice(0, 5);
}

/** The part number of an offer: the MPN field, or the old "Part number (MPN)" spec row when the field is empty. */
function offerMpn(offer: typeof supplierOffers.$inferSelect): string {
  const fromSpecs = (offer.specs as Record<string, unknown> | null)?.["Part number (MPN)"];
  return normalizePart(offer.mpn || (typeof fromSpecs === "string" ? fromSpecs : "") || "");
}

/** 0 = same part number, 1 = the offer's part number starts with the requested one (e.g. ADAR1000 -> ADAR1000ACCZN-R7), null = no match. */
function mpnTierOf(offer: typeof supplierOffers.$inferSelect, tokens: string[]): 0 | 1 | null {
  if (tokens.length === 0) return null;
  const mpn = offerMpn(offer);
  if (!mpn) return null;
  if (tokens.some((t) => mpn === t)) return 0;
  if (tokens.some((t) => mpn.startsWith(t))) return 1;
  return null;
}

function offerSpecs(offer: typeof supplierOffers.$inferSelect): SupplierQuote["specs"] {
  const months = offer.warrantyMonths;
  const columns = {
    Brand: offer.brand,
    "Part number (MPN)": offer.mpn,
    Condition: offer.condition,
    Certifications: offer.certifications?.join(", "),
    Warranty: months == null ? null : `${months} months`,
  };
  const filled = Object.fromEntries(Object.entries(columns).filter(([, v]) => v));

  return {
    ...((offer.specs ?? {}) as Record<string, string | number>),
    ...filled,
  };
}

/**
 * `countries` is the buyer's supplier-country filter. Empty = worldwide (no condition added).
 * `nearby` / `buyer` narrow the search to suppliers in the buyer's own state or city
 * ("anywhere" = no condition added).
 * Both filters are part of the database query, so the MAX_CANDIDATES limit is spent on suppliers
 * that qualify and not on rows that would be thrown away afterwards.
 */
export async function sourceOneItem(
  item: string,
  quantity: number,
  countries: string[],
  nearby: NearbyScope,
  buyer?: BuyerLocation
): Promise<SupplierQuote[]> {
  const searchQuery = sql`plainto_tsquery('english', ${item})`;
  // Match on the listing TITLE only. Descriptions often say "for Raspberry Pi 5" on accessories.
  const searchVector = sql`to_tsvector('english', ${supplierOffers.item})`;

  // Part number match: compares letters and digits only, so "ADAR1000-ACCZN" finds "adar1000 acczn".
  // Falls back to the old "Part number (MPN)" spec row for offers saved before the MPN field existed.
  const mpnTokens = partNumberTokens(item);
  const mpnExpr = sql`regexp_replace(lower(coalesce(nullif(${supplierOffers.mpn}, ''), ${supplierOffers.specs}->>'Part number (MPN)', '')), '[^a-z0-9]', '', 'g')`;
  const mpnCondition =
    mpnTokens.length > 0
      ? or(...mpnTokens.map((t) => sql`(${mpnExpr} = ${t} OR ${mpnExpr} LIKE ${t + "%"})`))
      : undefined;

  // Matches however the country is spelled in the database ("USA", "United States", ...).
  // A supplier with no country never matches while a filter is on.
  const variants = countryVariants(countries);
  const countryCondition =
    variants.length > 0
      ? sql`lower(trim(${suppliers.country})) in (${sql.join(
          variants.map((v) => sql`${v}`),
          sql`, `
        )})`
      : undefined;

  // Nearby: same country + same state, and for "city" the same city too.
  // A supplier with no state/city on file never matches while this filter is on.
  const nearbyCondition =
    buyer && nearby !== "anywhere"
      ? and(
          sql`lower(trim(${suppliers.country})) in (${sql.join(
            countryVariants([buyer.country]).map((v) => sql`${v}`), sql`, `)})`,
          sql`lower(trim(${suppliers.state})) = ${norm(buyer.state)}`,
          nearby === "city" ? sql`lower(trim(${suppliers.city})) = ${norm(buyer.city)}` : undefined
        )
      : undefined;

  // Part number matches come first, then the usual full-text rank.
  const rankByText = sql`ts_rank(${searchVector}, ${searchQuery}) DESC`;
  const orderings = mpnCondition
    ? [
        sql`CASE WHEN ${mpnExpr} IN (${sql.join(
          mpnTokens.map((t) => sql`${t}`),
          sql`, `
        )}) THEN 0 WHEN ${mpnCondition} THEN 1 ELSE 2 END`,
        rankByText,
      ]
    : [rankByText];

  const rows = await db
    .select({
      offer: supplierOffers,
      supplierRegion: suppliers.region,
      supplierCountry: suppliers.country,
      supplierCity: suppliers.city, // new
      supplierState: suppliers.state, // new
    })
    .from(supplierOffers)
    .leftJoin(suppliers, eq(supplierOffers.supplierId, suppliers.id))
    // TODO: also require the offer to be active / recently updated and the supplier to be
    // approved, once those columns exist (e.g. eq(supplierOffers.isActive, true)).
    .where(and(or(sql`${searchVector} @@ ${searchQuery}`, mpnCondition), countryCondition, nearbyCondition))
    .orderBy(...orderings)
    .limit(MAX_CANDIDATES);

  const candidates = rows
    .map((r) => ({ ...r, mpnTier: mpnTierOf(r.offer, mpnTokens) }))
    // An exact part number match is never treated as an accessory. A prefix match still is
    // (so "ADAR1000" doesn't bring in "ADAR1000-EVALZ" evaluation boards).
    .filter(
      ({ offer, mpnTier }) =>
        mpnTier === 0 || !isAccessoryOfOtherProduct(`${offer.item} ${offer.mpn ?? ""}`, item)
    )
    .map((r) => ({ ...r, tier: Math.min(r.mpnTier ?? 2, matchTier(r.offer.item, item)) }))
    .sort((a, b) => a.tier - b.tier); // stable: keeps the database order (part number, then full-text rank) within a tier

  // If anything matches the request exactly or as a phrase, show only those.
  // Loose full-text matches are a fallback for when nothing better exists.
  const bestTier = candidates.length > 0 ? candidates[0].tier : 2;
  const matches = bestTier < 2 ? candidates.filter((c) => c.tier <= 1) : candidates;

  if (matches.length > 0) {
    // applyCountryFilter is a second check on top of the SQL condition (same rules, no-op when no country is selected).
    // annotateProximity then tags each quote with how close the supplier is to the buyer.
    return annotateProximity(
      applyCountryFilter(
        matches.map(({ offer, supplierRegion, supplierCountry, supplierCity, supplierState }) => ({
          supplierName: offer.supplierName,
          supplierId: offer.supplierId,
          supplierRegion: supplierRegion ?? null,
          supplierCountry: supplierCountry ?? null,
          supplierCity: supplierCity ?? null,
          supplierState: supplierState ?? null,
          offerItem: offer.item,
          specs: offerSpecs(offer),
          // Buyer-facing details for the "Specifications" column
          productSpecs: offerToSpecs(offer),
          category: offer.category ?? null,
          subcategory: offer.subcategory ?? null, // what the supplier actually listed, so the buyer can verify the match
          unitPrice: Number(offer.unitPrice),
          currency: offer.currency,
          quantityAvailable: offer.quantityAvailable,
          leadTimeDays: offer.leadTimeDays,
          shippingCost: Number(offer.shippingCost),
          moq: offer.moq,
          taxType: offer.taxType,
          taxRate: offer.taxRate == null ? null : Number(offer.taxRate),
          taxInclusive: offer.taxInclusive,
          // Catalog data is not a live reply. Use the offer's own last-updated time if you have one
          // (e.g. offer.updatedAt.toISOString()); "now" would make old prices look fresh.
          respondedAt: offer.updatedAt.toISOString(),
        })),
        countries
      ),
      buyer
    );
  }

  // Simulated suppliers have no country or location, so they are never shown when a
  // country or nearby filter is on.
  if (!ALLOW_SIMULATED || countries.length > 0 || nearby !== "anywhere") return [];

  return fetchSimulatedSupplierQuotes(item, quantity).map((q) => ({
    ...q,
    supplierId: null,
    supplierRegion: null,
    supplierCountry: null,
    simulated: true,
  }));
}

export async function contactSuppliers(state: ProcurementStateType) {
  const { request } = state;

  // "registered" (default) | "both" | "web". Web-only skips the catalog lookup entirely.
  const mode = request.sourceMode ?? "registered";
  const useRegistered = mode !== "web";
  const willSearchWeb = mode !== "registered";

  // Supplier-country filter chosen by the buyer. Empty = worldwide.
  const countries = request.countries ?? [];

  const lineItemQuotes: LineItemQuotes[] = await Promise.all(
    request.lineItems.map(async (lineItem) => {
      const quotes = useRegistered
        ? await sourceOneItem(lineItem.item, lineItem.quantity, countries, request.nearby ?? "anywhere", request.buyerLocation)
        : [];
      return {
        lineItem,
        quotes,
        scoredQuotes: [], // filled in by compareQuotes
        topQuotes: [],    // filled in by compareQuotes
        hasMatch: quotes.length > 0,
      };
    })
  );

  // When the web step runs next, stay in "sourcing" so the progress tracker is honest
  // about what is happening (web search is the slow part).
  return { lineItemQuotes, status: willSearchWeb ? ("sourcing" as const) : ("comparing" as const) };
}