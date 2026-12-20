"use client";

import { useState } from "react";
import { BadgeCheck, ChevronDown, FileText, ShieldCheck } from "lucide-react";
import type { ProductSpecs } from "../lib/procurementApi";

const COLLAPSED_ATTRS = 3;
const COLLAPSED_CERTS = 3;

const CONDITION_LABEL: Record<string, string> = {
  new: "New",
  new_surplus: "New surplus",
  refurbished: "Refurbished",
  used: "Used",
};

function safeHref(url?: string | null): string | undefined {
  if (!url) return undefined;
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:" ? url : undefined;
  } catch {
    return undefined;
  }
}

function formatDay(v: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(v);
  return Number.isNaN(d.getTime())
    ? v
    : d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

/** Secondary details, shown only when expanded. Empty values are skipped. */
function detailRows(s: ProductSpecs): [string, string][] {
  const rows: [string, string | null | undefined][] = [
    ["SKU", s.sku],
    ["Origin", s.countryOfOrigin],
    ["HS code", s.hsCode],
    ["Warranty", s.warrantyMonths != null ? `${s.warrantyMonths} months` : null],
    ["Pack size", s.packSize != null ? `${s.packSize}${s.unitOfMeasure ? ` / ${s.unitOfMeasure}` : ""}` : null],
    ["Incoterm", s.incoterm],
    ["Ships from", s.shipFrom],
    ["Samples", s.sampleAvailable == null ? null : s.sampleAvailable ? "Available" : "Not available"],
    ["Weight", s.unitWeightGrams != null ? `${s.unitWeightGrams} g` : null],
    ["Price valid until", s.priceValidUntil ? formatDay(s.priceValidUntil) : null],
  ];
  return rows.filter((r): r is [string, string] => !!r[1]);
}

export function ProductSpecsCell({ specs }: { specs?: ProductSpecs | null }) {
  const [open, setOpen] = useState(false);

  const attrs = Object.entries(specs?.attributes ?? {});
  const certs = specs?.certifications ?? [];
  const extra = specs ? detailRows(specs) : [];
  const datasheet = safeHref(specs?.datasheetUrl);

  const hasAnything =
    !!specs &&
    (specs.mpn || specs.brand || specs.condition || attrs.length || certs.length || extra.length || datasheet);

  if (!hasAnything || !specs) {
    return <span className="text-[11px] text-neutral-400">Not provided by supplier</span>;
  }

  const shownAttrs = open ? attrs : attrs.slice(0, COLLAPSED_ATTRS);
  const shownCerts = open ? certs : certs.slice(0, COLLAPSED_CERTS);
  const hiddenCount =
    attrs.length - shownAttrs.length + (certs.length - shownCerts.length) + (open ? 0 : extra.length);

  return (
    <div className="min-w-[200px] max-w-[260px] space-y-1.5 text-[11px]">
      {specs.mpn && (
        <div>
          <span className="text-neutral-400">Part no. </span>
          <span className="font-mono font-semibold text-neutral-900">{specs.mpn}</span>
        </div>
      )}

      {(specs.brand || specs.condition) && (
        <div className="text-neutral-600">
          {[specs.brand, specs.condition ? CONDITION_LABEL[specs.condition] ?? specs.condition : null]
            .filter(Boolean)
            .join(" · ")}
        </div>
      )}

      {specs.authorizedDistributor && (
        <span className="inline-flex items-center gap-0.5 rounded-full bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-700">
          <BadgeCheck size={10} aria-hidden /> Authorized distributor
        </span>
      )}

      {shownAttrs.length > 0 && (
        <dl className="space-y-0.5">
          {shownAttrs.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-2">
              <dt className="text-neutral-400">{k}</dt>
              <dd className="text-right font-medium text-neutral-700">{String(v)}</dd>
            </div>
          ))}
        </dl>
      )}

      {shownCerts.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {shownCerts.map((c) => (
            <span
              key={c}
              className="inline-flex items-center gap-0.5 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700"
            >
              <ShieldCheck size={10} aria-hidden />
              {c}
            </span>
          ))}
        </div>
      )}

      {open && extra.length > 0 && (
        <dl className="space-y-0.5 border-t border-neutral-100 pt-1.5">
          {extra.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-2">
              <dt className="text-neutral-400">{k}</dt>
              <dd className="text-right font-medium text-neutral-700">{v}</dd>
            </div>
          ))}
        </dl>
      )}

      <div className="flex items-center gap-3">
        {(hiddenCount > 0 || open) && (
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            className="inline-flex items-center gap-0.5 font-medium text-[#EA580C] hover:underline"
          >
            {open ? "Show less" : `+${hiddenCount} more`}
            <ChevronDown size={11} className={open ? "rotate-180" : ""} aria-hidden />
          </button>
        )}
        {datasheet && (
          <a
            href={datasheet}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 font-medium text-neutral-500 hover:text-neutral-900"
          >
            <FileText size={11} aria-hidden /> Datasheet
          </a>
        )}
      </div>
    </div>
  );
}