"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import * as XLSX from "xlsx";
import { FileSpreadsheet, Download, X } from "lucide-react";
import { createSupplyChainOffer, type CreateOfferInput } from "../lib/supplyChainApi";
import {
  CATEGORIES,
  CATEGORY_TREE,
  CONDITIONS,
  DISPATCH_STATUSES,
  TAX_TYPES,
  UNITS,
  getSpecTemplate,
  COMMON_CERTIFICATIONS,
  INCOTERMS,
} from "../lib/catalogTaxonomy";
import { COUNTRIES } from "../lib/countries";
import { CURRENCIES, downloadTemplate } from "../lib/productTemplate";

const MAX_ROWS = 200;

type Parsed = { row: number; name: string; payload?: CreateOfferInput; errors: string[] };

/** Case-insensitive match against an allowed list. */
const pick = (value: string, list: readonly string[]) =>
  list.find((x) => x.toLowerCase() === value.toLowerCase());

function parseRow(r: Record<string, unknown>, row: number, supplierName: string): Parsed {
  const errors: string[] = [];
  const text = (col: string) => String(r[col] ?? "").trim();
  const num = (col: string, fallback: number | null, min: number, whole = false) => {
    const raw = text(col).replace(/,/g, "");
    const n = raw === "" ? fallback : Number(raw);
    if (n === null || !Number.isFinite(n) || n < min || (whole && !Number.isInteger(n))) {
      errors.push(`${col.replace("*", "")}: enter a ${whole ? "whole " : ""}number, ${min} or more`);
      return 0;
    }
    return n;
  };
  const choice = (col: string, list: readonly string[], fallback: string) => {
    const v = text(col);
    if (!v) return fallback;
    const match = pick(v, list);
    if (!match) errors.push(`${col.replace("*", "")}: use one of ${list.join(", ")}`);
    return match ?? fallback;
  };

  const optional = (col: string, list: readonly string[]) => choice(col, list, "") || null;
  const optionalNum = (col: string, min: number, whole = false) =>
    text(col) ? num(col, null, min, whole) : null;
  const yesNo = (col: string) => {
    const v = optional(col, ["Yes", "No"]);
    return v === null ? null : v === "Yes";
  };

  const certifications = text("Certifications (comma separated)")
    .split(",")
    .map((c) => c.trim())
    .filter(Boolean)
    .map((c) => pick(c, COMMON_CERTIFICATIONS) ?? c);
  const datasheetUrl = text("Datasheet link");
  if (datasheetUrl && !/^https?:\/\//i.test(datasheetUrl)) errors.push("Datasheet link must start with http:// or https://");
  const hsCode = text("HS code").replace(/[\s.]/g, "");
  if (hsCode && !/^\d{4,10}$/.test(hsCode)) errors.push("HS code needs 4 to 10 digits");
  const until = r["Price valid until"];
  const priceValidUntil = until instanceof Date ? until.toISOString().slice(0, 10) : text("Price valid until");
  if (priceValidUntil && !/^\d{4}-\d{2}-\d{2}$/.test(priceValidUntil)) errors.push("Price valid until: enter a date");

  const item = text("Product name*");
  const description = text("Description*");
  if (!item) errors.push("Product name is missing");
  if (description.length < 20) errors.push("Description needs at least 20 characters");

  const category = pick(text("Category*"), CATEGORIES) ?? "";
  if (!category) errors.push("Category is missing or not in the Categories sheet");
  const subs: readonly string[] = CATEGORY_TREE[category] ?? [];
  const subcategory = pick(text("Subcategory"), subs) ?? "";
  if (subs.length && !subcategory) errors.push("Subcategory is missing or doesn't match the category");

  const specs: Record<string, string> = {};
  const template = getSpecTemplate(category || null, subcategory || null);
  for (const part of text("Specifications (Name: value; Name: value)").split(";")) {
    if (!part.trim()) continue;
    const i = part.indexOf(":");
    const key = part.slice(0, i).trim();
    const value = part.slice(i + 1).trim();
    if (i < 1 || !value) errors.push(`Specification "${part.trim()}" should look like Name: value`);
    else specs[pick(key, template.map((f) => f.key)) ?? key] = value;
  }
  for (const f of template) {
    if (f.required && !specs[f.key]) errors.push(`Specification "${f.key}" is required`);
  }

  const unitPrice = num("Unit price*", null, 0.01);
  const currency = choice("Currency*", CURRENCIES, "");
  if (!text("Currency*")) errors.push("Currency is missing");
  const quantityAvailable = num("Quantity available*", null, 0, true);
  const moq = num("MOQ", 1, 1, true);
  if (quantityAvailable > 0 && moq > quantityAvailable) errors.push("MOQ is larger than quantity available");

  const unit = text("Unit");
  const unitMatch = UNITS.find((u) => [u.value, u.label].some((x) => x.toLowerCase() === unit.toLowerCase()));
  if (unit && !unitMatch) errors.push(`Unit: use one of ${UNITS.map((u) => u.label).join(", ")}`);

  const condition = text("Condition");
  const conditionMatch = CONDITIONS.find((c) =>
    [c.value, c.label].some((x) => x.toLowerCase() === condition.toLowerCase())
  );
  if (condition && !conditionMatch) errors.push(`Condition: use one of ${CONDITIONS.map((c) => c.label).join(", ")}`);

  const taxType = choice("Tax type", TAX_TYPES, "None");
  const taxRate = taxType === "None" ? 0 : num("Tax rate %", null, 0);
  if (taxRate > 100) errors.push("Tax rate can't be above 100");

  const payload: CreateOfferInput = {
    item,
    description,
    category,
    subcategory: subcategory || null,
    supplierName,
    unitPrice,
    currency,
    quantityAvailable,
    moq,
    leadTimeDays: num("Lead time (days)*", null, 0, true),
    shippingCost: num("Shipping cost", 0, 0),
    unitOfMeasure: unitMatch?.value ?? "piece",
    dispatchStatus: choice("Dispatch status", DISPATCH_STATUSES, "Dispatch ready"),
    taxType,
    taxRate,
    taxInclusive: text("Price includes tax (yes/no)").toLowerCase() === "yes",
    brand: text("Brand") || null,
    mpn: text("Part number") || null,
    sku: text("SKU") || null,
    condition: conditionMatch?.value ?? "new",
    specs: Object.keys(specs).length ? specs : undefined,
    countryOfOrigin: optional("Country of origin", COUNTRIES),
    packSize: optionalNum("Units per pack", 1, true),
    datasheetUrl: datasheetUrl || null,
    authorizedDistributor: yesNo("Authorized distributor"),
    warrantyMonths: optionalNum("Warranty (months)", 0, true),
    certifications: certifications.length ? certifications : null,
    unitWeightGrams: optionalNum("Unit weight (g)", 0.001),
    shipFromCity: text("Ships from city") || null,
    shipFromCountry: optional("Ships from country", COUNTRIES),
    incoterm: optional("Incoterm", INCOTERMS.map((i) => i.value)),
    sampleAvailable: yesNo("Samples available"),
    priceValidUntil: priceValidUntil || null,
    hsCode: hsCode || null,
    imageUrls: [],
    status: "draft", // photos are added before the supplier makes it active
  };

  return { row, name: item || "(no name)", payload: errors.length ? undefined : payload, errors };
}

export function BulkImport({ supplierName }: { supplierName: string }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Parsed[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const ready = rows.filter((r) => r.payload);

  async function readFile(file: File) {
    setRows([]);
    setMessage("");
    try {
      const wb = XLSX.read(await file.arrayBuffer(), { cellDates: true });
      const sheet = wb.Sheets["Products"] ?? wb.Sheets[wb.SheetNames[0]];
      // Rows with only a dropdown or formatting and no product name are still real rows.
      const data = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "", blankrows: false });
      if (!data.length) return setMessage("No products found. Fill in the Products sheet and upload it again.");
      if (data.length > MAX_ROWS) return setMessage(`Upload up to ${MAX_ROWS} products at a time.`);
      if (!("Product name*" in data[0])) return setMessage("Column names don't match. Use the template.");
      // __rowNum__ is the sheet row (0-based), so errors point at the right line even with blank rows.
      setRows(data.map((r) => parseRow(r, (r as { __rowNum__?: number }).__rowNum__! + 1, supplierName)));
    } catch {
      setMessage("Couldn't read this file. Upload an .xlsx, .xls or .csv file.");
    }
  }

  async function importRows() {
    setBusy(true);
    const left = rows.filter((r) => !r.payload);
    let added = 0;
    // One at a time, so one bad row doesn't stop the rest.
    for (const r of ready) {
      setMessage(`Adding ${added + 1} of ${ready.length}…`);
      try {
        await createSupplyChainOffer(r.payload!);
        added++;
      } catch (err) {
        left.push({ ...r, errors: [(err as Error).message] });
      }
    }
    // Only failed rows stay listed, so pressing Import again can't duplicate the added ones.
    setRows(left);
    setMessage(`Added ${added} as drafts. Add a photo to each, then set it to Active.`);
    setBusy(false);
    queryClient.invalidateQueries({ queryKey: ["supply-chain"] });
    queryClient.invalidateQueries({ queryKey: ["supplier-offers-mine"] });
  }

  function close() {
    setOpen(false);
    setRows([]);
    setMessage("");
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex items-center gap-1.5 rounded-full border border-neutral-200 bg-white px-3.5 py-2 text-xs font-medium text-neutral-700 hover:border-neutral-300"
      >
        <FileSpreadsheet size={14} />
        Import from Excel
      </button>

      {open && (
        <div role="dialog" aria-modal="true" aria-label="Import from Excel" className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="flex max-h-[85vh] w-full max-w-lg flex-col gap-4 rounded-2xl bg-white p-6 text-neutral-900">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">Import from Excel</h2>
              <button type="button" onClick={close} disabled={busy} aria-label="Close" className="disabled:opacity-40">
                <X size={18} />
              </button>
            </div>
            <button type="button" onClick={downloadTemplate} className="flex items-center gap-1.5 self-start text-sm font-medium text-[#3d6bff] hover:underline">
              <Download size={14} />
              Download template
            </button>
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) readFile(file);
              }}
              className="text-sm"
            />
            {message && <p role="status" className="text-sm text-neutral-600">{message}</p>}
            {rows.length > 0 && (
              <ul className="min-h-0 flex-1 divide-y divide-neutral-100 overflow-y-auto text-sm">
                {rows.map((r) => (
                  <li key={r.row} className="py-2">
                    <span className="font-medium">Row {r.row}: {r.name}</span>
                    <span className={`block text-xs ${r.errors.length ? "text-red-600" : "text-green-700"}`}>
                      {r.errors.join(". ") || "Ready"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <button
              type="button"
              onClick={importRows}
              disabled={busy || !ready.length}
              className="rounded-xl bg-[#3d6bff] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-40"
            >
              {busy ? "Importing…" : `Import ${ready.length} ${ready.length === 1 ? "product" : "products"}`}
            </button>
          </div>
        </div>
      )}
    </>
  );
}