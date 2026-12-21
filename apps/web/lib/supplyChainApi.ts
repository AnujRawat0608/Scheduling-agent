import { authHeaders } from "./supplierAuthApi";

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001/api";
// "http://localhost:3001/api" -> "http://localhost:3001" (where /uploads is served)
const API_ORIGIN = API_BASE.replace(/\/api\/?$/, "");

/** One volume-price break: orders of `minQty` or more pay `unitPrice` per unit. */
export interface PriceTier {
  minQty: number;
  unitPrice: number;
}

export type OfferStatus = "active" | "draft" | "inactive";

export interface SupplierOffer {
  id: string;
  item: string;
  description: string | null;
  category: string | null;
  supplierName: string;
  supplierType: string | null;
  unitPrice: number;
  leadTimeDays: number;
  dispatchStatus: string | null;
  shippingCost: number;
  moq: number;
  quantityAvailable: number;
  aiScore: number | null;
  supplierId: string | null;
  createdAt: string;
  specs?: Record<string, string> | null;
  unitOfMeasure: string;
  verificationStatus: "pending" | "verified" | "rejected" | null;
  gstVerified: boolean;
  taxType: string | null;
  taxRate: string | null;
  taxInclusive: boolean;
  imageUrl?: string | null;
  currency: string;

  // ---- Added in catalog step 1 (older rows have null for all of these) ----
  updatedAt?: string;
  /** All product photos in display order (the first one is imageUrl). */
  images?: string[];
  subcategory?: string | null;
  sku?: string | null;
  mpn?: string | null;
  brand?: string | null;
  condition?: string | null;
  countryOfOrigin?: string | null;
  hsCode?: string | null;
  datasheetUrl?: string | null;
  certifications?: string[] | null;
  authorizedDistributor?: boolean | null;
  priceTiers?: PriceTier[] | null;
  packSize?: number | null;
  warrantyMonths?: number | null;
  priceValidUntil?: string | null; // "YYYY-MM-DD"
  sampleAvailable?: boolean | null;
  incoterm?: string | null;
  unitWeightGrams?: number | null;
  shipFromCity?: string | null;
  shipFromCountry?: string | null;
  status?: OfferStatus;
}

/** Turns a stored "/uploads/..." path into a full URL the browser can load. */
export function resolveImageUrl(url: string): string {
  return url.startsWith("http") ? url : `${API_ORIGIN}${url}`;
}

/** True when the offer has a part number the search can match: the MPN field, or the old "Part number (MPN)" spec row. */
export function hasPartNumber(o: Pick<SupplierOffer, "mpn" | "specs">): boolean {
  if (o.mpn?.trim()) return true;
  const spec = o.specs?.["Part number (MPN)"];
  return typeof spec === "string" && spec.trim() !== "";
}

/** Public catalog for buyers: active offers only. */
export async function listSupplyChainOffers(): Promise<SupplierOffer[]> {
  const res = await fetch(`${API_BASE}/supply-chain`);
  if (!res.ok) throw new Error("Failed to fetch supply chain offers");
  const data = await res.json();
  return data.offers;
}

/** The logged-in supplier's own offers, including drafts and inactive ones. */
export async function fetchMyOffers(): Promise<SupplierOffer[]> {
  const res = await fetch(`${API_BASE}/supply-chain/mine`, { headers: authHeaders() });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? "Failed to load your products");
  }
  const data = await res.json();
  return data.offers;
}

/** One of the logged-in supplier's own offers (for the edit page). */
export async function fetchMyOffer(id: string): Promise<SupplierOffer> {
  const res = await fetch(`${API_BASE}/supply-chain/${id}`, { headers: authHeaders() });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? "Failed to load product");
  }
  const data = await res.json();
  return data.offer;
}

export interface CreateOfferInput {
  item: string;
  description?: string;
  category?: string;
  subcategory?: string | null;
  supplierName: string; // ignored by the server (taken from the login)
  supplierType?: string; // optional: falls back to the supplier's profile business type
  unitPrice: number;
  unitOfMeasure: string;
  leadTimeDays: number;
  dispatchStatus?: string;
  shippingCost: number;
  moq: number;
  quantityAvailable: number;
  /** @deprecated Ignored by the server (only Metis computes it). Remove from the form in step 2. */
  aiScore?: number;
  specs?: Record<string, string>;
  taxType?: string;
  taxRate?: number;
  taxInclusive?: boolean;
  supplierId?: string; // ignored by the server
  /** Old single-image field. Prefer imageUrls. */
  imageUrl?: string;
  /** Complete ordered list of images (max 5). On update, omit it to leave images alone. */
  imageUrls?: string[];
  currency: string;

  // ---- Added in catalog step 1. Send null to clear a value on update. ----
  sku?: string | null;
  mpn?: string | null;
  brand?: string | null;
  condition?: string | null;
  countryOfOrigin?: string | null;
  hsCode?: string | null;
  datasheetUrl?: string | null;
  certifications?: string[] | null;
  authorizedDistributor?: boolean | null;
  priceTiers?: PriceTier[] | null;
  packSize?: number | null;
  warrantyMonths?: number | null;
  priceValidUntil?: string | null;
  sampleAvailable?: boolean | null;
  incoterm?: string | null;
  unitWeightGrams?: number | null;
  shipFromCity?: string | null;
  shipFromCountry?: string | null;
  status?: OfferStatus;
}

/** Uploads a product image and returns its stored path (e.g. "/uploads/products/abc.jpg"). */
export async function uploadProductImage(file: File): Promise<string> {
  const form = new FormData();
  form.append("image", file);

  // Don't set Content-Type: the browser adds the multipart boundary itself.
  // The bearer token is required by requireSupplierAuth on the server.
  const res = await fetch(`${API_BASE}/uploads/product-image`, {
    method: "POST",
    headers: authHeaders(),
    body: form,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? "Failed to upload image");
  }
  const data = await res.json();
  return data.url as string;
}

export async function createSupplyChainOffer(input: CreateOfferInput) {
  const res = await fetch(`${API_BASE}/supply-chain`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(authHeaders() as Record<string, string>) },
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? "Failed to add offer");
  }
  return res.json();
}

export async function deleteSupplyChainOffer(id: string) {
  const res = await fetch(`${API_BASE}/supply-chain/${id}`, {
    method: "DELETE",
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error("Failed to delete offer");
}

export async function updateSupplyChainOffer(id: string, input: Partial<CreateOfferInput>) {
  const res = await fetch(`${API_BASE}/supply-chain/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...(authHeaders() as Record<string, string>) },
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? "Failed to update offer");
  }
  return res.json();
}