import { Router, type Response } from "express";
import fs from "fs";
import path from "path";
import { and, asc, desc, eq, inArray, isNull, or } from "drizzle-orm";
import { db } from "../db/client.js";
import { supplierOffers, offerImages } from "../db/supplyChainSchema.js";
import { suppliers } from "../db/suppliersSchema.js";
import { requireSupplierAuth } from "../agent/lib/supplierAuth.js";
import { supabase, BUCKET, isFreshUploadUrl, pathFromUrl } from "../lib/storage.js";
import { validateOfferInput, ValidationError } from "../lib/offerValidation.js";

export const supplyChainRouter = Router();

// Legacy local-disk paths (old uploads). Only used to clean up old rows on delete.
const LEGACY_IMAGE_URL_RE = /^\/uploads\/products\/[\w-]+\.(jpg|png)$/;

const MAX_IMAGES = 5;

// Buyers see active offers from suppliers in these states, plus offers with no supplier
// row at all (seeded demo data). "rejected" suppliers are always hidden.
// To hide not-yet-verified suppliers too, change this to ["verified"].
const BUYER_VISIBLE_SUPPLIER_STATUSES = ["verified", "pending"];

type OfferRow = typeof supplierOffers.$inferSelect;
type NewOffer = typeof supplierOffers.$inferInsert;

/* ---------- helpers ---------- */

// numeric columns come back from Postgres as strings; the web types expect numbers
function serializeOffer(o: OfferRow) {
  return {
    ...o,
    unitPrice: Number(o.unitPrice),
    shippingCost: Number(o.shippingCost),
    unitWeightGrams: o.unitWeightGrams != null ? Number(o.unitWeightGrams) : null,
  };
}

/** offerId -> image urls in display order. Fetched in chunks to stay under query parameter limits. */
async function loadImageUrls(offerIds: string[]): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  for (let i = 0; i < offerIds.length; i += 2000) {
    const chunk = offerIds.slice(i, i + 2000);
    const rows = await db
      .select({ offerId: offerImages.offerId, url: offerImages.url })
      .from(offerImages)
      .where(inArray(offerImages.offerId, chunk))
      .orderBy(asc(offerImages.sortOrder), asc(offerImages.id));
    for (const r of rows) {
      const list = map.get(r.offerId);
      if (list) list.push(r.url);
      else map.set(r.offerId, [r.url]);
    }
  }
  return map;
}

function imagesFor(offer: OfferRow, map: Map<string, string[]>): string[] {
  return map.get(offer.id) ?? (offer.imageUrl ? [offer.imageUrl] : []);
}

/** The `imageUrls` list from a request body, or undefined if the client did not send one. */
function requestedImageUrls(body: Record<string, unknown>): string[] | undefined {
  if (body.imageUrls === undefined) return undefined;
  const raw = body.imageUrls;
  if (!Array.isArray(raw)) throw new ValidationError("imageUrls must be a list");
  if (raw.length > MAX_IMAGES) throw new ValidationError(`At most ${MAX_IMAGES} images per product`);
  if (!raw.every((u) => typeof u === "string")) throw new ValidationError("imageUrls must be a list of text");
  return [...new Set(raw as string[])];
}

function isUniqueViolation(err: unknown): err is { code?: string; constraint_name?: string; message?: string } {
  const e = err as { code?: string; cause?: { code?: string } } | null;
  return e?.code === "23505" || e?.cause?.code === "23505";
}

function sendError(res: Response, err: unknown) {
  if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
  if (isUniqueViolation(err)) {
    const detail = `${err.constraint_name ?? ""} ${err.message ?? ""}`;
    return res.status(409).json({
      error: detail.includes("sku") ? "You already have a product with this SKU" : "This product already exists",
    });
  }
  console.error(err);
  return res.status(500).json({ error: String((err as Error)?.message ?? err) });
}

/* ---------- read ---------- */

// NOTE: this endpoint is still public because the catalog page doesn't send an
// auth header yet. It only returns what buyers may see: active offers from suppliers
// that are not rejected. Suppliers read their own offers (any status) via /supply-chain/mine.
supplyChainRouter.get("/supply-chain", async (_req, res) => {
  try {
    const rows = await db
      .select({
        offer: supplierOffers,
        verificationStatus: suppliers.verificationStatus,
        gstVerified: suppliers.gstVerified,
      })
      .from(supplierOffers)
      .leftJoin(suppliers, eq(supplierOffers.supplierId, suppliers.id))
      .where(
        and(
          eq(supplierOffers.status, "active"),
          or(isNull(suppliers.id), inArray(suppliers.verificationStatus, BUYER_VISIBLE_SUPPLIER_STATUSES))
        )
      )
      .orderBy(asc(supplierOffers.item));

    const imageMap = await loadImageUrls(rows.map((r) => r.offer.id));

    const offers = rows.map((r) => ({
      ...serializeOffer(r.offer),
      images: imagesFor(r.offer, imageMap),
      verificationStatus: r.verificationStatus ?? null,
      gstVerified: r.gstVerified ?? false,
    }));

    res.json({ offers });
  } catch (err) {
    sendError(res, err);
  }
});

// The logged-in supplier's own offers, any status (draft / inactive included).
// Must be registered before "/supply-chain/:id".
supplyChainRouter.get("/supply-chain/mine", requireSupplierAuth, async (req, res) => {
  try {
    const rows = await db
      .select({
        offer: supplierOffers,
        verificationStatus: suppliers.verificationStatus,
        gstVerified: suppliers.gstVerified,
      })
      .from(supplierOffers)
      .leftJoin(suppliers, eq(supplierOffers.supplierId, suppliers.id))
      .where(eq(supplierOffers.supplierId, req.supplier!.supplierId))
      .orderBy(desc(supplierOffers.createdAt));

    const imageMap = await loadImageUrls(rows.map((r) => r.offer.id));

    res.json({
      offers: rows.map((r) => ({
        ...serializeOffer(r.offer),
        images: imagesFor(r.offer, imageMap),
        verificationStatus: r.verificationStatus ?? null,
        gstVerified: r.gstVerified ?? false,
      })),
    });
  } catch (err) {
    sendError(res, err);
  }
});

// One of the logged-in supplier's own offers (used by the edit page).
// Same 404 for "doesn't exist" and "not yours".
supplyChainRouter.get("/supply-chain/:id", requireSupplierAuth, async (req, res) => {
  try {
    const [row] = await db
      .select({
        offer: supplierOffers,
        verificationStatus: suppliers.verificationStatus,
        gstVerified: suppliers.gstVerified,
      })
      .from(supplierOffers)
      .leftJoin(suppliers, eq(supplierOffers.supplierId, suppliers.id))
      .where(and(eq(supplierOffers.id, req.params.id), eq(supplierOffers.supplierId, req.supplier!.supplierId)));

    if (!row) return res.status(404).json({ error: "Offer not found" });

    const imageMap = await loadImageUrls([row.offer.id]);
    res.json({
      offer: {
        ...serializeOffer(row.offer),
        images: imagesFor(row.offer, imageMap),
        verificationStatus: row.verificationStatus ?? null,
        gstVerified: row.gstVerified ?? false,
      },
    });
  } catch (err) {
    sendError(res, err);
  }
});

/* ---------- create ---------- */

supplyChainRouter.post("/supply-chain", requireSupplierAuth, async (req, res) => {
  try {
    // supplierId / supplierName are deliberately NOT read from the body -
    // they come from the logged-in supplier, so nobody can list under another company.
    // aiScore is ignored too: only Metis computes it.
    const body = (req.body ?? {}) as Record<string, unknown>;
    const values = validateOfferInput(body, { mode: "create" });

    const [supplier] = await db
      .select({
        id: suppliers.id,
        businessName: suppliers.businessName,
        businessType: suppliers.businessType,
      })
      .from(suppliers)
      .where(eq(suppliers.id, req.supplier!.supplierId))
      .limit(1);

    if (!supplier) {
      return res.status(401).json({ error: "Session no longer valid" });
    }

    // Only accept image URLs produced by our own upload endpoint (routes/uploads.ts).
    // `imageUrls` is the new list field; `imageUrl` is the old single-image field.
    let imageUrls: string[] = [];
    const requested = requestedImageUrls(body);
    if (requested) {
      if (!requested.every((u) => isFreshUploadUrl(u))) {
        throw new ValidationError("Invalid image URL. Upload the image first.");
      }
      imageUrls = requested;
    } else if (typeof body.imageUrl === "string" && isFreshUploadUrl(body.imageUrl)) {
      imageUrls = [body.imageUrl];
    }

    // Offer and its image rows are created together or not at all.
    const offer = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(supplierOffers)
        .values({
          ...(values as NewOffer),
          supplierId: supplier.id,
          supplierName: supplier.businessName,
          // The supplier's profile type is the fallback when the form doesn't send one.
          supplierType: values.supplierType ?? supplier.businessType ?? null,
          imageUrl: imageUrls[0] ?? null,
        })
        .returning();

      if (imageUrls.length > 0) {
        await tx.insert(offerImages).values(
          imageUrls.map((url, i) => ({
            offerId: created.id,
            url,
            publicId: pathFromUrl(url), // storage path, used when deleting
            sortOrder: i,
          }))
        );
      }
      return created;
    });

    res.status(201).json({ offer: { ...serializeOffer(offer), images: imageUrls } });
  } catch (err) {
    sendError(res, err);
  }
});

/* ---------- update ---------- */

supplyChainRouter.put("/supply-chain/:id", requireSupplierAuth, async (req, res) => {
  try {
    const supplierId = req.supplier!.supplierId;

    // Same 404 for "doesn't exist" and "not yours", like DELETE.
    const [existing] = await db
      .select()
      .from(supplierOffers)
      .where(and(eq(supplierOffers.id, req.params.id), eq(supplierOffers.supplierId, supplierId)));
    if (!existing) {
      return res.status(404).json({ error: "Offer not found" });
    }

    // supplierId / supplierName are never read from the body, and aiScore is ignored.
    const body = (req.body ?? {}) as Record<string, unknown>;
    const changes: Partial<NewOffer> = validateOfferInput(body, { mode: "update", existing });

    // ---- Images ----
    // `imageUrls` (new) is the complete ordered list: URLs already on this offer are kept,
    // fresh uploads are added, anything missing is removed.
    // `imageUrl` (old single-image field) replaces everything with that one fresh upload.
    const existingImages = await db
      .select({ id: offerImages.id, url: offerImages.url, publicId: offerImages.publicId })
      .from(offerImages)
      .where(eq(offerImages.offerId, existing.id));

    let desired = requestedImageUrls(body);
    if (
      desired === undefined &&
      typeof body.imageUrl === "string" &&
      isFreshUploadUrl(body.imageUrl) &&
      body.imageUrl !== existing.imageUrl
    ) {
      desired = [body.imageUrl];
    }

    // Files to delete from storage after the database update succeeds.
    const removedStoragePaths = new Set<string>();
    const removedLegacyUrls: string[] = [];

    if (desired) {
      const known = new Set(existingImages.map((i) => i.url));
      if (existing.imageUrl) known.add(existing.imageUrl);
      for (const url of desired) {
        if (!known.has(url) && !isFreshUploadUrl(url)) {
          throw new ValidationError("Invalid image URL. Upload the image first.");
        }
      }
      changes.imageUrl = desired[0] ?? null;

      const keep = new Set(desired);
      for (const img of existingImages) {
        if (keep.has(img.url)) continue;
        const p = img.publicId ?? pathFromUrl(img.url);
        if (p) removedStoragePaths.add(p);
        if (LEGACY_IMAGE_URL_RE.test(img.url)) removedLegacyUrls.push(img.url);
      }
      if (existing.imageUrl && !keep.has(existing.imageUrl)) {
        const p = pathFromUrl(existing.imageUrl);
        if (p) removedStoragePaths.add(p);
        if (LEGACY_IMAGE_URL_RE.test(existing.imageUrl)) removedLegacyUrls.push(existing.imageUrl);
      }
    }

    if (Object.keys(changes).length === 0 && !desired) {
      return res.status(400).json({ error: "No valid fields to update" });
    }

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(supplierOffers)
        .set({ ...changes, updatedAt: new Date() })
        .where(and(eq(supplierOffers.id, existing.id), eq(supplierOffers.supplierId, supplierId)))
        .returning();
      if (!row) return null;

      if (desired) {
        const keep = new Set(desired);
        const byUrl = new Map(existingImages.map((i) => [i.url, i]));

        const removeIds = existingImages.filter((i) => !keep.has(i.url)).map((i) => i.id);
        if (removeIds.length > 0) {
          await tx.delete(offerImages).where(inArray(offerImages.id, removeIds));
        }
        for (let i = 0; i < desired.length; i++) {
          const url = desired[i];
          const have = byUrl.get(url);
          if (have) {
            await tx.update(offerImages).set({ sortOrder: i }).where(eq(offerImages.id, have.id));
          } else {
            await tx.insert(offerImages).values({
              offerId: existing.id,
              url,
              publicId: pathFromUrl(url),
              sortOrder: i,
            });
          }
        }
      }
      return row;
    });

    if (!updated) {
      return res.status(404).json({ error: "Offer not found" });
    }

    // Clean up replaced / removed images (failures are logged, not fatal).
    if (removedStoragePaths.size > 0) {
      const { error } = await supabase.storage.from(BUCKET).remove([...removedStoragePaths]);
      if (error) console.error("Storage cleanup failed:", error);
    }
    for (const url of removedLegacyUrls) {
      fs.promises.unlink(path.join(process.cwd(), url)).catch(() => {});
    }

    const imageMap = await loadImageUrls([updated.id]);
    res.json({ offer: { ...serializeOffer(updated), images: imagesFor(updated, imageMap) } });
  } catch (err) {
    sendError(res, err);
  }
});

/* ---------- delete ---------- */

supplyChainRouter.delete("/supply-chain/:id", requireSupplierAuth, async (req, res) => {
  try {
    const supplierId = req.supplier!.supplierId;

    // Same answer for "doesn't exist" and "not yours", so ids can't be probed.
    const [owned] = await db
      .select({ id: supplierOffers.id })
      .from(supplierOffers)
      .where(and(eq(supplierOffers.id, req.params.id), eq(supplierOffers.supplierId, supplierId)));
    if (!owned) {
      return res.status(404).json({ error: "Offer not found" });
    }

    // Collect the stored files first: deleting the offer cascades its offer_images rows.
    const images = await db
      .select({ url: offerImages.url, publicId: offerImages.publicId })
      .from(offerImages)
      .where(eq(offerImages.offerId, owned.id));

    const [deleted] = await db
      .delete(supplierOffers)
      .where(and(eq(supplierOffers.id, owned.id), eq(supplierOffers.supplierId, supplierId)))
      .returning({ id: supplierOffers.id, imageUrl: supplierOffers.imageUrl });

    if (!deleted) {
      return res.status(404).json({ error: "Offer not found" });
    }

    // Remove the files from Supabase Storage (failures are logged, not fatal).
    const storagePaths = new Set<string>();
    for (const img of images) {
      const p = img.publicId ?? pathFromUrl(img.url);
      if (p) storagePaths.add(p);
    }
    const coverPath = pathFromUrl(deleted.imageUrl);
    if (coverPath) storagePaths.add(coverPath);

    if (storagePaths.size > 0) {
      const { error } = await supabase.storage.from(BUCKET).remove([...storagePaths]);
      if (error) console.error("Storage cleanup failed:", error);
    }

    // Old rows may still point at a local file (path is validated, so no traversal).
    if (deleted.imageUrl && LEGACY_IMAGE_URL_RE.test(deleted.imageUrl)) {
      fs.promises.unlink(path.join(process.cwd(), deleted.imageUrl)).catch(() => {});
    }

    res.status(204).send();
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: String((err as Error)?.message ?? err) });
  }
});