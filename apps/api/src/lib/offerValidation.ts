import type { supplierOffers, PriceTier } from "../db/supplyChainSchema.js";
import {
  CATEGORIES,
  CATEGORY_TREE,
  CONDITION_VALUES,
  DEFAULT_CURRENCY,
  DISPATCH_STATUSES,
  INCOTERM_VALUES,
  LEGACY_CATEGORIES,
  OFFER_STATUSES,
  SUPPLIER_TYPES,
  SUPPORTED_CURRENCIES,
  TAX_TYPES,
  UNIT_VALUES,
} from "./catalogTaxonomy.js";

/**
 * Validation for supplier offers, shared by POST, PUT and (later) the CSV importer.
 * Throws ValidationError with a message that is safe to show to the supplier.
 *
 * Fields that are not in the body are left out of the result, so PUT only touches
 * what the client sent. Images are handled by the route, not here.
 */

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}

type OfferRow = typeof supplierOffers.$inferSelect;
export type OfferValues = Partial<typeof supplierOffers.$inferInsert>;
export type ValidateOptions = { mode: "create" } | { mode: "update"; existing: OfferRow };

const MAX_INT = 2_000_000_000; // stays inside Postgres integer range
const MAX_SPEC_ROWS = 40;
const MAX_PRICE_TIERS = 6;
const MAX_CERTIFICATIONS = 10;

const isMoney = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 && v < 10_000_000;
const hasMax2Decimals = (v: number) => Math.abs(Math.round(v * 100) - v * 100) < 1e-6;
const isWholeNumber = (v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= MAX_INT;
const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** undefined = not sent, null = cleared, string = trimmed value ("" counts as cleared). */
function str(v: unknown, field: string, max: number): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (typeof v !== "string") throw new ValidationError(`${field} must be text`);
  const t = v.trim();
  if (t.length > max) throw new ValidationError(`${field} must be at most ${max} characters`);
  return t === "" ? null : t;
}

/** Like str, but the value must be in `allowed`, or equal `keep` (the value already saved). */
function oneOf(
  v: unknown,
  field: string,
  allowed: readonly string[],
  keep?: string | null
): string | null | undefined {
  const s = str(v, field, 100);
  if (s === undefined || s === null) return s;
  if (allowed.includes(s) || s === keep) return s;
  throw new ValidationError(`${field} must be one of: ${allowed.join(", ")}`);
}

function optInt(v: unknown, field: string, min: number, max: number): number | null | undefined {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) {
    throw new ValidationError(`${field} must be a whole number between ${min} and ${max}`);
  }
  return v;
}

function optBool(v: unknown, field: string): boolean | null | undefined {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (typeof v !== "boolean") throw new ValidationError(`${field} must be true or false`);
  return v;
}

function parseSpecs(raw: unknown): Record<string, string> | null {
  if (raw === null) return null;
  if (!isRecord(raw)) throw new ValidationError("specs must be an object of name: value pairs");
  const entries = Object.entries(raw);
  if (entries.length > MAX_SPEC_ROWS) throw new ValidationError(`At most ${MAX_SPEC_ROWS} specifications per product`);
  const out: Record<string, string> = {};
  for (const [k, v] of entries) {
    const key = k.trim();
    if (!key) continue;
    if (key.length > 60) throw new ValidationError("Specification names must be at most 60 characters");
    if (v === null || v === undefined || v === "") continue; // blank row
    if (typeof v !== "string" && typeof v !== "number") {
      throw new ValidationError(`Specification "${key}" must be text`);
    }
    const value = String(v).trim();
    if (!value) continue;
    if (value.length > 300) throw new ValidationError(`Specification "${key}" must be at most 300 characters`);
    out[key] = value;
  }
  return Object.keys(out).length > 0 ? out : null;
}

function parsePriceTiers(raw: unknown, baseMoq: number, basePrice: number): PriceTier[] | null {
  if (raw === null || raw === undefined) return null;
  if (!Array.isArray(raw)) throw new ValidationError("priceTiers must be a list");
  if (raw.length === 0) return null;
  if (raw.length > MAX_PRICE_TIERS) throw new ValidationError(`At most ${MAX_PRICE_TIERS} price tiers`);

  const tiers: PriceTier[] = [];
  let prevQty = baseMoq;
  let prevPrice = basePrice;
  raw.forEach((t, i) => {
    const n = i + 1;
    if (!isRecord(t)) throw new ValidationError(`Price tier ${n} is not valid`);
    const { minQty, unitPrice } = t;
    if (!isWholeNumber(minQty) || minQty < 1) {
      throw new ValidationError(`Price tier ${n}: quantity must be a whole number of at least 1`);
    }
    if (!isMoney(unitPrice) || !hasMax2Decimals(unitPrice) || unitPrice <= 0) {
      throw new ValidationError(`Price tier ${n}: price must be greater than 0 with at most 2 decimal places`);
    }
    if (minQty <= prevQty) {
      throw new ValidationError(
        i === 0
          ? `Price tier 1: quantity must be above the minimum order quantity (${baseMoq})`
          : `Price tier ${n}: quantity must be higher than the previous tier`
      );
    }
    if (unitPrice >= prevPrice) {
      throw new ValidationError(
        i === 0
          ? "Price tier 1: price must be lower than the unit price"
          : `Price tier ${n}: price must be lower than the previous tier`
      );
    }
    tiers.push({ minQty, unitPrice });
    prevQty = minQty;
    prevPrice = unitPrice;
  });
  return tiers;
}

function parseCertifications(raw: unknown): string[] | null {
  if (raw === null) return null;
  if (!Array.isArray(raw)) throw new ValidationError("certifications must be a list");
  const out = new Set<string>();
  for (const c of raw) {
    if (typeof c !== "string") throw new ValidationError("certifications must be a list of text");
    const t = c.trim();
    if (!t) continue;
    if (t.length > 40) throw new ValidationError("Each certification must be at most 40 characters");
    out.add(t);
  }
  if (out.size > MAX_CERTIFICATIONS) throw new ValidationError(`At most ${MAX_CERTIFICATIONS} certifications`);
  return out.size > 0 ? [...out] : null;
}

function parseDate(v: string, field: string): string {
  const d = new Date(`${v}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) {
    throw new ValidationError(`${field} must be a date like 2026-12-31`);
  }
  return v;
}

export function validateOfferInput(body: Record<string, unknown>, opts: ValidateOptions): OfferValues {
  const create = opts.mode === "create";
  const existing = opts.mode === "update" ? opts.existing : null;
  const out: OfferValues = {};

  if (create && (!body.item || body.unitPrice == null || body.leadTimeDays == null || body.quantityAvailable == null)) {
    throw new ValidationError("item, unitPrice, leadTimeDays, and quantityAvailable are required");
  }

  // ---- Name ----
  if (create || body.item !== undefined) {
    if (typeof body.item !== "string" || !body.item.trim()) throw new ValidationError("item cannot be empty");
    if (body.item.trim().length > 200) throw new ValidationError("item must be at most 200 characters");
    out.item = body.item.trim();
  }

  // ---- Plain text fields ----
  const TEXT_FIELDS = [
    ["description", 5000],
    ["sku", 64],
    ["mpn", 100],
    ["brand", 100],
    ["countryOfOrigin", 60],
    ["shipFromCity", 80],
    ["shipFromCountry", 60],
  ] as const;
  for (const [field, max] of TEXT_FIELDS) {
    const value = str(body[field], field, max);
    if (value !== undefined) out[field] = value;
  }

  // ---- Classification ----
  const category = oneOf(body.category, "category", [...CATEGORIES, ...LEGACY_CATEGORIES], existing?.category);
  if (create && !category) throw new ValidationError("category is required");
  if (category !== undefined) out.category = category;

  const effectiveCategory = out.category !== undefined ? out.category : (existing?.category ?? null);
  const subcategory = str(body.subcategory, "subcategory", 100);
  if (subcategory !== undefined) {
    if (subcategory !== null) {
      const allowed = (effectiveCategory && CATEGORY_TREE[effectiveCategory]) || [];
      if (!allowed.includes(subcategory) && subcategory !== existing?.subcategory) {
        throw new ValidationError("subcategory does not belong to the selected category");
      }
    }
    out.subcategory = subcategory;
  } else if (out.category !== undefined && existing && out.category !== existing.category && existing.subcategory) {
    out.subcategory = null; // the old subcategory no longer applies
  }

  const supplierType = oneOf(body.supplierType, "supplierType", SUPPLIER_TYPES, existing?.supplierType);
  if (supplierType !== undefined) out.supplierType = supplierType;

  // ---- Currency and money ----
  const cur = body.currency ?? (create ? DEFAULT_CURRENCY : undefined);
  if (cur !== undefined) {
    if (typeof cur !== "string" || !(SUPPORTED_CURRENCIES as readonly string[]).includes(cur)) {
      throw new ValidationError(`Unsupported currency. Use one of: ${SUPPORTED_CURRENCIES.join(", ")}`);
    }
    out.currency = cur;
  }

  if (create || body.unitPrice !== undefined) {
    const p = body.unitPrice;
    if (!isMoney(p) || !hasMax2Decimals(p) || p <= 0) {
      throw new ValidationError("unitPrice must be greater than 0 with at most 2 decimal places");
    }
    out.unitPrice = p.toFixed(2);
  }

  const shipping = body.shippingCost ?? (create ? 0 : undefined);
  if (shipping !== undefined) {
    if (!isMoney(shipping) || !hasMax2Decimals(shipping)) {
      throw new ValidationError("shippingCost must be a non-negative number with at most 2 decimal places");
    }
    out.shippingCost = shipping.toFixed(2);
  }

  // ---- Quantities and lead time ----
  if (create || body.leadTimeDays !== undefined) {
    if (!isWholeNumber(body.leadTimeDays)) throw new ValidationError("leadTimeDays must be a whole number (0 or more)");
    out.leadTimeDays = body.leadTimeDays;
  }
  if (create || body.quantityAvailable !== undefined) {
    if (!isWholeNumber(body.quantityAvailable)) {
      throw new ValidationError("quantityAvailable must be a whole number (0 or more)");
    }
    out.quantityAvailable = body.quantityAvailable;
  }
  const moq = body.moq ?? (create ? 1 : undefined);
  if (moq !== undefined) {
    if (!isWholeNumber(moq) || moq < 1) throw new ValidationError("moq must be a whole number of at least 1");
    out.moq = moq;
  }
  if (body.moq !== undefined || body.quantityAvailable !== undefined) {
    const qty = out.quantityAvailable ?? existing?.quantityAvailable ?? 0;
    const m = out.moq ?? existing?.moq ?? 1;
    if (qty > 0 && m > qty) throw new ValidationError("moq cannot be larger than the quantity available");
  }

  // ---- Units and dispatch ----
  const unit = oneOf(body.unitOfMeasure, "unitOfMeasure", UNIT_VALUES, existing?.unitOfMeasure);
  if (unit !== undefined) out.unitOfMeasure = unit ?? "piece";
  const dispatch = oneOf(body.dispatchStatus, "dispatchStatus", DISPATCH_STATUSES, existing?.dispatchStatus);
  if (dispatch !== undefined) out.dispatchStatus = dispatch ?? "Dispatch ready";

  // ---- Tax (declared by the supplier) ----
  const taxType = oneOf(body.taxType, "taxType", TAX_TYPES, existing?.taxType);
  if (taxType !== undefined) out.taxType = taxType;
  if (body.taxRate !== undefined) {
    const r = body.taxRate;
    if (r !== null && (typeof r !== "number" || !Number.isFinite(r) || r < 0 || r > 100)) {
      throw new ValidationError("taxRate must be a number between 0 and 100");
    }
    out.taxRate = r !== null ? String(r) : null;
  }
  if (body.taxInclusive !== undefined) out.taxInclusive = !!body.taxInclusive;

  // ---- Specs ----
  if (body.specs !== undefined) out.specs = parseSpecs(body.specs);

  // ---- Identity and trust ----
  const condition = oneOf(body.condition, "condition", CONDITION_VALUES, existing?.condition);
  if (condition !== undefined) out.condition = condition;

  const hs = str(body.hsCode, "hsCode", 20);
  if (hs !== undefined) {
    if (hs === null) {
      out.hsCode = null;
    } else {
      const digits = hs.replace(/[\s.]/g, "");
      if (!/^\d{4,10}$/.test(digits)) throw new ValidationError("hsCode must be 4 to 10 digits (HS / HSN code)");
      out.hsCode = digits;
    }
  }

  const datasheet = str(body.datasheetUrl, "datasheetUrl", 500);
  if (datasheet !== undefined) {
    if (datasheet !== null) {
      let protocol = "";
      try {
        protocol = new URL(datasheet).protocol;
      } catch {
        // falls through to the error below
      }
      if (protocol !== "http:" && protocol !== "https:") {
        throw new ValidationError("datasheetUrl must be a web link starting with http:// or https://");
      }
    }
    out.datasheetUrl = datasheet;
  }

  if (body.certifications !== undefined) out.certifications = parseCertifications(body.certifications);

  const authorized = optBool(body.authorizedDistributor, "authorizedDistributor");
  if (authorized !== undefined) out.authorizedDistributor = authorized;

  // ---- Commercial extras ----
  const packSize = optInt(body.packSize, "packSize", 1, 1_000_000);
  if (packSize !== undefined) out.packSize = packSize;
  const warranty = optInt(body.warrantyMonths, "warrantyMonths", 0, 240);
  if (warranty !== undefined) out.warrantyMonths = warranty;
  const sample = optBool(body.sampleAvailable, "sampleAvailable");
  if (sample !== undefined) out.sampleAvailable = sample;
  const incoterm = oneOf(body.incoterm, "incoterm", INCOTERM_VALUES, existing?.incoterm);
  if (incoterm !== undefined) out.incoterm = incoterm;

  const validUntil = str(body.priceValidUntil, "priceValidUntil", 10);
  if (validUntil !== undefined) {
    if (validUntil !== null) {
      parseDate(validUntil, "priceValidUntil");
      const today = new Date().toISOString().slice(0, 10);
      // Re-sending an already saved (maybe expired) date is fine; a new date must not be in the past.
      if (validUntil < today && validUntil !== existing?.priceValidUntil) {
        throw new ValidationError("priceValidUntil cannot be in the past");
      }
    }
    out.priceValidUntil = validUntil;
  }

  if (body.unitWeightGrams !== undefined) {
    const w = body.unitWeightGrams;
    if (w === null) {
      out.unitWeightGrams = null;
    } else {
      if (
        typeof w !== "number" ||
        !Number.isFinite(w) ||
        w <= 0 ||
        w > 10_000_000 ||
        Math.abs(Math.round(w * 1000) - w * 1000) > 1e-6
      ) {
        throw new ValidationError("unitWeightGrams must be a positive number with at most 3 decimal places");
      }
      out.unitWeightGrams = w.toFixed(3);
    }
  }

  // ---- Listing state ----
  const status = oneOf(body.status, "status", OFFER_STATUSES, existing?.status);
  if (status !== undefined) {
    if (status === null) throw new ValidationError("status cannot be empty");
    out.status = status;
  }

  // ---- Price tiers (checked against the final MOQ and unit price) ----
  const effMoq = out.moq ?? existing?.moq ?? 1;
  const effPrice =
    out.unitPrice !== undefined ? Number(out.unitPrice) : existing ? Number(existing.unitPrice) : 0;
  if (body.priceTiers !== undefined) {
    out.priceTiers = parsePriceTiers(body.priceTiers, effMoq, effPrice);
  } else if (existing?.priceTiers && (out.moq !== undefined || out.unitPrice !== undefined)) {
    try {
      parsePriceTiers(existing.priceTiers, effMoq, effPrice);
    } catch {
      throw new ValidationError("The existing price tiers no longer fit the new price or MOQ. Update the tiers too.");
    }
  }

  return out;
}