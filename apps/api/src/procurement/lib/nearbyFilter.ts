import { normalizeCountry } from "./countryFilter.js";

export type NearbyScope = "anywhere" | "state" | "city";
export type Proximity = "same_city" | "same_state" | "same_country" | "international";
export interface BuyerLocation { country: string; state: string; city: string; pincode?: string }

export const norm = (s?: string | null) => (s ?? "").trim().toLowerCase().replace(/\s+/g, " ");

// Placeholder courier estimates in days. Tune these once you see real shipments.
const TRANSIT_DAYS: Record<Proximity, number> = {
  same_city: 1, same_state: 2, same_country: 4, international: 10,
};

const ALLOWED: Record<"city" | "state", Proximity[]> = {
  city: ["same_city"],
  state: ["same_city", "same_state"],
};

export function proximityOf(
  buyer: BuyerLocation,
  s: { country?: string | null; state?: string | null; city?: string | null }
): Proximity | null {
  const sc = normalizeCountry(s.country);
  if (!sc) return null;
  if (sc !== normalizeCountry(buyer.country)) return "international";
  if (!norm(s.state) || norm(s.state) !== norm(buyer.state)) return "same_country";
  if (norm(s.city) !== norm(buyer.city)) return "same_state";
  return "same_city";
}

type Locatable = {
  supplierCountry?: string | null;
  supplierState?: string | null;
  supplierCity?: string | null;
  proximity?: Proximity | null;
  estTransitDays?: number;
  source?: string;
};

/** Adds proximity and estimated transit days. No buyer location = untouched. */
export function annotateProximity<T extends Locatable>(quotes: T[], buyer?: BuyerLocation): T[] {
  if (!buyer) return quotes;
  return quotes.map((q) => {
    const proximity = proximityOf(buyer, {
      country: q.supplierCountry, state: q.supplierState, city: q.supplierCity,
    });
    return { ...q, proximity, estTransitDays: proximity ? TRANSIT_DAYS[proximity] : undefined };
  });
}

const isRegistered = (q: Locatable) => !q.source || q.source === "registered";

/** Keeps web quotes as they are. Registered quotes must be inside the chosen area. */
export function applyNearbyFilter<T extends Locatable>(quotes: T[], scope: NearbyScope): T[] {
  if (scope === "anywhere") return quotes;
  return quotes.filter(
    (q) => !isRegistered(q) || (q.proximity != null && ALLOWED[scope].includes(q.proximity))
  );
}