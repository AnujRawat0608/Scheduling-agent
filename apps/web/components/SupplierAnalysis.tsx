"use client";

import { useCallback, useEffect, useState } from "react";
import type { QuoteScore } from "../lib/procurementApi";
import { useSupplierTrust } from "../lib/supplierTrustApi";
import { compareSpecs, type SpecSource } from "../lib/specCompare";

type Quote = QuoteScore & SpecSource & { moq?: number; quantityAvailable?: number };
type Trust = NonNullable<ReturnType<typeof useSupplierTrust>["data"]>;
type SpecStatus = "match" | "mismatch" | "unconfirmed";

function TrustLoader({ id, onLoad }: { id: string; onLoad: (id: string, t: Trust) => void }) {
  const { data } = useSupplierTrust(id);
  useEffect(() => {
    if (data) onLoad(id, data);
  }, [id, data, onLoad]);
  return null;
}

const percent = (v: number | null | undefined) =>
  v === null || v === undefined ? "Unknown" : `${Math.round(v * 100)}%`;

function trustInfo(t?: Trust) {
  return {
    verified: t ? (t.compliance.businessVerified ? "Yes" : "No") : "Unknown",
    provided: t ? t.compliance.documents.filter((d) => d.provided).length : null,
    total: t ? t.compliance.documents.length : null,
    response: percent(t?.performance.quoteResponseRate),
    onTime: percent(t?.performance.onTimeRate),
  };
}

const sizes = (text: string) =>
  (text.match(/\d+(\.\d+)?\s*[GT]B\b/gi) ?? []).map((s) => s.replace(/\s+/g, "").toUpperCase());

const specValue = (q: Quote, name: string) =>
  String(Object.entries(q.specs ?? {}).find(([k]) => k.toLowerCase() === name)?.[1] ?? "")
    .trim()
    .toLowerCase();

/**
 * Checks storage size and brand against the requested item text.
 * A brand counts as requested only if some offer lists it and the item text contains it.
 * Items with neither a size nor a known brand can't be checked, so they are not blocked.
 */
function checkSpecs(q: Quote, item: string, allQuotes: Quote[]): SpecStatus {
  const wantedBrand = allQuotes
    .map((o) => specValue(o, "brand"))
    .find((b) => b && item.toLowerCase().includes(b));
  const wantedSizes = sizes(item);
  const offeredSizes = sizes(Object.values(q.specs ?? {}).join(" | "));
  const brand = specValue(q, "brand");

  if (wantedBrand && brand && brand !== wantedBrand) return "mismatch";

  const sizeMissing = wantedSizes.some((s) => !offeredSizes.includes(s));
  if (sizeMissing && wantedSizes.length === 1 && offeredSizes.length > 0) return "mismatch";

  if (sizeMissing || (wantedBrand && !brand)) return "unconfirmed";
  return "match";
}

export function SupplierAnalysis({
  quotes, item, quantity, quantityStated, show, isRecommended, specStatus,
}: {
  quotes: Quote[];
  item: string;
  quantity: number;
  /** False when the buyer gave no quantity (quantity is then a placeholder). Defaults to true. */
  quantityStated?: boolean;
  show: (amount: number, from: string) => string;
  isRecommended: (q: QuoteScore) => boolean;
  /** Optional: overrides the built-in size and brand check. */
  specStatus?: (q: QuoteScore) => SpecStatus;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [trust, setTrust] = useState<Record<string, Trust>>({});
  const onLoad = useCallback((id: string, t: Trust) => {
    setTrust((all) => (all[id] === t ? all : { ...all, [id]: t }));
  }, []);

  if (quotes.length < 2) return null;

  const currency = quotes[0].buyerCurrency;
  const rows = quotes.map((q) => {
    const total = q.pricing?.converted.total ?? q.totalCost;
    const spec = specStatus ? specStatus(q) : checkSpecs(q, item, quotes);
    const problems: string[] = [];
    const notes: string[] = [];
    if (total === null) problems.push("no total");
    // Use the backend's flags, not a local comparison: when no quantity was stated the
    // quantity is a placeholder, and the backend leaves these flags unset.
    if (q.meetsStock === false) problems.push("not enough stock");
    // Below MOQ is a problem (not a note) so the supplier can't be named the best offer.
    if (q.meetsMoq === false) problems.push(`MOQ is ${q.moq}`);
    if (spec === "mismatch") problems.push("doesn't match the request");
    if (spec === "unconfirmed") problems.push("specs not confirmed");
    if (q.meetsDeadline === false) notes.push("misses deadline");
    if (q.shippingKnown === false) notes.push("shipping not quoted");
    const info = trustInfo(q.supplierId ? trust[q.supplierId] : undefined);
    return { q, total, spec, problems, notes, info };
  });

  const specRows = compareSpecs(quotes).filter((s) => s.values.some((v) => v !== "Unknown"));
  const eligible = rows.filter((r) => !r.problems.length).sort((a, b) => a.total! - b.total!);
  const [best, next] = eligible;
  const totals = rows.flatMap((r) => (r.total === null ? [] : [r.total]));

  // Ignore wrong products when judging whether prices look odd
  const comparable = rows.filter((r) => r.total !== null && r.spec !== "mismatch");
  const prices = comparable.map((r) => r.total!);
  const suspicious = prices.length > 1 && Math.max(...prices) > 5 * Math.min(...prices);
  const names = comparable.map((r) => r.q.supplierName).join(" and ");

  const points: string[] = [];
  if (!best) {
    points.push(
      comparable.length
        ? `Verdict: don't order yet. Let the agent confirm specs, price and stock with ${names}. It will get back to you as soon as possible.`
        : "Verdict: no offer passes the checks. Search for more suppliers.",
    );
  } else if (suspicious) {
    points.push(
      `Verdict: don't order yet. Prices differ by more than 5x, so let the agent confirm them with ${names}. It will get back to you as soon as possible.`,
    );
  } else if (next) {
    const saved = next.total! - best.total!;
    const pct = next.total ? ((saved / next.total) * 100).toFixed(1) : "0";
    points.push(`${best.q.supplierName} saves ${show(saved, currency)} (${pct}%) against ${next.q.supplierName}.`);
  } else {
    points.push(`${best.q.supplierName} is the only offer that passes all checks.`);
  }

  if (best) {
    for (const r of rows) {
      if (r === best || r.spec === "mismatch") continue;
      const { provided, total, verified } = r.info;
      if (provided !== null && best.info.provided !== null && provided > best.info.provided) {
        points.push(
          `${r.q.supplierName} has ${provided} of ${total} documents; ${best.q.supplierName} has ${best.info.provided} of ${best.info.total}.`,
        );
      }
      if (verified === "Yes" && best.info.verified === "No") {
        points.push(`${r.q.supplierName} is a verified business; ${best.q.supplierName} is not.`);
      }
    }
  }

  for (const r of rows) {
    const facts = [
      `${r.q.leadTimeDays}-day delivery`,
      r.q.pricing ? (r.q.pricing.converted.shipping > 0 ? "charges shipping" : "no shipping charge") : "",
      r.info.provided !== null ? `${r.info.provided} of ${r.info.total} documents` : "documents unknown",
      `quote response: ${r.info.response}`,
      `on-time: ${r.info.onTime}`,
      ...r.problems,
      ...r.notes,
    ].filter(Boolean);
    points.push(`${r.q.supplierName}: ${facts.join(", ")}.`);
  }

  async function download() {
    setError(null);
    try {
      const ExcelJS = (await import("exceljs")).default;
      const wb = new ExcelJS.Workbook();

      const summary = wb.addWorksheet("Summary");
      summary.columns = [{ width: 120 }];
      summary.addRow([quantityStated === false ? `${item} (per unit)` : `${item} x ${quantity}`]).font = { bold: true };
      points.forEach((p) => summary.addRow([p]));

      const sheet = wb.addWorksheet("Comparison");
      sheet.columns = [
        "Supplier", "Country", "Product", "Unit price", "Currency",
        `Total (${currency})`, `Difference vs lowest (${currency})`,
        "Lead time (days)", "Recommended", "Issues",
        "Verified business", "Documents", "Quote response", "On-time delivery",
      ].map((header) => ({ header, width: 22 }));
      sheet.getRow(1).font = { bold: true };

      const last = rows.length + 1;
      const lowest = Math.min(...totals);
      rows.forEach((r, i) => {
        const n = i + 2;
        sheet.addRow([
          r.q.supplierName,
          r.q.supplierCountry ?? "Unknown",
          r.q.offerItem ?? item,
          r.q.unitPrice,
          r.q.currency,
          r.total,
          r.total === null
            ? null
            : { formula: `F${n}-MIN($F$2:$F$${last})`, result: r.total - lowest },
          r.q.leadTimeDays,
          // Never mark an offer that failed a check, or any offer while prices are in doubt.
          isRecommended(r.q) && !r.problems.length && !suspicious ? "Yes" : "No",
          [...r.problems, ...r.notes].join(", "),
          r.info.verified,
          r.info.provided === null ? "Unknown" : `${r.info.provided} of ${r.info.total}`,
          r.info.response,
          r.info.onTime,
        ]);
      });
      [4, 6, 7].forEach((c) => (sheet.getColumn(c).numFmt = "#,##0.00"));

      const specs = wb.addWorksheet("Specifications");
      specs.addRow(["Specification", ...quotes.map((q) => q.supplierName), "Result"]).font = { bold: true };
      specRows.forEach((s) => {
        const row = specs.addRow([s.key, ...s.values, s.status]);
        if (s.status === "Different") {
          row.eachCell((c) => {
            c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFDE68A" } };
          });
        }
      });
      // specs.columns is null when no columns were defined up front, so set widths per column.
      for (let c = 1; c <= quotes.length + 2; c++) specs.getColumn(c).width = 24;

      const buffer = await wb.xlsx.writeBuffer();
      const url = URL.createObjectURL(new Blob([buffer]));
      const a = document.createElement("a");
      a.href = url;
      a.download = `supplier-analysis-${new Date().toLocaleDateString("en-CA")}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setError("Couldn't create the Excel file.");
    }
  }

  return (
    <div className="space-y-2 text-xs">
      {quotes.map((q, i) =>
        q.supplierId ? <TrustLoader key={`${q.supplierId}-${i}`} id={q.supplierId} onLoad={onLoad} /> : null,
      )}
      <p className="font-medium text-neutral-800">{points[0]}</p>
      <div className="flex gap-2">
        <button
          onClick={() => setOpen((o) => !o)}
          className="rounded-md border border-[#EA580C] px-3 py-1.5 font-medium text-[#EA580C]"
        >
          {open ? "Hide analysis" : "Analyse suppliers"}
        </button>
        {open && (
          <button onClick={download} className="rounded-md bg-[#EA580C] px-3 py-1.5 font-medium text-white">
            Download Excel
          </button>
        )}
      </div>

      {open && (
        <ul className="list-disc space-y-1 rounded-lg border border-neutral-200 bg-white py-3 pl-8 pr-3 text-neutral-700">
          {points.map((p, i) => <li key={i}>{p}</li>)}
        </ul>
      )}

      {open && (
        <div className="overflow-x-auto rounded-lg border border-neutral-200">
          {specRows.length === 0 ? (
            <p className="px-3 py-2 text-neutral-500">No specifications provided for these offers.</p>
          ) : (
            <>
              <table className="w-full text-left">
                <thead className="bg-neutral-50">
                  <tr>
                    {["Specification", ...quotes.map((q) => q.supplierName)].map((h, i) => (
                      <th key={i} className="px-3 py-2">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-200">
                  {specRows.map((s) => (
                    <tr key={s.key}>
                      <td className="px-3 py-2 font-medium">{s.key}</td>
                      {s.values.map((v, i) => (
                        <td
                          key={i}
                          className={`px-3 py-2 ${
                            v === "Unknown"
                              ? "text-neutral-400"
                              : s.status === "Different"
                                ? "bg-amber-500/20 font-medium"
                                : ""
                          }`}
                        >
                          {v}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="px-3 py-2 text-[11px] text-neutral-500">
                Highlighted values differ between suppliers. Grey &quot;Unknown&quot; means the supplier didn&apos;t provide it.
              </p>
            </>
          )}
        </div>
      )}
      {error && <p className="text-red-600">{error}</p>}
    </div>
  );
}