import { Annotation } from "@langchain/langgraph";
import type { NearbyScope, Proximity, BuyerLocation } from "./lib/nearbyFilter.js";


export interface LineItem {
  item: string;
  quantity: number;
  specifications?: string;
  quantityStated?: boolean;

}


/** Where a quote came from. Undefined is treated as "registered" so existing data keeps working. */
export type QuoteSource = "registered" | "web" | "catalog";

/** Which suppliers the buyer wants searched. */
export type SourceMode = "registered" | "both" | "web";

/** Why a web quote is shown with a warning instead of being rejected. */
export type QuoteFlag = "price_far_from_title" | "title_missing_qualifier" | "different_size" | "out_of_stock" | "price_varies" | "close_match" | "spec_mismatch" | "specs_unconfirmed" ;

/**
 * Buyer-facing product details taken from a supplier_offers row (see lib/offerSpecs.ts).
 * Only fields a buyer should see belong here: no aiScore, status, supplierId, etc.
 */
export interface ProductSpecs {
  mpn?: string | null;
  sku?: string | null;
  brand?: string | null;
  condition?: string | null;            // "new" | "new_surplus" | "refurbished" | "used"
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
  attributes?: Record<string, string>;  // the offer's `specs` jsonb, values as strings
}

export interface SupplierQuote {
  supplierName: string;
  supplierId: string | null;
  supplierRegion: string | null;
  supplierCountry?: string | null; // NEW: full country name, e.g. "China". Used by the route risk check.
  unitPrice: number;          // in the supplier's currency
  currency: string;
  quantityAvailable: number;
  leadTimeDays: number;
  shippingCost: number;       // in the supplier's currency
  moq: number;
  taxType: string | null;
  taxRate: number | null;     // percent, as declared by the supplier
  taxInclusive: boolean;
  offerItem?: string;         // the product title the supplier actually listed
  simulated?: boolean;        // true = invented fallback quote, not a real offer
  respondedAt: string;
  supplierCity?: string | null;
  supplierState?: string | null;
  proximity?: Proximity | null;
  estTransitDays?: number;


  // ── Web / catalog quotes (all optional: registered quotes never set these) ──
  source?: QuoteSource;
  sourceUrl?: string;
  confidence?: number;        // 0–1, how sure we are the extraction is right
  fetchedAt?: string;
  contactEmail?: string;
  stockKnown?: boolean;       // false = page didn't say; quantityAvailable is a placeholder
  moqKnown?: boolean;         // false = page didn't say; moq is a placeholder
  shippingKnown?: boolean;    // false = shippingCost 0 means "not quoted", NOT free
  leadTimeAssumed?: boolean;  // true = a default lead time was used
  flags?: QuoteFlag[];        // soft warnings (possible different size/variant). Empty/undefined = passed every check
  matchNotes?: string[];

  // Raw offer specs (jsonb) and classification, used by matching. Unchanged.
  specs?: Record<string, unknown> | null;
  category?: string | null;
  subcategory?: string | null;

  // Buyer-facing product details shown in the "Specifications" column.
  // Named productSpecs (not specs) because `specs` above is already the raw jsonb.
  productSpecs?: ProductSpecs | null;
}



/** A supplier that lists the product but shows no price ("Get quote" sites). Never scored. */
export interface SupplierLead {
  supplierName: string;
  productTitle: string;
  sourceUrl: string;
  contactEmail?: string;
  confidence: number;
  fetchedAt: string;
  supplierCountry?: string | null; // NEW: full country name, e.g. "China". Used by the route risk check.
}

export interface PricingBreakdown {
  supplierCurrency: string;
  buyerCurrency: string;
  fxRate: number;             // 1 supplier-currency unit = fxRate buyer-currency units
  taxRate: number | null;
  taxInclusive: boolean;
  unitPriceConverted: number;
  local:     { subtotal: number; taxAmount: number; shipping: number; total: number }; // supplier currency
  converted: { subtotal: number; taxAmount: number; shipping: number; total: number }; // buyer currency
}

export interface QuoteScore extends SupplierQuote {
  totalCost: number | null;
  buyerCurrency: string;
  pricing: PricingBreakdown | null;
  score: number;
  isBest: boolean;
  rationale: string;
  meetsDeadline?: boolean;
  meetsMoq?: boolean;         // false = below the supplier's minimum order
  meetsStock?: boolean;       // false = supplier has less than the quantity needed
}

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

/** Conversational summary of the web results for one line item. */
export interface WebReply {
  message: string;
  options: WebReplyOption[];
  usedModel: boolean;
}

export interface LineItemQuotes {
  lineItem: LineItem;
  quotes: SupplierQuote[];
  leads?: SupplierLead[];     // NEW: web suppliers with no visible price (shown separately, not scored)
  scoredQuotes: QuoteScore[];
  topQuotes: QuoteScore[];
  hasMatch: boolean;
  webReply?: WebReply;        // NEW: plain-language summary of the web results (web/both modes only)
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

export interface ProcurementRequest {
  requesterName: string;
  requesterEmail: string;
  procurerId?: string;
  lineItems: LineItem[];
  requiredBy?: string;
  priority?: "balanced" | "cheapest" | "fastest";
  sourceMode?: SourceMode;  // undefined = "registered"
  destinationCountry?: string; // NEW: buyer's delivery country, set from the form or buyer profile (not parsed from the prompt)
  countries?: string[]; // canonical names, e.g. ["India", "United States"]. Empty or missing = worldwide.
  nearby?: NearbyScope;
  buyerLocation?: BuyerLocation; // only set when nearby is "state" or "city"
}

/** Result of creating/sending the RFQ to one supplier after the plan was approved. */
export interface RfqResult {
  supplierName: string;
  supplierId: string;
  status: "sent" | "failed";
  rfqId?: string;
  referenceNumber?: string;
  emailed?: boolean;          // false = saved but email failed; undefined = RFQ already existed, nothing sent
  sentAt?: string;
  error?: string;
  lineItemIndexes?: number[];
  stage?: "sent" | "confirmed" | "declined" | "expired" | "paid" | "shipped" | "delivered" | "cancelled";
  estimatedTotal?: number;
}

export type ProcurementStatus =
  | "extracting"
  | "sourcing"
  | "awaiting_quotes"
  | "comparing"
  | "awaiting_approval"
  | "purchasing"
  | "rfq_sent"
  | "done"
  | "failed";

export type RiskCheckStatus = "skipped" | "ok" | "unavailable" | "no_country" | "domestic";

export const ProcurementState = Annotation.Root({
  request: Annotation<ProcurementRequest>(),

  rfqEmails: Annotation<Record<string, string>>({
    reducer: (_e, u) => u,
    default: () => ({}),
  }),

  rfqResults: Annotation<RfqResult[]>({
    reducer: (_e, u) => u,
    default: () => [],
  }),

  lineItemQuotes: Annotation<LineItemQuotes[]>({
    reducer: (_e, u) => u,
    default: () => [],
  }),

  recommendedPlan: Annotation<FulfillmentPlan | null>({
    reducer: (_e, u) => u,
    default: () => null,
  }),

  alternativePlans: Annotation<FulfillmentPlan[]>({
    reducer: (_e, u) => u,
    default: () => [],
  }),

  purchaseConfirmations: Annotation<PurchaseConfirmation[]>({
    reducer: (_e, u) => u,
    default: () => [],
  }),

  status: Annotation<ProcurementStatus>({
    reducer: (_e, u) => u,
    default: () => "extracting",
  }),

  approvalRequest: Annotation<{ question: string; recommendation: FulfillmentPlan } | null>({
    reducer: (_e, u) => u,
    default: () => null,
  }),

  failureReason: Annotation<string | null>({
    reducer: (_e, u) => u,
    default: () => null,
  }),

  taskId: Annotation<string | null>({
    reducer: (_e, u) => u,
    default: () => null,
  }),

  useRiskAnalysis: Annotation<boolean>({
    reducer: (_e, u) => u,
    default: () => false,
  }),

  riskAssessment: Annotation<Record<string, unknown> | null>({
    reducer: (_e, u) => u,
    default: () => null,
  }),

  riskCheckStatus: Annotation<RiskCheckStatus>({
    reducer: (_e, u) => u,
    default: () => "skipped",
  }),
});

export type ProcurementStateType = typeof ProcurementState.State;

export const APPROVAL_THRESHOLD = 100_000;