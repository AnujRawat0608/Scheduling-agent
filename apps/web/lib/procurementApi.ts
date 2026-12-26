import { procurerAuthHeaders as authHeaders, logoutProcurer } from "./procurerAuthApi";

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001/api";

/**
 * fetch() for buyer-only endpoints: attaches the buyer's login token and, if the server says
 * the buyer isn't signed in (401), clears the stale token and sends them to the login page.
 */
export async function authedFetch(path: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...authHeaders(),
      ...(init?.headers ?? {}),
    },
  });
  if (res.status === 401 && typeof window !== "undefined") {
    await logoutProcurer();
    window.location.href = "/procurement/login";
    throw new Error("Please sign in to continue.");
  }
  return res;
}

export interface LineItem {
  item: string;
  quantity: number;
  specifications?: string;
  quantityStated?: boolean;   // NEW: false = the buyer never typed a quantity
}
export interface PricingBreakdown {
  supplierCurrency: string;
  buyerCurrency: string;
  fxRate: number; // 1 supplier-currency unit = fxRate buyer-currency units
  taxRate: number | null;
  taxInclusive: boolean;
  unitPriceConverted: number;
  local: { subtotal: number; taxAmount: number; shipping: number; total: number };
  converted: { subtotal: number; taxAmount: number; shipping: number; total: number };
}

/** Where a quote came from. Undefined means "registered". */
export type QuoteSource = "registered" | "web" | "catalog";

/** Which suppliers to search: only registered ones, registered + the web, or only the web. */
export type SourceMode = "registered" | "both" | "web";

export type RfqStage =
  | "sent" | "confirmed" | "declined" | "expired"
  | "paid" | "shipped" | "delivered" | "cancelled";

/** Delivery proximity. "anywhere" = no filter. */
export type NearbyScope = "anywhere" | "state" | "city";
export type Proximity = "same_city" | "same_state" | "same_country" | "international";

// In SupplierQuote, add:
//   supplierCity?: string | null;
//   supplierState?: string | null;
//   proximity?: Proximity | null;
//   /** Estimated courier days from the supplier to the buyer. An estimate, not a carrier promise. */
//   estTransitDays?: number;

// In ProcurementRequest, add:
//   nearby?: NearbyScope;

// In createProcurementTask's input type, add:
//   nearby?: NearbyScope;

export interface SupplierQuote {
  supplierName: string;
  supplierId: string | null;
  supplierRegion: string | null;
  /** Full country name of the supplier (e.g. "India"). Used to match route risk by lane. */
  supplierCountry?: string | null;
  /** The product title the supplier actually listed, so the buyer can verify the match. */
    supplierCity?: string | null;
  supplierState?: string | null;
  /** How close the supplier is to the buyer's delivery location. Only set when Nearby is on. */
  proximity?: Proximity | null;
  /** Estimated courier days from the supplier to the buyer. An estimate, not a carrier promise. */
  estTransitDays?: number;
  offerItem?: string;
  unitPrice: number;
  quantityAvailable: number;
  leadTimeDays: number;
  shippingCost: number;
  moq: number;
  respondedAt: string;
  currency: string;
  taxType: string | null;
  taxRate: number | null;
  taxInclusive: boolean;
  simulated?: boolean;

  // Web / catalog quotes only (registered quotes leave these unset).
  source?: QuoteSource;
  /** Page the price was found on. */
  sourceUrl?: string;
  /** 0–1: how sure the backend is that the extracted offer is correct. */
  confidence?: number;
  fetchedAt?: string;
  contactEmail?: string;
  stockKnown?: boolean;
  moqKnown?: boolean;
  /** false = shippingCost 0 means "not quoted", not "free". */
  shippingKnown?: boolean;
  /** true = the backend assumed a default lead time. */
  leadTimeAssumed?: boolean;
}

export interface QuoteScore extends SupplierQuote {
  totalCost: number | null;
  buyerCurrency: string;
  pricing: PricingBreakdown | null;
  score: number;
  isBest: boolean;
  rationale: string;
  meetsDeadline?: boolean;
  meetsMoq?: boolean;         // NEW: false = below the supplier's minimum order
  meetsStock?: boolean;       // NEW: false = supplier has less stock than needed
  flags?: string[];
  productSpecs?: ProductSpecs | null;
}
export type SupplierLead = {
  supplierName: string;
  productTitle: string;
  sourceUrl: string;
  contactEmail?: string;
  confidence: number;
  fetchedAt: string;
};

export interface WebReplyOption {
  id: number;
  kind: "quote" | "lead";
  tier: "exact" | "close";
  supplier: string;
  title: string;
  price: number | null;
  currency: string | null;
  priceText: string | null;
  url: string;
  email?: string;
  caveats: string[];
}

export interface WebReply {
  message: string;
  options: WebReplyOption[];
  usedModel: boolean;
}


export interface LineItemQuotes {
  lineItem: LineItem;
  quotes: SupplierQuote[];
  scoredQuotes: QuoteScore[];
  topQuotes: QuoteScore[];
  hasMatch: boolean;
  leads?: SupplierLead[];
  webReply?: WebReply;
}

export interface FulfillmentLeg {
  supplierName: string;
  supplierId: string | null;
  lineItems: LineItem[];
  quotes: QuoteScore[];
  legCost: number;
}

export interface FulfillmentPlan {
  type: "single_supplier" | "split" | "partial";
  legs: FulfillmentLeg[];
  unmatchedItems: LineItem[];
  totalCost: number;
  rationale: string;
}

export interface PurchaseConfirmation {
  supplierName: string;
  supplierId: string | null;
  lineItems: LineItem[];
  confirmedCost: number;
  confirmedAt: string;
}

/** Result of sending an RFQ to one supplier after the plan was approved. */
export interface RfqResult {
  supplierName: string;
  supplierId: string;
  status: "sent" | "failed";
  rfqId?: string;
  referenceNumber?: string;
  /** false = the RFQ was saved (supplier sees it in their dashboard) but the email did not go out. */
  emailed?: boolean;
  error?: string;
  lineItemIndexes?: number[];
stage?: RfqStage;
estimatedTotal?: number;
confirmedTotal?: number;
confirmedCurrency?: string;
confirmedLeadTimeDays?: number;
carrier?: string;
trackingNumber?: string;
orderType?: "catalog" | "quote"
}

export type Priority = "balanced" | "cheapest" | "fastest";

export interface ProcurementRequest {
  requesterName: string;
  requesterEmail: string;
  /** The buyer who owns this request (set by the server from the login token). */
  procurerId?: string;
  lineItems: LineItem[];
  requiredBy?: string;
  priority?: Priority;
  /** Which suppliers were searched. Undefined means "registered". */
  sourceMode?: SourceMode;
  /** Country the goods are delivered to. Only set when route risk analysis was requested. */
  destinationCountry?: string;
  nearby?: NearbyScope;
}

export interface ProcurementTaskSummary {
  id: string;
  itemsSummary: string;
  lineItemCount: number;
  status: string;
  requesterEmail: string;
  createdAt: string;
}

/**
 * Route risk for one lane. The backend returns one of these per supplier origin country,
 * so `supplier_region` holds the ORIGIN COUNTRY (e.g. "China") and `destination_region`
 * the destination country.
 */
export interface RiskAssessment {
  supplier_region: string;
  destination_region?: string | null;
  overall_status: "green" | "yellow" | "red" | "unknown";
  recommendation: string;
  known_route?: boolean;
  chokepoints: { name: string; status?: string | null; computed_at?: string | null }[];
  driving_events?: { headline: string; chokepoint_name?: string; severity?: number }[];
}

/**
 * skipped      = checkbox off (or nothing to check)
 * ok           = at least one lane was assessed
 * unavailable  = the risk service failed or timed out
 * no_country   = a supplier or the delivery country is missing
 * domestic     = every supplier is in the delivery country (no route risk analysis)
 */
export type RiskCheckStatus = "skipped" | "ok" | "unavailable" | "no_country" | "domestic";

export type ProductSpecs = {
  mpn?: string | null;
  sku?: string | null;
  brand?: string | null;
  condition?: string | null;            // new | new_surplus | refurbished | used
  authorizedDistributor?: boolean | null;
  certifications?: string[] | null;
  datasheetUrl?: string | null;
  countryOfOrigin?: string | null;
  hsCode?: string | null;
  warrantyMonths?: number | null;
  packSize?: number | null;
  unitOfMeasure?: string | null;
  sampleAvailable?: boolean | null;
  incoterm?: string | null;
  priceValidUntil?: string | null;      // "YYYY-MM-DD"
  unitWeightGrams?: number | null;
  shipFrom?: string | null;             // "City, Country"
  attributes?: Record<string, string>;  // the offer's `specs` jsonb
};

export interface ProcurementSnapshot {
  task: {
    id: string;
    itemsSummary: string;
    lineItemCount: number;
    status: string;
    createdAt: string;
  };
  state: {
    request: ProcurementRequest;
    rfqEmails: Record<string, string>;
    rfqResults?: RfqResult[];
    lineItemQuotes: LineItemQuotes[];
    recommendedPlan: FulfillmentPlan | null;
    alternativePlans: FulfillmentPlan[];
    purchaseConfirmations: PurchaseConfirmation[];
    status: string;
    failureReason: string | null;
    riskCheckStatus?: RiskCheckStatus;
    /** Keyed by supplier origin country, e.g. { China: {...}, Taiwan: {...} }. */
    riskAssessment?: Record<string, RiskAssessment> | null;
  };
  next: string[];
}

export interface RfqRequestInput {
  lineItemIndex: number;
  supplierId: string;
  offerItem?: string;
  quantity?: number;
  requiredBy?: string; // YYYY-MM-DD
  targetUnitPrice?: number;
  maxUnitPrice?: number; // private to the buyer
  reasons?: string[];
  notes?: string;
    deliveryCity?: string;
  deliveryPincode?: string;
  replyBy?: string; // YYYY-MM-DD
  alternativesAccepted?: boolean;
}

export async function requestQuoteFromSupplier(id: string, input: RfqRequestInput) {
  const res = await authedFetch(`/procurement/${id}/rfq`, { method: "POST", body: JSON.stringify(input) });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Couldn't send the RFQ");
  return res.json();
}

export async function listProcurementTasks(): Promise<ProcurementTaskSummary[]> {
  const res = await authedFetch("/procurement");
  if (!res.ok) throw new Error("Failed to fetch procurement tasks");
  const data = await res.json();
  return data.tasks;
}

// The requester's name and email are NOT sent: the server reads them from the buyer's login token.
export async function createProcurementTask(input: {
  text: string;
  useRiskAnalysis?: boolean;
  /** Where the goods are delivered. Only used by the route risk check. */
  destinationCountry?: string;
  priority?: Priority;
  /** Omit or "registered" = current behaviour. "both" / "web" also search the web. */
  sourceMode?: SourceMode;
  countries?: string[];
  nearby?: NearbyScope;
}): Promise<{ taskId: string }> {
  const res = await authedFetch("/procurement", {
    method: "POST",
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? "Failed to create procurement task");
  }
  return res.json();
}

export async function fetchProcurementTask(id: string): Promise<ProcurementSnapshot> {
  const res = await authedFetch(`/procurement/${id}`);
  if (!res.ok) throw new Error(`Failed to fetch task ${id}`);
  return res.json();
}

// selectedPlanIndex: omitted/0 = accept recommendedPlan, 1+ = pick that index from alternativePlans.
// currency: the buyer's selected display currency. RFQs sent to suppliers are raised in it.
export async function approveProcurementTask(id: string, selectedPlanIndex?: number, currency?: string) {
  const res = await authedFetch(`/procurement/${id}/approve`, {
    method: "POST",
    body: JSON.stringify({ approved: true, selectedPlanIndex, currency }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? `Failed to approve task ${id}`);
  }
  return res.json();
}

export type RejectCategory = "price" | "risk" | "lead_time" | "supplier" | "other";


export async function rejectProcurementTask(
  id: string,
  input: { note: string; category?: RejectCategory }
) {
  const res = await authedFetch(`/procurement/${id}/approve`, {
    method: "POST",
    body: JSON.stringify({ approved: false, note: input.note, category: input.category }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? `Failed to reject task ${id}`);
  }
  return res.json();
}


export async function cancelRfq(id: string, rfqId: string) {
  const res = await authedFetch(`/procurement/${id}/rfq/${rfqId}/cancel`, { method: "POST" });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Couldn't cancel the RFQ");
  return res.json();
}

export async function startRfqPayment(id: string, rfqId: string): Promise<{ paymentUrl: string }> {
  const res = await authedFetch(`/procurement/${id}/rfq/${rfqId}/pay`, { method: "POST" });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Couldn't start payment");
  return res.json();
}

export async function orderFromCatalog(
  id: string,
  input: { lineItemIndex: number; supplierId: string; quantity: number }
) {
  const res = await authedFetch(`/procurement/${id}/order`, {
    method: "POST",
    body: JSON.stringify(input),
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Couldn't place the order");
  return res.json();
}

export async function uploadRfqFiles(rfqId: string, files: File[]) {
  const body = new FormData();
  files.forEach((f) => body.append("files", f));
  const res = await fetch(`${API_BASE}/rfqs/${rfqId}/attachments`, {
    method: "POST",
    headers: { ...authHeaders() },
    body,
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Couldn't upload the files");
}