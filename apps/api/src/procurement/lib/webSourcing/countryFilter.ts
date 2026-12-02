const ALIASES: Record<string, string> = {
  usa: "United States", us: "United States", "u.s.": "United States", "u.s.a.": "United States",
  america: "United States", "united states of america": "United States",
  uk: "United Kingdom", "u.k.": "United Kingdom", "great britain": "United Kingdom", england: "United Kingdom",
  uae: "United Arab Emirates",
  korea: "South Korea", "republic of korea": "South Korea",
  prc: "China", "people's republic of china": "China", "peoples republic of china": "China",
};

/** "usa" / "USA" / "United States of America" -> "United States". Returns null for empty input. */
export function normalizeCountry(raw?: string | null): string | null {
  const key = raw?.trim().toLowerCase().replace(/\s+/g, " ");
  if (!key) return null;
  return ALIASES[key] ?? key.replace(/\b\w/g, (m) => m.toUpperCase());
}

/** Empty selection = worldwide. Unknown supplier country is excluded when a filter is on. */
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

/** Web search: one query per country, so one country can't dominate the results. */
export function countryQueries(base: string, selected: string[]): string[] {
  return selected.length === 0 ? [base] : selected.map((c) => `${base} supplier ${c}`);
}

// Only TLDs that really mean a country. Deliberately no .com/.io/.ai/.co.
const TLD_COUNTRY: Record<string, string> = {
  in: "India", "co.in": "India", us: "United States", uk: "United Kingdom", "co.uk": "United Kingdom",
  de: "Germany", fr: "France", it: "Italy", es: "Spain", nl: "Netherlands", se: "Sweden",
  cn: "China", "com.cn": "China", jp: "Japan", kr: "South Korea", tw: "Taiwan", sg: "Singapore",
  au: "Australia", "com.au": "Australia", ca: "Canada", ch: "Switzerland", il: "Israel",
};

/** Cheap fallback when the page itself doesn't state where the supplier is. */
export function countryFromUrl(url: string): string | null {
  try {
    const parts = new URL(url).hostname.toLowerCase().split(".");
    return TLD_COUNTRY[parts.slice(-2).join(".")] ?? TLD_COUNTRY[parts[parts.length - 1]] ?? null;
  } catch {
    return null;
  }
}