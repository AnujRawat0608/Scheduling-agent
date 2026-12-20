// Put this at procurement/lib/offerSpecs.ts
import type { ProductSpecs } from "../state.js";

/** The columns the mapper reads. Any supplier_offers row satisfies this, so no schema import is needed. */
type OfferRow = {
  specs: unknown;
  mpn: string | null;
  sku: string | null;
  brand: string | null;
  condition: string | null;
  authorizedDistributor: boolean | null;
  certifications: string[] | null;
  datasheetUrl: string | null;
  countryOfOrigin: string | null;
  hsCode: string | null;
  warrantyMonths: number | null;
  packSize: number | null;
  unitOfMeasure: string | null;
  sampleAvailable: boolean | null;
  incoterm: string | null;
  priceValidUntil: string | null;
  unitWeightGrams: string | number | null;
  shipFromCity: string | null;
  shipFromCountry: string | null;
};

/** Spec names that mean the same thing as a dedicated field (compared in lower case). */
const MPN_KEYS = ["part number (mpn)", "part number", "mpn", "manufacturer part number"];
const BRAND_KEYS = ["brand", "manufacturer", "brand / manufacturer"];
const WARRANTY_KEYS = ["warranty"];
const CONDITION_KEYS = ["condition"];
const CERT_KEYS = ["certifications", "certification"];

/** Finds a spec by any of the given names, ignoring upper/lower case. */
function findKey(attrs: Record<string, string>, names: string[]): string | null {
  return Object.keys(attrs).find((k) => names.includes(k.toLowerCase())) ?? null;
}

/** Removes every spec with one of the given names and returns the first value found. */
function takeAttr(attrs: Record<string, string>, names: string[]): string | null {
  let first: string | null = null;
  for (let key = findKey(attrs, names); key; key = findKey(attrs, names)) {
    first ??= attrs[key];
    delete attrs[key];
  }
  return first;
}

/**
 * Turns one supplier_offers row into the fields a buyer should see.
 * Internal fields (aiScore, status, supplierId, ...) are left out on purpose.
 *
 * Suppliers can enter brand, part number and warranty twice: in the dedicated fields and
 * in the free-form Specifications list. Each fact is shown once. The dedicated field wins;
 * the free-form value is only used when the dedicated field is empty.
 */
export function offerToSpecs(o: OfferRow): ProductSpecs {
  const attributes: Record<string, string> = Object.fromEntries(
    Object.entries((o.specs as Record<string, unknown> | null) ?? {})
      .filter(([, v]) => v !== null && v !== undefined && v !== "")
      .map(([k, v]) => [k, typeof v === "object" ? JSON.stringify(v) : String(v)])
  );

  // Always removed from the list: they are shown at the top as Part no. and brand.
  const mpnFromSpecs = takeAttr(attributes, MPN_KEYS);
  const brandFromSpecs = takeAttr(attributes, BRAND_KEYS);

  // Removed only when the dedicated field is filled, so the value isn't lost otherwise.
  if (o.warrantyMonths != null) takeAttr(attributes, WARRANTY_KEYS);
  if (o.condition) takeAttr(attributes, CONDITION_KEYS);
  if (o.certifications && o.certifications.length > 0) takeAttr(attributes, CERT_KEYS);

  return {
    mpn: o.mpn || mpnFromSpecs || null,
    sku: o.sku,
    brand: o.brand || brandFromSpecs || null,
    condition: o.condition,
    authorizedDistributor: o.authorizedDistributor,
    certifications: o.certifications ?? [],
    datasheetUrl: o.datasheetUrl,
    countryOfOrigin: o.countryOfOrigin,
    hsCode: o.hsCode,
    warrantyMonths: o.warrantyMonths,
    packSize: o.packSize,
    unitOfMeasure: o.unitOfMeasure,
    sampleAvailable: o.sampleAvailable,
    incoterm: o.incoterm,
    priceValidUntil: o.priceValidUntil,
    unitWeightGrams: o.unitWeightGrams != null ? Number(o.unitWeightGrams) : null,
    shipFrom: [o.shipFromCity, o.shipFromCountry].filter(Boolean).join(", ") || null,
    attributes,
  };
}