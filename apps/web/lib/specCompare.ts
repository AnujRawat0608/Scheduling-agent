import { getSpecTemplate } from "./catalogTaxonomy";

export interface SpecSource {
  specs?: Record<string, string | number> | null;
  category?: string | null;
  subcategory?: string | null;
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, "");

export function compareSpecs(offers: SpecSource[]) {
  const first = offers.find((o) => o.category);
  const keys = new Map<string, string>();
  getSpecTemplate(first?.category, first?.subcategory).forEach((f) => keys.set(norm(f.key), f.key));
  offers.forEach((o) =>
    Object.keys(o.specs ?? {}).forEach((k) => {
      if (!keys.has(norm(k))) keys.set(norm(k), k);
    }),
  );

  return Array.from(keys).map(([id, label]) => {
    const values = offers.map((o) => {
      const hit = Object.entries(o.specs ?? {}).find(([k]) => norm(k) === id);
      return String(hit?.[1] ?? "").trim() || "Unknown";
    });
    const known = values.filter((v) => v !== "Unknown").map(norm);
    const status =
      new Set(known).size > 1 ? "Different" : known.length === values.length ? "Same" : "Incomplete";
    return { key: label, values, status };
  });
}