"use client";

import { useCallback, useEffect, useState } from "react";
import type { QuoteScore } from "../lib/procurementApi";
import { useSupplierTrust } from "../lib/supplierTrustApi";
import { formatMoney } from "../lib/format";

type Quote = QuoteScore & { moq?: number; quantityAvailable?: number };
type Trust = NonNullable<ReturnType<typeof useSupplierTrust>["data"]>;

/** Loads one supplier's trust data (a hook can't be called inside a loop). */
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

export function SupplierAnalysis({
  quotes, item, quantity, show, isRecommended,
}: {
  quotes: Quote[];
  item: string;
  quantity: number;
  show: (amount: number, from: string) => string;
  isRecommended: (q: QuoteScore) => boolean;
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
    const problems: string[] = [];
    if (total === null) problems.push("no total");
    if (q.meetsDeadline === false) problems.push("misses deadline");
    if (q.quantityAvailable !== undefined && q.quantityAvailable < quantity) problems.push("not enough stock");
    const notes: string[] = [];
    if (q.moq !== undefined && q.moq > quantity) notes.push(`MOQ is ${q.moq}`);
    if (q.shippingKnown === false) notes.push("shipping not quoted");
    const info = trustInfo(q.supplierId ? trust[q.supplierId] : undefined);
    return { q, total, problems, notes, info };
  });

  const eligible = rows
    .filter((r) => !r.problems.length)
    .sort((a, b) => a.total! - b.total!);
  const [best, next] = eligible;
  const totals = rows.flatMap((r) => (r.total === null ? [] : [r.total]));
  const suspicious = Math.max(...totals) > 5 * Math.min(...totals);

  const points: string[] = [];
  if (!best) {
    points.push("No offer passes the deadline, stock and pricing checks.");
  } else if (suspicious) {
    points.push("Prices differ by more than 5x. Confirm them before relying on any savings figure.");
  } else if (next) {
    const saved = next.total! - best.total!;
    const pct = next.total ? ((saved / next.total) * 100).toFixed(1) : "0";
    points.push(`${best.q.supplierName} saves ${show(saved, currency)} (${pct}%) against ${next.q.supplierName}.`);
  }

  // Where another supplier is stronger than the cheapest eligible one.
  if (best) {
    for (const r of rows) {
      if (r === best) continue;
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
      summary.addRow([`${item} x ${quantity}`]).font = { bold: true };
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
          isRecommended(r.q) ? "Yes" : "No",
          [...r.problems, ...r.notes].join(", "),
          r.info.verified,
          r.info.provided === null ? "Unknown" : `${r.info.provided} of ${r.info.total}`,
          r.info.response,
          r.info.onTime,
        ]);
      });
      [4, 6, 7].forEach((c) => (sheet.getColumn(c).numFmt = "#,##0.00"));

      const buffer = await wb.xlsx.writeBuffer();
      const url = URL.createObjectURL(new Blob([buffer]));
      const a = document.createElement("a");
      a.href = url;
      a.download = `supplier-analysis-${new Date().toISOString().slice(0, 10)}.xlsx`;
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
      {error && <p className="text-red-600">{error}</p>}
    </div>
  );
}