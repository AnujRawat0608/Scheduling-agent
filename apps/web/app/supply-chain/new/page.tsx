"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Package,
  Tag,
  DollarSign,
  Truck,
  ShieldCheck,
  UploadCloud,
  Trash2,
  Plus,
  ChevronRight,
  ChevronDown,
  Star,
  AlertCircle,
  CheckCircle2,
} from "lucide-react";
import { fetchCurrentSupplier, type Supplier } from "../../../lib/supplierAuthApi";
import {
  createSupplyChainOffer,
  updateSupplyChainOffer,
  fetchMyOffer,
  uploadProductImage,
  resolveImageUrl,
  type CreateOfferInput,
  type SupplierOffer,
  type OfferStatus,
  type PriceTier,
} from "../../../lib/supplyChainApi";
import { COUNTRIES } from "../../../lib/countries";
import {
  CATEGORIES,
  CATEGORY_TREE,
  COMMON_CERTIFICATIONS,
  CONDITIONS,
  DISPATCH_STATUSES,
  INCOTERMS,
  TAX_TYPES,
  UNITS,
  getSpecTemplate,
} from "../../../lib/catalogTaxonomy";

// Keep the codes in sync with SUPPORTED_CURRENCIES in lib/catalogTaxonomy.ts (the API checks the same list).
const CURRENCIES = [
  { code: "INR", symbol: "₹", label: "INR – Indian Rupee" },
  { code: "USD", symbol: "$", label: "USD – US Dollar" },
  { code: "EUR", symbol: "€", label: "EUR – Euro" },
  { code: "GBP", symbol: "£", label: "GBP – British Pound" },
  { code: "AED", symbol: "AED", label: "AED – UAE Dirham" },
  { code: "SGD", symbol: "S$", label: "SGD – Singapore Dollar" },
  { code: "CNY", symbol: "¥", label: "CNY – Chinese Yuan" },
  { code: "TWD", symbol: "NT$", label: "TWD – New Taiwan Dollar" },
  { code: "HKD", symbol: "HK$", label: "HKD – Hong Kong Dollar" },
];

// Starting currency for a new product, based on where the supplier is. They can change it.
const CURRENCY_BY_COUNTRY: Record<string, string> = {
  India: "INR",
  "United States": "USD",
  "United Arab Emirates": "AED",
  "United Kingdom": "GBP",
  Singapore: "SGD",
  China: "CNY",
  Taiwan: "TWD",
  "Hong Kong": "HKD",
  Germany: "EUR",
  France: "EUR",
  Italy: "EUR",
  Spain: "EUR",
  Netherlands: "EUR",
  Ireland: "EUR",
  Belgium: "EUR",
  Austria: "EUR",
  Portugal: "EUR",
  Finland: "EUR",
  Greece: "EUR",
};

const GST_RATES = ["0", "5", "12", "18", "28"];
const MAX_IMAGES = 5;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_TIERS = 6;
const MIN_DESCRIPTION = 20;

// Error keys that live inside the collapsible "More details" card.
const MORE_KEYS = ["hsCode", "datasheetUrl", "unitWeightGrams", "warrantyMonths", "priceValidUntil"];

const STATUS_OPTIONS: { value: OfferStatus; label: string }[] = [
  { value: "active", label: "Active - visible to buyers" },
  { value: "draft", label: "Draft - only you can see it" },
  { value: "inactive", label: "Inactive - hidden, kept for later" },
];

/* ---------- helpers ---------- */

type Tri = "" | "yes" | "no";
const triFrom = (b: boolean | null | undefined): Tri => (b == null ? "" : b ? "yes" : "no");
const triTo = (t: Tri): boolean | null => (t === "" ? null : t === "yes");
const textOrNull = (s: string) => (s.trim() ? s.trim() : null);
const numOrNull = (s: string) => (s.trim() === "" ? null : Number(s));
const toNum = (s: string) => (s.trim() === "" ? NaN : Number(s));
const has2dp = (n: number) => Math.abs(Math.round(n * 100) - n * 100) < 1e-6;
const isInt = (n: number) => Number.isInteger(n);
const todayStr = () => new Date().toISOString().slice(0, 10);

// Specs that have their own field in the form. A spec row with one of these names is a duplicate.
const SPEC_ALIASES = {
  brand: ["brand", "manufacturer", "brand / manufacturer"],
  mpn: ["part number (mpn)", "part number", "mpn", "manufacturer part number"],
  warranty: ["warranty"],
} as const;
type DedicatedField = keyof typeof SPEC_ALIASES;
const aliasOf = (key: string): DedicatedField | null =>
  (Object.keys(SPEC_ALIASES) as DedicatedField[]).find((f) =>
    (SPEC_ALIASES[f] as readonly string[]).includes(key.trim().toLowerCase())
  ) ?? null;

/** "1 year" -> 12, "18 months" -> 18. Returns null when it can't tell. */
function parseWarrantyMonths(v: string): number | null {
  const m = /^(\d+(?:\.\d+)?)\s*(years?|yrs?|y|months?|mos?|m)\b/i.exec(v.trim());
  if (!m) return null;
  const n = Number(m[1]) * (/^y/i.test(m[2]) ? 12 : 1);
  return Number.isInteger(n) && n >= 0 && n <= 240 ? n : null;
}

// The API's Supplier type may not list every profile field, so read the optional ones defensively.
type SupplierExtras = { country?: string | null; city?: string | null; verificationStatus?: string | null };

interface SpecRow {
  id: number;
  key: string;
  value: string;
  /** Row comes from the category template: the name is fixed, only the value is edited. */
  fixed: boolean;
}
let specIdCounter = 0;
const nextSpecId = () => ++specIdCounter;

/** Rebuilds the spec rows for a category: template rows first (keeping typed values), then custom rows. */
function buildSpecRows(prev: SpecRow[], category: string, subcategory: string): SpecRow[] {
  const template = getSpecTemplate(category || null, subcategory || null);
  const typed = new Map<string, string>();
  for (const r of prev) {
    if (r.value.trim()) typed.set(r.key.trim().toLowerCase(), r.value);
  }
  const used = new Set<string>();
  const rows: SpecRow[] = template.map((f) => {
    const k = f.key.toLowerCase();
    used.add(k);
    return { id: nextSpecId(), key: f.key, value: typed.get(k) ?? "", fixed: true };
  });
  for (const r of prev) {
    if (!r.value.trim()) continue;
    const k = r.key.trim().toLowerCase();
    if (used.has(k)) continue;
    used.add(k);
    rows.push({ id: r.id, key: r.key, value: r.value, fixed: false });
  }
  if (!rows.some((r) => !r.fixed)) rows.push({ id: nextSpecId(), key: "", value: "", fixed: false });
  return rows;
}

interface TierRow {
  id: number;
  minQty: string;
  price: string;
}
let tierIdCounter = 0;

interface ImageItem {
  key: string;
  /** Already stored on the server. */
  url?: string;
  /** Picked in this session, uploaded on save. */
  file?: File;
  preview: string;
}

const inputBase =
  "w-full rounded-xl border bg-white px-4 py-2.5 text-sm text-neutral-900 outline-none transition placeholder:text-neutral-400 focus:ring-1 disabled:bg-neutral-50 disabled:text-neutral-400";

function inputClass(invalid?: boolean, extra = "") {
  const tone = invalid
    ? "border-red-400 focus:border-red-500 focus:ring-red-500"
    : "border-neutral-200 focus:border-[#3d6bff] focus:ring-[#3d6bff]";
  return `${inputBase} ${tone} ${extra}`.trim();
}

/* ---------- small building blocks ---------- */

function Card({
  icon,
  title,
  subtitle,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-neutral-100 bg-white p-5 shadow-sm sm:p-6">
      <div className="mb-5">
        <h2 className="flex items-center gap-2.5 text-base font-semibold text-neutral-900">
          <span className="text-[#3d6bff]">{icon}</span>
          {title}
        </h2>
        {subtitle && <p className="mt-1 text-xs text-neutral-400">{subtitle}</p>}
      </div>
      {children}
    </section>
  );
}

function Field({
  label,
  optional,
  error,
  hint,
  className = "",
  children,
}: {
  label: string;
  optional?: boolean;
  error?: string;
  hint?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <label className={`block space-y-1.5 ${className}`}>
      <span className="text-sm font-medium text-neutral-800">
        {label}
        {optional && <span className="ml-1 text-xs font-normal text-neutral-400">(optional)</span>}
      </span>
      {children}
      {error ? (
        <span className="block text-xs text-red-600">{error}</span>
      ) : hint ? (
        <span className="block text-xs text-neutral-400">{hint}</span>
      ) : null}
    </label>
  );
}

/** Input with a text adornment on the left (currency symbol) or right (%, days). */
function AdornedInput({
  prefix,
  suffix,
  invalid,
  ...props
}: { prefix?: string; suffix?: string; invalid?: boolean } & React.InputHTMLAttributes<HTMLInputElement>) {
  // Longer symbols (e.g. "AED") need more room so they don't overlap the number.
  const prefixPadding = prefix ? (prefix.trim().length > 2 ? "pl-12" : "pl-8") : "";
  return (
    <div className="relative">
      {prefix && (
        <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-sm text-neutral-400">
          {prefix}
        </span>
      )}
      <input
        {...props}
        aria-invalid={invalid || undefined}
        className={inputClass(invalid, `${prefixPadding} ${suffix ? "pr-14" : ""}`)}
      />
      {suffix && (
        <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-sm text-neutral-400">
          {suffix}
        </span>
      )}
    </div>
  );
}

function Toggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${
        checked ? "bg-[#3d6bff]" : "bg-neutral-300"
      }`}
    >
      <span
        className={`inline-block h-[18px] w-[18px] transform rounded-full bg-white shadow transition ${
          checked ? "translate-x-[22px]" : "translate-x-[3px]"
        }`}
      />
    </button>
  );
}

function TriSelect({ value, onChange, yes, no }: { value: Tri; onChange: (v: Tri) => void; yes: string; no: string }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value as Tri)} className={inputClass()}>
      <option value="">Not specified</option>
      <option value="yes">{yes}</option>
      <option value="no">{no}</option>
    </select>
  );
}

function VerificationBanner({ status }: { status?: string | null }) {
  if (status === "pending") {
    return (
      <div className="mt-6 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
        <AlertCircle size={16} className="mt-0.5 shrink-0" />
        <p>
          <span className="font-medium">Your account is under review.</span> You can list products now. Buyers
          will see them as unverified until our team approves your account.
        </p>
      </div>
    );
  }
  if (status === "rejected") {
    return (
      <div className="mt-6 flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
        <AlertCircle size={16} className="mt-0.5 shrink-0" />
        <p>
          <span className="font-medium">Your account was not approved.</span> Your products are hidden from buyers
          until this is resolved. Please contact support.
        </p>
      </div>
    );
  }
  return null;
}

/* ---------- the form ---------- */

interface SaveVars {
  payload: CreateOfferInput;
  images: ImageItem[];
  intent: "list" | "another";
}

function ProductForm({
  supplier,
  offer,
  onSavedAnother,
}: {
  supplier: Supplier;
  offer: SupplierOffer | null;
  onSavedAnother: () => void;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const editId = offer?.id ?? null;
  const isEdit = !!editId;
  const extras = supplier as unknown as SupplierExtras;
  const supplierCountry = extras.country ?? "";

  // Product details
  const [item, setItem] = useState(offer?.item ?? "");
  const [description, setDescription] = useState(offer?.description ?? "");
  const [images, setImages] = useState<ImageItem[]>(() => {
    const urls = offer ? (offer.images && offer.images.length > 0 ? offer.images : offer.imageUrl ? [offer.imageUrl] : []) : [];
    return urls.map((url, i) => ({ key: `existing-${i}`, url, preview: resolveImageUrl(url) }));
  });
  const [imageError, setImageError] = useState<string | null>(null);
  const objectUrls = useRef<string[]>([]);
  const uploadedRef = useRef<Map<string, string>>(new Map()); // image key -> stored url, so a retry doesn't upload twice

  // Classification and specs
  const [category, setCategory] = useState(offer?.category ?? "");
  const [subcategory, setSubcategory] = useState(offer?.subcategory ?? "");
  // SKU used to be stored inside specs. Pull it back out into its own field.
  const legacySku = (offer?.specs as Record<string, string> | null | undefined)?.SKU ?? "";
  // Brand, part number and warranty used to be typed into the specs list. Move them to their own fields.
  const legacy: Partial<Record<DedicatedField, string>> = {};
  for (const [k, v] of Object.entries(offer?.specs ?? {})) {
    const f = aliasOf(k);
    if (f && String(v).trim() && !legacy[f]) legacy[f] = String(v).trim();
  }
  const legacyWarrantyMonths = legacy.warranty ? parseWarrantyMonths(legacy.warranty) : null;
  const [specRows, setSpecRows] = useState<SpecRow[]>(() => {
    const raw = Object.entries(offer?.specs ?? {})
      .filter(([k]) => k !== "SKU" && !aliasOf(k))
      .map(([key, value]) => ({ id: nextSpecId(), key, value: String(value), fixed: false }));
    return buildSpecRows(raw, offer?.category ?? "", offer?.subcategory ?? "");
  });

  // Identity
  const [brand, setBrand] = useState(offer?.brand || legacy.brand || "");
  const [mpn, setMpn] = useState(offer?.mpn || legacy.mpn || "");
  const [sku, setSku] = useState(offer?.sku ?? legacySku);
  const [condition, setCondition] = useState(offer?.condition ?? "new");
  const [countryOfOrigin, setCountryOfOrigin] = useState(offer?.countryOfOrigin ?? "");

  // Pricing and tax
  const [currency, setCurrency] = useState(offer?.currency ?? CURRENCY_BY_COUNTRY[supplierCountry] ?? "USD");
  const [unitPrice, setUnitPrice] = useState(offer ? String(offer.unitPrice) : "");
  const [unitOfMeasure, setUnitOfMeasure] = useState(offer?.unitOfMeasure ?? "piece");
  const [packSize, setPackSize] = useState(offer?.packSize != null ? String(offer.packSize) : "");
  const [taxType, setTaxType] = useState(offer?.taxType ?? (!offer && supplierCountry === "India" ? "GST" : "None"));
  const [taxRate, setTaxRate] = useState(
    offer ? String(offer.taxRate ?? "0") : supplierCountry === "India" ? "18" : "0"
  );
  const [taxInclusive, setTaxInclusive] = useState(offer?.taxInclusive ?? false);
  const [tiers, setTiers] = useState<TierRow[]>(() =>
    (offer?.priceTiers ?? []).map((t) => ({ id: ++tierIdCounter, minQty: String(t.minQty), price: String(t.unitPrice) }))
  );

  // Logistics and inventory
  const [shippingCost, setShippingCost] = useState(offer ? String(offer.shippingCost) : "0");
  const [leadTimeDays, setLeadTimeDays] = useState(offer ? String(offer.leadTimeDays) : "");
  const [dispatchStatus, setDispatchStatus] = useState(offer?.dispatchStatus ?? "Dispatch ready");
  const [quantityAvailable, setQuantityAvailable] = useState(offer ? String(offer.quantityAvailable) : "");
  const [moq, setMoq] = useState(String(offer?.moq ?? 1));

  // More details
  const [datasheetUrl, setDatasheetUrl] = useState(offer?.datasheetUrl ?? "");
  const [certifications, setCertifications] = useState<string[]>(offer?.certifications ?? []);
  const [authorized, setAuthorized] = useState<Tri>(triFrom(offer?.authorizedDistributor));
  const [warrantyMonths, setWarrantyMonths] = useState(
    offer?.warrantyMonths != null
      ? String(offer.warrantyMonths)
      : legacyWarrantyMonths != null
        ? String(legacyWarrantyMonths)
        : ""
  );
  const [unitWeightGrams, setUnitWeightGrams] = useState(offer?.unitWeightGrams != null ? String(offer.unitWeightGrams) : "");
  const [shipFromCity, setShipFromCity] = useState(offer?.shipFromCity ?? (offer ? "" : (extras.city ?? "")));
  const [shipFromCountry, setShipFromCountry] = useState(offer?.shipFromCountry ?? (offer ? "" : supplierCountry));
  const [incoterm, setIncoterm] = useState(offer?.incoterm ?? "");
  const [sampleAvailable, setSampleAvailable] = useState<Tri>(triFrom(offer?.sampleAvailable));
  const [priceValidUntil, setPriceValidUntil] = useState(offer?.priceValidUntil ?? "");
  const [hsCode, setHsCode] = useState(offer?.hsCode ?? "");
  const [moreOpen, setMoreOpen] = useState(
    !!offer &&
      !!(
        legacyWarrantyMonths != null ||
        offer.datasheetUrl ||
        (offer.certifications?.length ?? 0) > 0 ||
        offer.authorizedDistributor != null ||
        offer.warrantyMonths != null ||
        offer.unitWeightGrams != null ||
        offer.shipFromCity ||
        offer.shipFromCountry ||
        offer.incoterm ||
        offer.sampleAvailable != null ||
        offer.priceValidUntil ||
        offer.hsCode
      )
  );

  const [status, setStatus] = useState<OfferStatus>(offer?.status ?? "active");
  const [errors, setErrors] = useState<Record<string, string>>({});

  const symbol = CURRENCIES.find((c) => c.code === currency)?.symbol ?? currency;
  const unitLabel = UNITS.find((u) => u.value === unitOfMeasure)?.label.toLowerCase() ?? unitOfMeasure;
  const subOptions = category ? (CATEGORY_TREE[category] ?? []) : [];
  const template = getSpecTemplate(category || null, subcategory || null);
  const requiredSpecKeys = new Set(template.filter((f) => f.required).map((f) => f.key));
  const placeholderFor = (key: string) => template.find((f) => f.key === key)?.placeholder ?? "";

  // Free the preview URLs when the form goes away.
  useEffect(() => {
    const urls = objectUrls.current;
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, []);

  function clearError(key: string) {
    setErrors((e) => {
      if (!e[key]) return e;
      const next = { ...e };
      delete next[key];
      return next;
    });
  }

  /* ----- category / specs ----- */

  function handleCategoryChange(next: string) {
    setCategory(next);
    setSubcategory("");
    setSpecRows((rows) => buildSpecRows(rows, next, ""));
    clearError("category");
    clearError("subcategory");
  }

  function handleSubcategoryChange(next: string) {
    setSubcategory(next);
    setSpecRows((rows) => buildSpecRows(rows, category, next));
    clearError("subcategory");
  }

  function updateSpecRow(id: number, field: "key" | "value", value: string) {
    setSpecRows((rows) => rows.map((r) => (r.id === id ? { ...r, [field]: value } : r)));
    clearError("specs");
  }

  /* ----- images ----- */

  function handleImagesSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = ""; // lets the same file be picked again later
    if (files.length === 0) return;

    const next: ImageItem[] = [];
    let message: string | null = null;
    for (const file of files) {
      if (images.length + next.length >= MAX_IMAGES) {
        message = `You can add up to ${MAX_IMAGES} photos.`;
        break;
      }
      if (!["image/jpeg", "image/png"].includes(file.type)) {
        message = "Please choose JPG or PNG images.";
        continue;
      }
      if (file.size > MAX_IMAGE_BYTES) {
        message = "Each image must be 5MB or smaller.";
        continue;
      }
      const preview = URL.createObjectURL(file);
      objectUrls.current.push(preview);
      next.push({ key: `new-${Date.now()}-${Math.random().toString(36).slice(2)}`, file, preview });
    }
    setImageError(message);
    if (next.length > 0) {
      setImages((prev) => [...prev, ...next]);
      clearError("images");
    }
  }

  function removeImage(key: string) {
    setImages((prev) => {
      const target = prev.find((i) => i.key === key);
      if (target?.file) URL.revokeObjectURL(target.preview);
      return prev.filter((i) => i.key !== key);
    });
    setImageError(null);
  }

  function makeCover(key: string) {
    setImages((prev) => {
      const target = prev.find((i) => i.key === key);
      return target ? [target, ...prev.filter((i) => i.key !== key)] : prev;
    });
  }

  /* ----- price tiers ----- */

  function updateTier(id: number, field: "minQty" | "price", value: string) {
    setTiers((rows) => rows.map((r) => (r.id === id ? { ...r, [field]: value } : r)));
    clearError("tiers");
  }

  /* ----- save ----- */

  const save = useMutation({
    mutationFn: async ({ payload, images: imgs }: SaveVars) => {
      // Upload newly picked photos, remembering each result so a retry doesn't upload them again.
      const urls: string[] = [];
      for (const img of imgs) {
        if (img.url) {
          urls.push(img.url);
        } else if (img.file) {
          let stored = uploadedRef.current.get(img.key);
          if (!stored) {
            stored = await uploadProductImage(img.file);
            uploadedRef.current.set(img.key, stored);
          }
          urls.push(stored);
        }
      }
      const body: CreateOfferInput = { ...payload, imageUrls: urls };
      return editId ? updateSupplyChainOffer(editId, body) : createSupplyChainOffer(body);
    },
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: ["supply-chain"] });
      if (editId) queryClient.invalidateQueries({ queryKey: ["my-offer", editId] });
      if (vars.intent === "another" && !isEdit) onSavedAnother();
      else router.push("/supply-chain");
    },
  });

  function validate(): Record<string, string> {
    const e: Record<string, string> = {};

    if (!item.trim()) e.item = "Enter the product name.";
    if (!category) e.category = "Select a category.";
    if (category && subOptions.length > 0 && !subcategory) e.subcategory = "Select a subcategory.";
    if (description.trim().length < MIN_DESCRIPTION) {
      e.description = `Add a short description (at least ${MIN_DESCRIPTION} characters).`;
    }
    if (images.length === 0) e.images = "Add at least one product photo.";

    // Specs
    const seen = new Set<string>();
    for (const r of specRows) {
      const k = r.key.trim().toLowerCase();
      if (!k) continue;
      if (seen.has(k)) e.specs = "Each specification name can only be used once.";
      seen.add(k);
    }
    for (const r of specRows) {
      if (r.fixed && requiredSpecKeys.has(r.key) && !r.value.trim()) {
        e[`spec:${r.key}`] = "Required";
        e.specs = e.specs ?? "Fill in the required specifications (marked *).";
      }
    }

    // Pricing
    const price = toNum(unitPrice);
    if (!(price > 0) || !has2dp(price)) e.unitPrice = "Enter a price above 0 with up to 2 decimals.";
    const ship = toNum(shippingCost);
    if (!(ship >= 0) || !has2dp(ship)) e.shippingCost = "Enter 0 or more, up to 2 decimals.";
    if (taxType !== "None") {
      const r = toNum(taxRate);
      if (!(r >= 0 && r <= 100)) e.taxRate = "Enter a rate between 0 and 100.";
    }
    const packN = toNum(packSize);
    if (packSize.trim() && !(isInt(packN) && packN >= 1)) e.packSize = "Enter a whole number, 1 or more.";

    // Stock and lead time
    const lead = toNum(leadTimeDays);
    if (!(isInt(lead) && lead >= 0)) e.leadTimeDays = "Enter a whole number of days.";
    const qty = toNum(quantityAvailable);
    if (!(isInt(qty) && qty >= 0)) e.quantityAvailable = "Enter a whole number (0 or more).";
    const moqN = toNum(moq);
    if (!(isInt(moqN) && moqN >= 1)) e.moq = "Enter a whole number, 1 or more.";
    else if (isInt(qty) && qty > 0 && moqN > qty) e.moq = "MOQ can't be larger than the quantity available.";

    // Price tiers (same rules the API applies)
    let prevQty = moqN;
    let prevPrice = price;
    for (let i = 0; i < tiers.length; i++) {
      const q = toNum(tiers[i].minQty);
      const p = toNum(tiers[i].price);
      const n = i + 1;
      if (!(isInt(q) && q >= 1) || !(p > 0) || !has2dp(p)) {
        e.tiers = `Price break ${n}: enter a whole quantity and a price above 0 (up to 2 decimals).`;
        break;
      }
      if (!(q > prevQty)) {
        e.tiers =
          i === 0
            ? `Price break 1: quantity must be above your MOQ (${moqN}).`
            : `Price break ${n}: quantity must be higher than the previous break.`;
        break;
      }
      if (!(p < prevPrice)) {
        e.tiers =
          i === 0
            ? "Price break 1: price must be lower than the unit price."
            : `Price break ${n}: price must be lower than the previous break.`;
        break;
      }
      prevQty = q;
      prevPrice = p;
    }

    // More details
    if (hsCode.trim() && !/^\d{4,10}$/.test(hsCode.replace(/[\s.]/g, ""))) {
      e.hsCode = "Enter 4 to 10 digits (HS / HSN code).";
    }
    if (datasheetUrl.trim()) {
      let ok = false;
      try {
        const p = new URL(datasheetUrl.trim()).protocol;
        ok = p === "http:" || p === "https:";
      } catch {
        ok = false;
      }
      if (!ok) e.datasheetUrl = "Enter a web link starting with http:// or https://";
    }
    if (unitWeightGrams.trim()) {
      const w = toNum(unitWeightGrams);
      if (!(w > 0) || Math.abs(Math.round(w * 1000) - w * 1000) > 1e-6) {
        e.unitWeightGrams = "Enter a weight above 0 (up to 3 decimals).";
      }
    }
    if (warrantyMonths.trim()) {
      const w = toNum(warrantyMonths);
      if (!(isInt(w) && w >= 0 && w <= 240)) e.warrantyMonths = "Enter 0 to 240 months.";
    }
    if (priceValidUntil && priceValidUntil < todayStr() && priceValidUntil !== offer?.priceValidUntil) {
      e.priceValidUntil = "Choose today or a later date.";
    }

    return e;
  }

  function submit(intent: SaveVars["intent"]) {
    const found = validate();
    setErrors(found);
    if (Object.keys(found).length > 0) {
      if (MORE_KEYS.some((k) => found[k])) setMoreOpen(true);
      setTimeout(() => {
        const el =
          document.querySelector<HTMLElement>('[aria-invalid="true"]') ??
          document.querySelector<HTMLElement>("[data-error-anchor]");
        el?.scrollIntoView({ behavior: "smooth", block: "center" });
        el?.focus();
      }, 50);
      return;
    }

    const specs: Record<string, string> = {};
    let brandV = brand;
    let mpnV = mpn;
    let warrantyV = warrantyMonths;
    for (const r of specRows) {
      const k = r.key.trim();
      const v = r.value.trim();
      if (!k || !v) continue;
      const dup = aliasOf(k);
      if (!dup) {
        specs[k] = v;
      } else if (dup === "brand") {
        if (!brandV.trim()) brandV = v; // the dedicated field wins if it is filled
      } else if (dup === "mpn") {
        if (!mpnV.trim()) mpnV = v;
      } else if (!warrantyV.trim()) {
        const months = parseWarrantyMonths(v);
        if (months != null) warrantyV = String(months);
        else specs[k] = v; // e.g. "Lifetime": keep it rather than lose it
      }
    }
    const hs = hsCode.replace(/[\s.]/g, "");

    const payload: CreateOfferInput = {
      item: item.trim(),
      description: description.trim(),
      category,
      subcategory: subcategory || null,
      supplierName: supplier.businessName, // the server takes the real value from the login
      unitPrice: Number(unitPrice),
      unitOfMeasure,
      leadTimeDays: Number(leadTimeDays),
      dispatchStatus,
      shippingCost: Number(shippingCost),
      moq: Number(moq),
      quantityAvailable: Number(quantityAvailable),
      // An empty object lets the supplier remove all specs when editing.
      specs: Object.keys(specs).length > 0 ? specs : isEdit ? {} : undefined,
      taxType,
      taxRate: taxType === "None" ? 0 : Number(taxRate),
      taxInclusive,
      currency,
      sku: textOrNull(sku),
      mpn: textOrNull(mpnV),
      brand: textOrNull(brandV),
      condition: condition || null,
      countryOfOrigin: textOrNull(countryOfOrigin),
      hsCode: hs || null,
      datasheetUrl: textOrNull(datasheetUrl),
      certifications: certifications.length > 0 ? certifications : null,
      authorizedDistributor: triTo(authorized),
      priceTiers:
        tiers.length > 0
          ? tiers.map<PriceTier>((t) => ({ minQty: Number(t.minQty), unitPrice: Number(t.price) }))
          : null,
      packSize: numOrNull(packSize),
      warrantyMonths: numOrNull(warrantyV),
      priceValidUntil: priceValidUntil || null,
      sampleAvailable: triTo(sampleAvailable),
      incoterm: incoterm || null,
      unitWeightGrams: numOrNull(unitWeightGrams),
      shipFromCity: textOrNull(shipFromCity),
      shipFromCountry: textOrNull(shipFromCountry),
      status,
    };

    save.mutate({ payload, images, intent });
  }

  // Keep a saved legacy value selectable even if it is not in the current lists.
  const categoryOptions = category && !CATEGORIES.includes(category) ? [category, ...CATEGORIES] : CATEGORIES;
  const certOptions = [...COMMON_CERTIFICATIONS, ...certifications.filter((c) => !(COMMON_CERTIFICATIONS as readonly string[]).includes(c))];
  const countryList = (value: string) =>
    value && !(COUNTRIES as readonly string[]).includes(value) ? [value, ...COUNTRIES] : COUNTRIES;
  const gstRates = GST_RATES.includes(taxRate) ? GST_RATES : [taxRate, ...GST_RATES];
  const serverError = save.isError ? (save.error as Error).message : null;

  return (
    <form
      noValidate
      onSubmit={(ev) => {
        ev.preventDefault();
        submit("list");
      }}
      className="mt-8 space-y-6"
    >
      {/* ---------- Product details ---------- */}
      <Card icon={<Package size={18} />} title="Product details">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
          <div className="space-y-5 lg:col-span-2">
            <Field label="Product name" error={errors.item}>
              <input
                value={item}
                onChange={(e) => {
                  setItem(e.target.value);
                  clearError("item");
                }}
                placeholder="e.g. 5043 3-blade propeller, carbon-reinforced nylon"
                aria-invalid={!!errors.item}
                className={inputClass(!!errors.item)}
              />
            </Field>

            <Field
              label="Description"
              error={errors.description}
              hint="What it is, key features, and what it is used for. Buyers search on this."
            >
              <textarea
                rows={4}
                value={description}
                onChange={(e) => {
                  setDescription(e.target.value);
                  clearError("description");
                }}
                placeholder="Short summary buyers will see in the catalog"
                aria-invalid={!!errors.description}
                className={inputClass(!!errors.description, "resize-none")}
              />
            </Field>
          </div>

          {/* Photos */}
          <div className="space-y-2" data-error-anchor={errors.images ? "" : undefined}>
            <span className="text-sm font-medium text-neutral-800">
              Product photos <span className="text-xs font-normal text-neutral-400">(up to {MAX_IMAGES})</span>
            </span>

            {images.length > 0 && (
              <div className="grid grid-cols-2 gap-2">
                {images.map((img, i) => (
                  <div key={img.key} className="group relative overflow-hidden rounded-xl border border-neutral-200">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={img.preview} alt={`Product photo ${i + 1}`} className="aspect-square w-full object-cover" />
                    {i === 0 && (
                      <span className="absolute left-1.5 top-1.5 rounded-md bg-[#3d6bff] px-1.5 py-0.5 text-[10px] font-medium text-white">
                        Cover
                      </span>
                    )}
                    <div className="absolute inset-x-0 bottom-0 flex justify-end gap-1 bg-gradient-to-t from-black/50 to-transparent p-1.5">
                      {i !== 0 && (
                        <button
                          type="button"
                          onClick={() => makeCover(img.key)}
                          aria-label="Make cover photo"
                          className="rounded-md bg-white/90 p-1 text-neutral-700 hover:bg-white"
                        >
                          <Star size={13} />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => removeImage(img.key)}
                        aria-label="Remove photo"
                        className="rounded-md bg-white/90 p-1 text-red-600 hover:bg-white"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {images.length < MAX_IMAGES && (
              <label
                className={`flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed p-5 text-center transition focus-within:ring-2 focus-within:ring-[#3d6bff]/40 hover:border-[#3d6bff]/50 ${
                  errors.images ? "border-red-300" : "border-neutral-200"
                }`}
              >
                <UploadCloud size={20} className="text-neutral-400" />
                <span className="text-xs text-neutral-500">
                  {images.length === 0 ? "Click to upload" : "Add more photos"} · JPG/PNG up to 5MB
                </span>
                <input
                  type="file"
                  accept="image/png,image/jpeg"
                  multiple
                  onChange={handleImagesSelected}
                  className="sr-only"
                />
              </label>
            )}
            {(errors.images || imageError) && <p className="text-xs text-red-600">{errors.images ?? imageError}</p>}
            {images.length > 1 && <p className="text-xs text-neutral-400">The cover photo is shown first in the catalog.</p>}
          </div>
        </div>
      </Card>

      {/* ---------- Classification and specs ---------- */}
      <Card
        icon={<Tag size={18} />}
        title="Classification & specifications"
        subtitle="Pick the closest category. We suggest the specifications buyers compare for it."
      >
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <Field label="Category" error={errors.category}>
            <select
              value={category}
              onChange={(e) => handleCategoryChange(e.target.value)}
              aria-invalid={!!errors.category}
              className={inputClass(!!errors.category, category ? "" : "text-neutral-400")}
            >
              <option value="">Select category</option>
              {categoryOptions.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </Field>
          {subOptions.length > 0 && (
            <Field label="Subcategory" error={errors.subcategory}>
              <select
                value={subcategory}
                onChange={(e) => handleSubcategoryChange(e.target.value)}
                aria-invalid={!!errors.subcategory}
                className={inputClass(!!errors.subcategory, subcategory ? "" : "text-neutral-400")}
              >
                <option value="">Select subcategory</option>
                {subOptions.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </Field>
          )}
        </div>

        <div className="mt-6">
          <h3 className="text-sm font-semibold text-neutral-900">Product identification</h3>
          <p className="mt-0.5 text-xs text-neutral-400">
            Buyers see these first and use them to confirm the exact part.
          </p>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Brand / manufacturer" optional hint="Shown to buyers next to the part number.">
            <input value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="e.g. Gemfan" className={inputClass()} />
          </Field>
          <Field label="Manufacturer part number (MPN)" optional hint="Shown to buyers as “Part no.” and used when they search for exact parts.">
            <input value={mpn} onChange={(e) => setMpn(e.target.value)} placeholder="e.g. ICM-42688-P" className={inputClass()} />
          </Field>
          <Field label="Your SKU" optional error={errors.sku}>
            <input value={sku} onChange={(e) => setSku(e.target.value)} placeholder="e.g. PROP-5043-3B" className={inputClass()} />
          </Field>
          <Field label="Condition">
            <select value={condition} onChange={(e) => setCondition(e.target.value)} className={inputClass()}>
              {CONDITIONS.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Country of origin" optional>
            <select
              value={countryOfOrigin}
              onChange={(e) => setCountryOfOrigin(e.target.value)}
              className={inputClass(false, countryOfOrigin ? "" : "text-neutral-400")}
            >
              <option value="">Select country</option>
              {countryList(countryOfOrigin).map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <div className="mt-6 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <span className="text-sm font-medium text-neutral-800">Specifications</span>
              <p className="text-xs text-neutral-400">
                Technical details only. Brand, part number and warranty have their own fields.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSpecRows((r) => [...r, { id: nextSpecId(), key: "", value: "", fixed: false }])}
              className="flex items-center gap-1 text-xs font-medium text-[#3d6bff] hover:underline"
            >
              <Plus size={13} />
              Add field
            </button>
          </div>
          {specRows.map((row) => {
            const required = row.fixed && requiredSpecKeys.has(row.key);
            const rowError = errors[`spec:${row.key}`];
            return (
              <div key={row.id} className="flex items-center gap-2">
                {row.fixed ? (
                  <span className="w-2/5 shrink-0 text-sm text-neutral-700 sm:w-1/3">
                    {row.key}
                    {required && <span className="ml-0.5 text-red-500">*</span>}
                  </span>
                ) : (
                  <input
                    value={row.key}
                    onChange={(e) => updateSpecRow(row.id, "key", e.target.value)}
                    placeholder="e.g. Weight"
                    className={`${inputClass()} w-2/5 shrink-0 sm:w-1/3`}
                  />
                )}
                <span className="text-neutral-300">:</span>
                <input
                  value={row.value}
                  onChange={(e) => {
                    updateSpecRow(row.id, "value", e.target.value);
                    clearError(`spec:${row.key}`);
                  }}
                  placeholder={row.fixed ? placeholderFor(row.key) : "e.g. 32 g"}
                  aria-invalid={!!rowError}
                  className={inputClass(!!rowError)}
                />
                {!row.fixed ? (
                  <button
                    type="button"
                    onClick={() => setSpecRows((r) => r.filter((x) => x.id !== row.id))}
                    className="shrink-0 p-1 text-neutral-300 transition hover:text-red-500"
                    aria-label="Remove specification"
                  >
                    <Trash2 size={15} />
                  </button>
                ) : (
                  <span className="w-[23px] shrink-0" />
                )}
              </div>
            );
          })}
          {errors.specs && <p className="text-xs text-red-600">{errors.specs}</p>}
        </div>
      </Card>

      {/* ---------- Pricing and tax ---------- */}
      <Card icon={<DollarSign size={18} />} title="Pricing & tax">
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Currency">
            <select value={currency} onChange={(e) => setCurrency(e.target.value)} className={inputClass()}>
              {CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Unit price" error={errors.unitPrice} hint={`Price per ${unitLabel}`}>
            <AdornedInput
              type="number"
              min="0.01"
              step="0.01"
              prefix={symbol}
              value={unitPrice}
              onChange={(e) => {
                setUnitPrice(e.target.value);
                clearError("unitPrice");
              }}
              placeholder="0.00"
              invalid={!!errors.unitPrice}
            />
          </Field>
          <Field label="Sold as">
            <select value={unitOfMeasure} onChange={(e) => setUnitOfMeasure(e.target.value)} className={inputClass()}>
              {UNITS.map((u) => (
                <option key={u.value} value={u.value}>
                  {u.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Units per pack" optional error={errors.packSize} hint="For reels, trays, packs and sets">
            <input
              type="number"
              min="1"
              step="1"
              value={packSize}
              onChange={(e) => {
                setPackSize(e.target.value);
                clearError("packSize");
              }}
              aria-invalid={!!errors.packSize}
              className={inputClass(!!errors.packSize)}
            />
          </Field>
        </div>

        {/* Volume pricing */}
        <div className="mt-6 space-y-3" data-error-anchor={errors.tiers ? "" : undefined}>
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-neutral-800">
              Volume pricing <span className="text-xs font-normal text-neutral-400">(optional)</span>
            </span>
            {tiers.length < MAX_TIERS && (
              <button
                type="button"
                onClick={() => setTiers((r) => [...r, { id: ++tierIdCounter, minQty: "", price: "" }])}
                className="flex items-center gap-1 text-xs font-medium text-[#3d6bff] hover:underline"
              >
                <Plus size={13} />
                Add price break
              </button>
            )}
          </div>
          {tiers.length === 0 ? (
            <p className="text-xs text-neutral-400">
              Offer a lower price for larger orders. The unit price above applies from your MOQ.
            </p>
          ) : (
            tiers.map((t) => (
              <div key={t.id} className="flex items-center gap-2">
                <div className="w-1/2">
                  <AdornedInput
                    type="number"
                    min="1"
                    step="1"
                    suffix="or more"
                    value={t.minQty}
                    onChange={(e) => updateTier(t.id, "minQty", e.target.value)}
                    placeholder="Quantity"
                    aria-label="Quantity for this price break"
                    invalid={!!errors.tiers}
                  />
                </div>
                <span className="text-neutral-300">→</span>
                <div className="w-1/2">
                  <AdornedInput
                    type="number"
                    min="0.01"
                    step="0.01"
                    prefix={symbol}
                    value={t.price}
                    onChange={(e) => updateTier(t.id, "price", e.target.value)}
                    placeholder="Price each"
                    aria-label="Price each at this quantity"
                    invalid={!!errors.tiers}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setTiers((r) => r.filter((x) => x.id !== t.id));
                    clearError("tiers");
                  }}
                  className="shrink-0 p-1 text-neutral-300 transition hover:text-red-500"
                  aria-label="Remove price break"
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))
          )}
          {errors.tiers && <p className="text-xs text-red-600">{errors.tiers}</p>}
        </div>

        {/* Tax */}
        <div className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Tax type">
            <select
              value={taxType}
              onChange={(e) => {
                setTaxType(e.target.value);
                clearError("taxRate");
              }}
              className={inputClass()}
            >
              {TAX_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
              {taxType && !(TAX_TYPES as readonly string[]).includes(taxType) && <option value={taxType}>{taxType}</option>}
            </select>
          </Field>
          {taxType === "GST" ? (
            <Field label="GST rate" hint="Check the rate that applies to your product.">
              <select value={taxRate} onChange={(e) => setTaxRate(e.target.value)} className={inputClass()}>
                {gstRates.map((r) => (
                  <option key={r} value={r}>
                    {r}%
                  </option>
                ))}
              </select>
            </Field>
          ) : taxType !== "None" ? (
            <Field label="Tax rate" error={errors.taxRate}>
              <AdornedInput
                type="number"
                min="0"
                max="100"
                step="0.01"
                suffix="%"
                value={taxRate}
                onChange={(e) => {
                  setTaxRate(e.target.value);
                  clearError("taxRate");
                }}
                invalid={!!errors.taxRate}
              />
            </Field>
          ) : null}
          {taxType !== "None" && (
            <div className="flex items-center justify-between gap-3 self-end rounded-xl bg-neutral-50 px-4 py-3 sm:col-span-2">
              <span className="text-sm text-neutral-700">Price includes tax</span>
              <Toggle checked={taxInclusive} onChange={setTaxInclusive} />
            </div>
          )}
        </div>
      </Card>

      {/* ---------- Logistics and inventory ---------- */}
      <Card icon={<Truck size={18} />} title="Logistics & inventory">
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Quantity available" error={errors.quantityAvailable}>
            <input
              type="number"
              min="0"
              step="1"
              value={quantityAvailable}
              onChange={(e) => {
                setQuantityAvailable(e.target.value);
                clearError("quantityAvailable");
                clearError("moq");
              }}
              aria-invalid={!!errors.quantityAvailable}
              className={inputClass(!!errors.quantityAvailable)}
            />
          </Field>
          <Field label="Minimum order quantity (MOQ)" error={errors.moq}>
            <input
              type="number"
              min="1"
              step="1"
              value={moq}
              onChange={(e) => {
                setMoq(e.target.value);
                clearError("moq");
                clearError("tiers");
              }}
              aria-invalid={!!errors.moq}
              className={inputClass(!!errors.moq)}
            />
          </Field>
          <Field label="Dispatch status">
            <select value={dispatchStatus} onChange={(e) => setDispatchStatus(e.target.value)} className={inputClass()}>
              {DISPATCH_STATUSES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </Field>
          <Field
            label="Lead time"
            error={errors.leadTimeDays}
            hint={dispatchStatus === "Dispatch ready" ? "Days until it ships (0 if same day)" : "Days until it ships"}
          >
            <AdornedInput
              type="number"
              min="0"
              step="1"
              suffix="days"
              value={leadTimeDays}
              onChange={(e) => {
                setLeadTimeDays(e.target.value);
                clearError("leadTimeDays");
              }}
              invalid={!!errors.leadTimeDays}
            />
          </Field>
          <Field label="Shipping cost" error={errors.shippingCost} hint="Use 0 if shipping is free or quoted separately">
            <AdornedInput
              type="number"
              min="0"
              step="0.01"
              prefix={symbol}
              value={shippingCost}
              onChange={(e) => {
                setShippingCost(e.target.value);
                clearError("shippingCost");
              }}
              invalid={!!errors.shippingCost}
            />
          </Field>
        </div>
      </Card>

      {/* ---------- More details ---------- */}
      <section className="rounded-2xl border border-neutral-100 bg-white shadow-sm">
        <button
          type="button"
          onClick={() => setMoreOpen((o) => !o)}
          aria-expanded={moreOpen}
          className="flex w-full items-center justify-between gap-3 p-5 text-left sm:p-6"
        >
          <span>
            <span className="flex items-center gap-2.5 text-base font-semibold text-neutral-900">
              <span className="text-[#3d6bff]">
                <ShieldCheck size={18} />
              </span>
              More details
              <span className="text-xs font-normal text-neutral-400">(optional)</span>
            </span>
            <span className="mt-1 block text-xs text-neutral-400">
              Datasheet, certifications, warranty and shipping details. Complete listings rank higher with buyers.
            </span>
          </span>
          <ChevronDown size={18} className={`shrink-0 text-neutral-400 transition ${moreOpen ? "rotate-180" : ""}`} />
        </button>

        {moreOpen && (
          <div className="space-y-6 border-t border-neutral-100 p-5 sm:p-6">
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <Field
                label="Datasheet link"
                optional
                error={errors.datasheetUrl}
                hint="Link to the datasheet or spec sheet (PDF or web page)"
                className="sm:col-span-2"
              >
                <input
                  value={datasheetUrl}
                  onChange={(e) => {
                    setDatasheetUrl(e.target.value);
                    clearError("datasheetUrl");
                  }}
                  placeholder="https://"
                  aria-invalid={!!errors.datasheetUrl}
                  className={inputClass(!!errors.datasheetUrl)}
                />
              </Field>
              <Field label="Authorized distributor / direct from manufacturer?" optional hint="Important for chips and dev boards">
                <TriSelect value={authorized} onChange={setAuthorized} yes="Yes" no="No" />
              </Field>
              <Field label="Warranty" optional error={errors.warrantyMonths}>
                <AdornedInput
                  type="number"
                  min="0"
                  max="240"
                  step="1"
                  suffix="months"
                  value={warrantyMonths}
                  onChange={(e) => {
                    setWarrantyMonths(e.target.value);
                    clearError("warrantyMonths");
                  }}
                  invalid={!!errors.warrantyMonths}
                />
              </Field>
            </div>

            <div className="space-y-2">
              <span className="text-sm font-medium text-neutral-800">
                Certifications <span className="text-xs font-normal text-neutral-400">(optional)</span>
              </span>
              <div className="flex flex-wrap gap-2">
                {certOptions.map((c) => {
                  const on = certifications.includes(c);
                  return (
                    <button
                      key={c}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setCertifications((prev) => (on ? prev.filter((x) => x !== c) : [...prev, c]))}
                      className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-medium transition ${
                        on
                          ? "border-[#3d6bff] bg-[#3d6bff]/10 text-[#3d6bff]"
                          : "border-neutral-200 text-neutral-600 hover:border-neutral-300"
                      }`}
                    >
                      {on && <CheckCircle2 size={12} />}
                      {c}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Unit weight" optional error={errors.unitWeightGrams}>
                <AdornedInput
                  type="number"
                  min="0"
                  step="0.001"
                  suffix="g"
                  value={unitWeightGrams}
                  onChange={(e) => {
                    setUnitWeightGrams(e.target.value);
                    clearError("unitWeightGrams");
                  }}
                  invalid={!!errors.unitWeightGrams}
                />
              </Field>
              <Field label="Ships from (city)" optional>
                <input value={shipFromCity} onChange={(e) => setShipFromCity(e.target.value)} className={inputClass()} />
              </Field>
              <Field label="Ships from (country)" optional>
                <select
                  value={shipFromCountry}
                  onChange={(e) => setShipFromCountry(e.target.value)}
                  className={inputClass(false, shipFromCountry ? "" : "text-neutral-400")}
                >
                  <option value="">Select country</option>
                  {countryList(shipFromCountry).map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Incoterm" optional hint="For international shipments">
                <select
                  value={incoterm}
                  onChange={(e) => setIncoterm(e.target.value)}
                  className={inputClass(false, incoterm ? "" : "text-neutral-400")}
                >
                  <option value="">Not specified</option>
                  {INCOTERMS.map((i) => (
                    <option key={i.value} value={i.value}>
                      {i.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Samples available?" optional>
                <TriSelect value={sampleAvailable} onChange={setSampleAvailable} yes="Yes" no="No" />
              </Field>
              <Field label="Price valid until" optional error={errors.priceValidUntil}>
                <input
                  type="date"
                  min={todayStr()}
                  value={priceValidUntil}
                  onChange={(e) => {
                    setPriceValidUntil(e.target.value);
                    clearError("priceValidUntil");
                  }}
                  aria-invalid={!!errors.priceValidUntil}
                  className={inputClass(!!errors.priceValidUntil)}
                />
              </Field>
              <Field
                label="HS / HSN code"
                optional
                error={errors.hsCode}
                hint="Only needed if you ship internationally or print it on invoices"
              >
                <input
                  value={hsCode}
                  onChange={(e) => {
                    setHsCode(e.target.value);
                    clearError("hsCode");
                  }}
                  placeholder="e.g. 8504.40"
                  aria-invalid={!!errors.hsCode}
                  className={inputClass(!!errors.hsCode)}
                />
              </Field>
            </div>
          </div>
        )}
      </section>

      {/* ---------- Listing status ---------- */}
      <Card icon={<CheckCircle2 size={18} />} title="Listing status">
        <div className="max-w-sm">
          <Field label="Status">
            <select value={status} onChange={(e) => setStatus(e.target.value as OfferStatus)} className={inputClass()}>
              {STATUS_OPTIONS.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </Field>
        </div>
      </Card>

      {serverError && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-700">
          <AlertCircle size={16} className="mt-0.5 shrink-0" />
          <span>{serverError}</span>
        </div>
      )}
      {Object.keys(errors).length > 0 && !serverError && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-700">
          <AlertCircle size={16} className="mt-0.5 shrink-0" />
          <span>Please fix the highlighted fields.</span>
        </div>
      )}

      {/* ---------- Actions ---------- */}
      <div className="flex flex-wrap items-center justify-end gap-4 pt-2 sm:gap-6">
        <Link href="/supply-chain" className="text-sm font-medium text-neutral-600 hover:text-neutral-900">
          Cancel
        </Link>
        {!isEdit && (
          <button
            type="button"
            disabled={save.isPending}
            onClick={() => submit("another")}
            className="rounded-xl border border-neutral-200 px-5 py-3 text-sm font-semibold text-neutral-700 transition hover:bg-neutral-50 disabled:opacity-50"
          >
            Save and add another
          </button>
        )}
        <button
          type="submit"
          disabled={save.isPending}
          className="rounded-xl bg-[#3d6bff] px-7 py-3 text-sm font-semibold text-white shadow-lg shadow-[#3d6bff]/25 transition hover:bg-[#3d6bff]/90 disabled:opacity-50"
        >
          {save.isPending ? (isEdit ? "Saving…" : "Adding…") : isEdit ? "Save changes" : "Add product"}
        </button>
      </div>
    </form>
  );
}

/* ---------- page (add + edit) ---------- */

export default function AddProductPage() {
  const router = useRouter();

  const [supplier, setSupplier] = useState<Supplier | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  // undefined = not read yet, null = add mode, string = editing that offer id
  const [editId, setEditId] = useState<string | null | undefined>(undefined);
  const [formKey, setFormKey] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setEditId(new URLSearchParams(window.location.search).get("edit"));
  }, []);

  useEffect(() => {
    fetchCurrentSupplier()
      .then((s) => {
        if (s) setSupplier(s);
        else router.replace("/suppliers/login");
      })
      .catch(() => router.replace("/suppliers/login"))
      .finally(() => setAuthChecked(true));
  }, [router]);

  // Edit mode: load just this product. The API returns it only if it belongs to this supplier.
  const {
    data: offer,
    isError: offerFailed,
  } = useQuery({
    queryKey: ["my-offer", editId],
    queryFn: () => fetchMyOffer(editId as string),
    enabled: !!editId && authChecked && !!supplier,
    retry: false,
  });

  if (editId === undefined || !authChecked || !supplier || (!!editId && !offer && !offerFailed)) {
    return <main className="mx-auto max-w-5xl px-6 py-12 text-sm text-neutral-500">Loading…</main>;
  }

  if (editId && (offerFailed || !offer)) {
    return (
      <main className="mx-auto max-w-5xl px-6 py-12">
        <p className="text-sm text-neutral-600">
          Product not found, or it isn&apos;t yours to edit.{" "}
          <Link href="/supply-chain" className="font-medium text-[#3d6bff] hover:underline">
            Back to catalog
          </Link>
        </p>
      </main>
    );
  }

  const isEdit = !!editId;
  const extras = supplier as unknown as SupplierExtras;

  return (
    <main className="mx-auto max-w-5xl px-6 py-12">
      {/* Breadcrumb + heading */}
      <nav className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-neutral-400">
        <Link href="/supply-chain" className="hover:text-neutral-700">
          Catalog
        </Link>
        <ChevronRight size={12} />
        <span className="normal-case tracking-normal">{isEdit ? "Edit product" : "Add product"}</span>
      </nav>
      <h1 className="mt-1 text-3xl font-bold text-neutral-900">{isEdit ? "Edit Product" : "Add Product"}</h1>
      <p className="mt-1 text-sm text-neutral-400">
        {isEdit ? "Editing as" : "Listing as"}{" "}
        <span className="font-medium text-neutral-600">{supplier.businessName}</span>
      </p>

      <VerificationBanner status={extras.verificationStatus} />

      {notice && (
        <div role="status" className="mt-6 flex items-start gap-2 rounded-xl border border-green-200 bg-green-50 p-3.5 text-sm text-green-800">
          <CheckCircle2 size={16} className="mt-0.5 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      <ProductForm
        key={`${editId ?? "new"}-${formKey}`}
        supplier={supplier}
        offer={offer ?? null}
        onSavedAnother={() => {
          setNotice("Product added. You can add another one below.");
          setFormKey((k) => k + 1);
          window.scrollTo({ top: 0, behavior: "smooth" });
        }}
      />
    </main>
  );
}