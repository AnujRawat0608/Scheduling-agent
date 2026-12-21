import {
  pgTable,
  uuid,
  text,
  integer,
  serial,
  timestamp,
  jsonb,
  numeric,
  boolean,
  date,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";

/** One volume-price break: orders of `minQty` or more pay `unitPrice` per unit. */
export interface PriceTier {
  minQty: number;
  unitPrice: number;
}

export const supplierOffers = pgTable(
  "supplier_offers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    // Deliberately NOT using .references(() => suppliers.id) here — drizzle-kit's
    // schema bundler can't resolve cross-file imports between files listed in
    // drizzle.config.ts's schema array (it requires the literal ./file.js path
    // even though the project uses tsx's .js-to-.ts ESM resolution everywhere
    // else). The actual foreign key constraint is added directly via SQL in
    // the migration instead — Postgres still enforces it, this is just a
    // TypeScript-level convenience we're giving up to unblock drizzle-kit.
    supplierId: uuid("supplier_id"),
    item: text("item").notNull(),
    description: text("description"),
    category: text("category"),
    supplierName: text("supplier_name").notNull(),
    supplierType: text("supplier_type"),
    unitPrice: numeric("unit_price", { precision: 12, scale: 2 }).notNull(),
    leadTimeDays: integer("lead_time_days").notNull(),
    dispatchStatus: text("dispatch_status").default("Dispatch ready"),
    shippingCost: numeric("shipping_cost", { precision: 12, scale: 2 }).notNull().default("0"),
    currency: text("currency").notNull(),
    moq: integer("moq").notNull().default(1),
    quantityAvailable: integer("quantity_available").notNull(),
    aiScore: integer("ai_score"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
        updatedAt: timestamp("updated_at").defaultNow().notNull().$onUpdate(() => new Date()),
    specs: jsonb("specs"),
    unitOfMeasure: text("unit_of_measure").notNull().default("piece"),
    taxType: text("tax_type"),
    taxRate: numeric("tax_rate", { precision: 5, scale: 2 }),
    taxInclusive: boolean("tax_inclusive").notNull().default(false),
    // see UNITS in catalogTaxonomy.ts for the allowed values
    imageUrl: text("image_url"),

    // ---------- Added in catalog step 1 (all nullable so old rows and the seed script keep working) ----------

    // Classification
    subcategory: text("subcategory"),

    // Identity
    sku: text("sku"), // supplier's own code; unique per supplier (see index below)
    mpn: text("mpn"), // manufacturer part number
    brand: text("brand"),
    condition: text("condition"), // "new" | "new_surplus" | "refurbished" | "used"
    countryOfOrigin: text("country_of_origin"),
    hsCode: text("hs_code"), // HS / HSN code, digits only. Optional: only needed for exports and GST invoices

    // Documents and trust
    datasheetUrl: text("datasheet_url"),
    certifications: jsonb("certifications").$type<string[] | null>(), // e.g. ["RoHS", "CE"]
    authorizedDistributor: boolean("authorized_distributor"),

    // Commercial
    priceTiers: jsonb("price_tiers").$type<PriceTier[] | null>(),
    packSize: integer("pack_size"), // units in one pack / reel / tray
    warrantyMonths: integer("warranty_months"),
    priceValidUntil: date("price_valid_until"),
    sampleAvailable: boolean("sample_available"),
    incoterm: text("incoterm"), // EXW, FOB, ... (see INCOTERMS)

    // Physical and shipping
    unitWeightGrams: numeric("unit_weight_grams", { precision: 12, scale: 3 }),
    shipFromCity: text("ship_from_city"),
    shipFromCountry: text("ship_from_country"),

    // Listing state: only "active" offers are shown to buyers
    status: text("status").notNull().default("active"), // "active" | "draft" | "inactive"
  },
  (t) => ({
    supplierIdx: index("supplier_offers_supplier_idx").on(t.supplierId),
    categoryIdx: index("supplier_offers_category_idx").on(t.category, t.subcategory),
    mpnIdx: index("supplier_offers_mpn_idx").on(t.mpn),
    // One SKU per supplier. Postgres treats NULLs as distinct, so offers without a SKU
    // (and seeded offers with no supplier) never conflict. Used later for CSV upserts.
    supplierSkuUq: uniqueIndex("supplier_offers_supplier_sku_uq").on(t.supplierId, t.sku),
  })
);

/** One row per product photo. A product can have many. */
export const offerImages = pgTable(
  "offer_images",
  {
    id: serial("id").primaryKey(),
    offerId: uuid("offer_id")
      .notNull()
      .references(() => supplierOffers.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    /** Cloudinary public_id, needed to delete the file later. Null for backfilled rows. */
    publicId: text("public_id"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => ({
    offerIdx: index("offer_images_offer_idx").on(t.offerId),
  })
);

export const fxRates = pgTable("fx_rates", {
  currency: text("currency").primaryKey(),
  perUsd: numeric("per_usd", { precision: 18, scale: 8 }).notNull(),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).defaultNow().notNull(),
});