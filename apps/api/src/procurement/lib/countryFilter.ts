// src/procurement/lib/countryFilter.ts

const ALIASES: Record<string, string> = {
  usa: "United States",
  us: "United States",
  "u.s.": "United States",
  "u.s.a.": "United States",
  america: "United States",
  "united states of america": "United States",
  uk: "United Kingdom",
  "u.k.": "United Kingdom",
  "great britain": "United Kingdom",
  england: "United Kingdom",
  uae: "United Arab Emirates",
  korea: "South Korea",
  "republic of korea": "South Korea",
  prc: "China",
  "people's republic of china": "China",
  "peoples republic of china": "China",
};

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** "usa" / "USA" / "United States of America" -> "United States". Returns null for empty input. */
export function normalizeCountry(raw?: string | null): string | null {
  const key = raw?.trim().toLowerCase().replace(/\s+/g, " ");
  if (!key) return null;
  return ALIASES[key] ?? key.replace(/\b\w/g, (m) => m.toUpperCase());
}

/** Empty selection = worldwide. A supplier with an unknown country is excluded when a filter is on. */
export function matchesCountries(country: string | null | undefined, selected: string[]): boolean {
  if (selected.length === 0) return true;
  const c = normalizeCountry(country);
  if (!c) return false;
  return selected.some((s) => normalizeCountry(s) === c);
}

export function applyCountryFilter<T extends { supplierCountry?: string | null }>(
  items: T[],
  selected: string[]
): T[] {
  return selected.length === 0 ? items : items.filter((i) => matchesCountries(i.supplierCountry, selected));
}

// Only TLDs that really mean a country. Deliberately no .com / .io / .ai / .co.
const TLD_COUNTRY: Record<string, string> = {
  in: "India",
  "co.in": "India",
  us: "United States",
  uk: "United Kingdom",
  "co.uk": "United Kingdom",
  de: "Germany",
  fr: "France",
  it: "Italy",
  es: "Spain",
  nl: "Netherlands",
  se: "Sweden",
  cn: "China",
  "com.cn": "China",
  jp: "Japan",
  kr: "South Korea",
  tw: "Taiwan",
  sg: "Singapore",
  au: "Australia",
  "com.au": "Australia",
  ca: "Canada",
  ch: "Switzerland",
  il: "Israel",
};

/** Cheap fallback when the page itself doesn't state where the supplier is. Null for .com and similar. */
export function countryFromUrl(url: string): string | null {
  try {
    const parts = new URL(url).hostname.toLowerCase().split(".");
    return TLD_COUNTRY[parts.slice(-2).join(".")] ?? TLD_COUNTRY[parts[parts.length - 1]] ?? null;
  } catch {
    return null;
  }
}

/**
 * True when the page text literally names the country (or a common alias such as "USA").
 * Used to check a country the model claims, the same way emails are only kept if they are on the page.
 * Aliases shorter than 3 characters ("us", "uk") are ignored because they match ordinary words.
 */
export function countryMentionedIn(text: string, country: string): boolean {
  const canonical = normalizeCountry(country);
  if (!canonical) return false;
  const names = new Set<string>([canonical.toLowerCase()]);
  for (const [alias, target] of Object.entries(ALIASES)) {
    if (target === canonical) names.add(alias);
  }
  const lower = text.toLowerCase();
  return [...names].some(
    (n) => n.length >= 3 && new RegExp(`(^|[^a-z])${escapeRe(n)}($|[^a-z])`).test(lower)
  );
}
/**
 * Every lowercase spelling of the selected countries ("united states", "usa", "u.s.a." ...).
 * Used in the database query, so the search only returns suppliers stored under any of these spellings.
 */
export function countryVariants(selected: string[]): string[] {
  const out = new Set<string>();
  for (const s of selected) {
    const canonical = normalizeCountry(s);
    if (!canonical) continue;
    out.add(canonical.toLowerCase());
    for (const [alias, target] of Object.entries(ALIASES)) {
      if (target === canonical) out.add(alias);
    }
  }
  return [...out];
}