"use client";

import { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { formatMoney } from "../../../../lib/format";
import type { QuoteScore, RfqRequestInput } from "../../../../lib/procurementApi";

const RFQ_REASONS = ["Below MOQ", "Urgent", "Bulk discount", "Customization", "Other"];

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export type RfqFormValues = Omit<RfqRequestInput, "lineItemIndex" | "supplierId" | "offerItem">;

export function RfqFormModal({
  q, item, defaultQty, qtyStated, defaultDate, sending, error, onSubmit, onClose,
}: {
  q: QuoteScore;
  item: string;
  defaultQty: number;
  qtyStated: boolean;
  defaultDate?: string;
  sending: boolean;
  error: string | null;
  onSubmit: (v: RfqFormValues) => void;
  onClose: () => void;
}) {
  // If the buyer never gave a quantity, don't pre-fill "1": make them choose.
  const [qty, setQty] = useState(qtyStated ? String(defaultQty) : "");
  const [date, setDate] = useState(defaultDate ?? "");
  const [target, setTarget] = useState("");
  const [max, setMax] = useState("");

  // Pre-fill the reason and a note when the request doesn't fit the supplier's MOQ or stock.
  const belowMoq = qtyStated && q.meetsMoq === false;
  const lowStock = qtyStated && q.meetsStock === false;
  const [reasons, setReasons] = useState<string[]>(belowMoq ? ["Below MOQ"] : []);
  const [notes, setNotes] = useState(
    belowMoq
      ? `We need ${defaultQty} units, but your minimum order is ${q.moq}. Can you accommodate a smaller quantity, or tell us what's possible?`
      : lowStock
        ? `We need ${defaultQty} units and your listing shows ${q.quantityAvailable}. Can you supply the full quantity, or in batches?`
        : ""
  );
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  function submit() {
    const quantity = Number(qty);
    if (!Number.isInteger(quantity) || quantity < 1) return setLocalError("Enter a whole-number quantity.");
    if (date && date < todayIso()) return setLocalError("The need-by date is in the past.");
    const t = target.trim() ? Number(target) : undefined;
    const m = max.trim() ? Number(max) : undefined;
    if (t !== undefined && !(t > 0)) return setLocalError("Target price must be more than 0.");
    if (m !== undefined && !(m > 0)) return setLocalError("Maximum price must be more than 0.");
    if (t !== undefined && m !== undefined && m < t) return setLocalError("Maximum can't be below the target.");
    setLocalError(null);
    onSubmit({
      quantity,
      requiredBy: date || undefined,
      targetUnitPrice: t,
      maxUnitPrice: m,
      reasons,
      notes: notes.trim() || undefined,
    });
  }

  const input =
    "w-full rounded-md border border-neutral-200 bg-white px-3 py-2 text-xs text-neutral-900 outline-none focus:border-[#EA580C] focus:ring-2 focus:ring-[#EA580C]/20";
  const label = "mb-1 block text-[10px] font-semibold uppercase tracking-wider text-neutral-500";

  // Part number, brand and certifications, so the buyer can confirm the exact part.
  const specs = q.productSpecs;
  const certs = specs?.certifications ?? [];
  const hasSpecLine = !!(specs?.mpn || specs?.brand || certs.length > 0);

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div
        className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="border-b border-neutral-200 px-5 py-4">
          <h2 className="text-sm font-semibold text-neutral-900">Request a quote from {q.supplierName}</h2>
          <p className="mt-0.5 text-[11px] text-neutral-500">
            {item} · listed at {formatMoney(q.unitPrice, q.currency)}
            {typeof q.moq === "number" && ` · MOQ ${q.moq}`}
            {typeof q.quantityAvailable === "number" && ` · ${q.quantityAvailable} listed`}
          </p>
          {hasSpecLine && (
            <p className="mt-0.5 text-[11px] text-neutral-500">
              {specs?.mpn && (
                <>
                  Part no. <span className="font-mono text-neutral-800">{specs.mpn}</span>
                </>
              )}
              {[specs?.brand, certs.length > 0 ? certs.join(", ") : null]
                .filter(Boolean)
                .map((part, i) => (
                  <span key={i}>
                    {specs?.mpn || i > 0 ? " · " : ""}
                    {part}
                  </span>
                ))}
            </p>
          )}
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={label}>Quantity</label>
              <input
                className={input}
                inputMode="numeric"
                placeholder="How many units?"
                value={qty}
                onChange={(e) => setQty(e.target.value)}
              />
            </div>
            <div>
              <label className={label}>Need by</label>
              <input type="date" className={input} min={todayIso()} value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div>
              <label className={label}>Target unit price ({q.currency}), optional</label>
              <input className={input} inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} />
              <p className="mt-1 text-[10px] text-neutral-400">Shared with the supplier.</p>
            </div>
            <div>
              <label className={label}>Max unit price ({q.currency}), optional</label>
              <input className={input} inputMode="decimal" value={max} onChange={(e) => setMax(e.target.value)} />
              <p className="mt-1 text-[10px] text-neutral-400">Private. Used to flag quotes above it.</p>
            </div>
          </div>

          <div>
            <label className={label}>Why a quote?</label>
            <div className="flex flex-wrap gap-1.5">
              {RFQ_REASONS.map((r) => {
                const on = reasons.includes(r);
                return (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setReasons((s) => (on ? s.filter((x) => x !== r) : [...s, r]))}
                    className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                      on ? "border-[#EA580C] bg-[#EA580C]/10 text-[#EA580C]" : "border-neutral-200 text-neutral-600 hover:border-neutral-300"
                    }`}
                  >
                    {r}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className={label}>Notes for the supplier, optional</label>
            <textarea className={`${input} h-20 resize-none`} maxLength={300} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>

          {(localError || error) && (
            <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">{localError ?? error}</p>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-neutral-200 px-5 py-3">
          <button onClick={onClose} className="rounded-md border border-neutral-200 px-3 py-1.5 text-[11px] font-medium text-neutral-700 hover:bg-neutral-50">
            Cancel
          </button>
          <button
            onClick={submit}
            disabled={sending}
            className="rounded-md bg-[#EA580C] px-4 py-1.5 text-[11px] font-medium text-white transition hover:bg-[#EA580C]/90 disabled:opacity-40"
          >
            {sending ? "Sending…" : "Send RFQ"}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}