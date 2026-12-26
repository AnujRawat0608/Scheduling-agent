"use client";

import { useState, useRef, useEffect, Suspense } from "react";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import Link from "next/link";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { formatMoney } from "../../../lib/format";
import { useFxRates, useDisplayCurrency, convertAmount, DISPLAY_CURRENCIES } from "../../../lib/fxApi";
import {
  hasProcurerToken,
  fetchCurrentProcurer,
  updateProcurerCountry,
  updateProcurerLocation,
} from "../../../lib/procurerAuthApi";
import { parseBomFile, bomToPromptText } from "../../../lib/bomParser";
import { RiskAssessmentBadge } from "../../../components/RiskAssessmentBadge";
import { SupplierBadge } from "../../../components/SupplierBadge";
import { ProximityBadge } from "../../../components/ProximityBadge";
import { ExternalLink, ChevronDown, AlertTriangle } from "lucide-react";
import { AgentActivity } from "../../../components/AgentActivity";
import { RfqQuoteStatus } from "../../../components/RfqQuoteStatus";
import { RiskNewsFeed } from "../../../components/RiskNews";
import { SupplierTrustCell } from "../../../components/SupplierTrustCell";
import { RequestComposer } from "../../../components/RequestComposer";
import { RfqFormModal } from "./_components/RfqFormModal";
import { SupplierAnalysis } from "../../../components/SupplierAnalysis";
import { ProductSpecsCell } from "../../../components/ProductSpecsCell";
import { ChatWithSupplierButton } from "../../../components/ChatWithSupplierButton";



import {
  createProcurementTask,
  fetchProcurementTask,
  requestQuoteFromSupplier,
  uploadRfqFiles,
  type QuoteScore,
  type FulfillmentPlan,
  type FulfillmentLeg,
  type RiskAssessment,
  type RfqResult,
  type RfqStage,
  type RfqRequestInput,
  type WebReply,
  type NearbyScope,
} from "../../../lib/procurementApi";
import { PriceFreshness } from "../../../components/PriceFreshness";

// NOTE: QuoteScore needs `moq` and `quantityAvailable` (numbers), and RfqResult needs
// `orderType?: "catalog" | "quote"`, in lib/procurementApi.ts.
// For the Nearby filter, lib/procurementApi.ts also needs:
//   - export type NearbyScope = "anywhere" | "state" | "city";
//   - export type Proximity = "same_city" | "same_state" | "same_country" | "international";
//   - `proximity?: Proximity | null` on QuoteScore
//   - `nearby?: NearbyScope` on the createProcurementTask input
// and lib/procurerAuthApi.ts needs updateProcurerLocation, with city, state and pincode on the procurer.

type Priority = "balanced" | "cheapest" | "fastest";
// Which suppliers to search. Sent to the backend as `sourceMode`.
type SearchScope = "registered" | "both" | "web";

/** What the buyer submitted, kept so it can be shown above the results. */
type SubmittedRequest = {
  text: string;
  priority: Priority;
  scope: SearchScope;
  useRisk: boolean;
  fileName?: string;
  // Optional so summaries saved in sessionStorage before this field existed still load.
  // Empty or missing = worldwide.
  countries?: string[];
  // Optional for the same reason. Missing = "anywhere".
  nearby?: NearbyScope;
};

/** One BOM line the buyer has put in the cart, from one supplier. */
type CartLine = { supplierId: string; supplierName: string; lineItemIndex: number; item: string; qty: number };

const MAX_FILE_BYTES = 200 * 1024; // 200 KB is plenty for a CSV/TXT BOM (Excel files have their own 5 MB limit)

// A total more than this many times the cheapest option is flagged as a likely data-entry or unit error.
const OUTLIER_MULTIPLE = 5;

// Stages where a supplier is still working on an RFQ. While any RFQ is in one of these,
// the page keeps checking for updates (suppliers can take hours or days to reply).
const OPEN_STAGES: RfqStage[] = ["sent", "confirmed", "paid", "shipped"];

// Registered suppliers: a full sentence with quantity and date works well.
function buildRegisteredExample() {
  const d = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
  const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return `We need 50 units of SanDisk Ultra 64GB microSD card for the hardware team by ${iso}.`;
}

// Web search: just the product name.
const WEB_EXAMPLE = "motors for drones";

function buildExamplePrompt(searchMode: string) {
  return searchMode === "web" ? WEB_EXAMPLE : buildRegisteredExample();
}
// True when the text is one of the built-in examples (not something the buyer typed).
// Checking the start of the registered example avoids a mismatch if the date in it changes.
const isExampleText = (t: string) =>
  t.trim() === "" || t === WEB_EXAMPLE || t.startsWith("We need 50 units of SanDisk");

/** Web results are scraped, so only let normal web links through (blocks javascript: and similar). */
function safeHref(url?: string | null): string | undefined {
  if (!url) return undefined;
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:" ? url : undefined;
  } catch {
    return undefined;
  }
}

/** Link for a supplier found on the web: always the product page the result came from. */
function webRfqHref(
  _item: { item: string; quantity: number },
  q: { supplierName: string; contactEmail?: string; sourceUrl?: string }
): string {
  return safeHref(q.sourceUrl) ?? "#";
}
// mailto: links must not open in a new tab (that leaves an empty tab behind).
function externalLinkProps(href: string) {
  return href.startsWith("mailto:") ? {} : { target: "_blank", rel: "noopener noreferrer" };
}

// The backend ranks and sums everything in this currency. The dropdown below only
// changes how amounts are DISPLAYED, so the ranking never changes when it is switched.
const BUYER_CURRENCY = "INR";

// Keys must match the backend's status values exactly (lowercase, snake_case).
// Capitalise only the DISPLAYED label (see statusLabel), never these keys or any
// `state.status === "..."` comparison.
const STATUS_STYLES: Record<string, string> = {
  extracting: "bg-neutral-100 text-neutral-600",
  sourcing: "bg-neutral-100 text-neutral-600",
  comparing: "bg-neutral-100 text-neutral-600",
  needs_info: "bg-amber-100 text-amber-800",
  awaiting_approval: "bg-amber-100 text-amber-800",
  purchasing: "bg-[#EA580C]/10 text-[#EA580C]",
  rfq_sent: "bg-green-100 text-green-700",
  done: "bg-green-100 text-green-700",
  failed: "bg-red-100 text-red-700",
};

/** "rfq_sent" -> "Rfq sent" (display only) */
function statusLabel(status: string): string {
  if (status === "rfq_sent") return "RFQs sent";
  const s = status.replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// Date-only strings ("2026-10-12") are parsed as UTC by `new Date()`, which can show the
// previous day in some timezones. Parse them as local dates instead.
// Shown as "27 Dec 2026" so day and month can't be confused (12/27 vs 27/12).
function formatDate(value: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(value);
  return Number.isNaN(d.getTime())
    ? value
    : d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

const RISK_STALE_AFTER_HOURS = 72;

/** True when the newest chokepoint reading is older than RISK_STALE_AFTER_HOURS. Stale data is never shown as a warning. */
function isRiskStale(r?: RiskAssessment | null): boolean {
  const times = (r?.chokepoints ?? [])
    .map((c) => (c.computed_at ? new Date(c.computed_at).getTime() : NaN))
    .filter((t) => !Number.isNaN(t));
  if (times.length === 0) return false;
  return (Date.now() - Math.max(...times)) / 36e5 > RISK_STALE_AFTER_HOURS;
}

/** A route that needs the buyer's attention (elevated or critical, and fresh). Green, unknown and stale are not flagged. */
function isFlagged(r?: RiskAssessment | null): boolean {
  if (!r || isRiskStale(r)) return false;
  return r.overall_status === "red" || r.overall_status === "yellow";
}

// NOTE: not exported on purpose. A Next.js page file may only export the page itself
// (plus a few special names), otherwise `next build` fails.
/** Labelled dropdown with a custom arrow, a consistent height and an orange focus ring. */
function SelectField({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: React.ReactNode;
}) {
  return (
    <label className="flex items-center gap-2 text-xs font-medium text-neutral-600">
      {label}
      <span className="relative">
        <select
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="h-8 cursor-pointer appearance-none rounded-lg border border-neutral-200 bg-white pl-3 pr-8 text-xs font-medium text-neutral-900 shadow-sm outline-none transition hover:border-neutral-300 focus:border-[#EA580C] focus:ring-2 focus:ring-[#EA580C]/20"
        >
          {children}
        </select>
        <ChevronDown
          size={14}
          className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400"
          aria-hidden
        />
      </span>
    </label>
  );
}

// useSearchParams() must sit under a Suspense boundary or `next build` fails.
export default function NewProcurementPage() {
  const router = useRouter();
  const [authed, setAuthed] = useState(false);

  // Don't render anything until we know the buyer is signed in.
  useEffect(() => {
    if (hasProcurerToken()) {
      setAuthed(true);
    } else {
      router.replace("/procurement/login");
    }
  }, [router]);

  if (!authed) return null;

  return (
    <Suspense fallback={null}>
      <NewProcurementInner />
    </Suspense>
  );
}

function NewProcurementInner() {
  const qc = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [text, setText] = useState("");
  // `items` is only set for Excel BOMs (shown in the file chip).
  const [attachedFile, setAttachedFile] = useState<{ name: string; content: string; items?: number } | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [useRiskAnalysis, setUseRiskAnalysis] = useState(false);
  const [priority, setPriority] = useState<Priority>("balanced");
  const [scope, setScope] = useState<SearchScope>("registered");
  // Supplier country filter. Empty = worldwide (no filtering).
  const [countries, setCountries] = useState<string[]>([]);
  // Nearby filter: only suppliers in the buyer's city or state. "anywhere" = no distance filter.
  const [nearby, setNearby] = useState<NearbyScope>("anywhere");
  const fileInputRef = useRef<HTMLInputElement>(null);

  // The buyer's own account. Their country is the delivery destination for route risk
  // analysis, so there is no per-request country picker and no default country.
  // Always loaded (not only with risk analysis on) so we know whether this is a guest.
  const { data: buyer, isLoading: isLoadingBuyer } = useQuery({
    queryKey: ["procurer-me"],
    queryFn: fetchCurrentProcurer,
  });

  // Only shown when the buyer registered before country was collected.
  const saveCountry = useMutation({
    mutationFn: updateProcurerCountry,
    onSuccess: (procurer) => qc.setQueryData(["procurer-me"], procurer),
  });

  // Saves the delivery pincode, city and state used by the Nearby filter.
  const saveLocation = useMutation({
    mutationFn: updateProcurerLocation,
    onSuccess: (procurer) => qc.setQueryData(["procurer-me"], procurer),
  });

  const buyerCountry = buyer?.country?.trim() || "";

  // Nearby needs the buyer's city and state, so sending is blocked until they are on the account.
  const needsLocation = nearby !== "anywhere" && !isLoadingBuyer && !(buyer?.city && buyer?.state);

  // Guest trial: one free search per search type. Guests can't request quotes or pay.
  const isGuest = !!buyer?.isGuest;
  const usedScopes = buyer?.guestUsedScopes ?? [];
  const scopeUsed = isGuest && usedScopes.includes(scope);
  const allUsed = isGuest && (["registered", "both", "web"] as const).every((s) => usedScopes.includes(s));

  useEffect(() => {
    if (isGuest) setText((t) => t || buildExamplePrompt("registered"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isGuest]);

  // The active request lives in the URL (?task=<id>), so it survives refresh, back and navigation.
  const activeTaskId = searchParams.get("task");
    useEffect(() => {
    const prefill = searchParams.get("prefill");
    if (prefill) setText(prefill.slice(0, 1000));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // With results showing, the page is exactly one screen tall and the results scroll inside it.
  // Lock the window's own scrolling too, otherwise a second scrollbar appears next to the results one.
  useEffect(() => {
    if (!activeTaskId) return;
    const html = document.documentElement;
    const previous = html.style.overflow;
    html.style.overflow = "hidden";
    return () => {
      html.style.overflow = previous;
    };
  }, [activeTaskId]);

  // The prompt the buyer sent, shown above the results.
  const [submitted, setSubmitted] = useState<SubmittedRequest | null>(null);

  // The country filter that was used for the request being shown (not the one currently in the form).
  const filterCountries = submitted?.countries ?? [];
  // Same for the Nearby filter.
  const filterNearby: NearbyScope = submitted?.nearby ?? "anywhere";

  // Clear the summary when there is no task; restore it after a refresh or when coming back.
  useEffect(() => {
    if (!activeTaskId) {
      setSubmitted(null);
      return;
    }
    if (submitted) return;
    try {
      const raw = sessionStorage.getItem(`procurement-req:${activeTaskId}`);
      if (raw) setSubmitted(JSON.parse(raw));
    } catch {
      /* storage unavailable: the summary just won't be restored */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTaskId]);

  // Suppliers whose page the buyer has opened (keyed by supplierId, so reordering is safe)
  const [viewed, setViewed] = useState<Set<string>>(new Set());

  // Cart: held in page state for now (no backend yet), keyed by supplier + BOM line.
  const [cart, setCart] = useState<Record<string, CartLine>>({});
  const cartKey = (supplierId: string, i: number) => `${supplierId}:${i}`;

  // Adds only. Other suppliers for the same product are never touched.
  function addToCart(q: QuoteScore, i: number, item: string, qty: number) {
    if (!q.supplierId) return;
    const supplierId = q.supplierId;
    setCart((c) => ({
      ...c,
      [cartKey(supplierId, i)]: { supplierId, supplierName: q.supplierName, lineItemIndex: i, item, qty },
    }));
  }
  function removeFromCart(key: string) {
    setCart(({ [key]: _gone, ...rest }) => rest);
  }

  // A different task starts with a clean "viewed" list, an empty cart and no open RFQ form.
  useEffect(() => {
    setViewed(new Set());
    setCart({});
    setRfqForm(null);
  }, [activeTaskId]);

  // Display currency (buyer's choice, remembered in the browser) + live exchange rates
  const { data: fx } = useFxRates();
  const [displayCurrency, setDisplayCurrency] = useDisplayCurrency(BUYER_CURRENCY);

  const create = useMutation({
    mutationFn: createProcurementTask,
    onSuccess: () => {
      setViewed(new Set());
      setText("");
      setAttachedFile(null);
    },
  });

  const {
    data,
    isLoading: isLoadingResult,
    isError: isResultError,
    error: resultError,
  } = useQuery({
    queryKey: ["procurement", activeTaskId],
    queryFn: () => fetchProcurementTask(activeTaskId as string),
    enabled: !!activeTaskId,
    refetchInterval: (query) => {
      if (query.state.status === "error") return false; // don't poll forever on failures
      const s = query.state.data?.state;
      if (!s) return 2000;
      if (s.status === "failed") return false;
      // Suppliers can take hours or days to reply, so poll slowly while any RFQ is still open.
      const anyOpen = (s.rfqResults ?? []).some(
        (r) => r.status !== "failed" && OPEN_STAGES.includes(r.stage ?? "sent")
      );
      if (anyOpen) return 10_000;
      return s.status === "done" || s.status === "rfq_sent" ? false : 2000;
    },
  });

  // Ask one supplier for a quote on one BOM line. An RFQ is not binding: nothing is
  // ordered until the supplier confirms and the buyer pays.
  const sendRfq = useMutation({
    mutationFn: (input: RfqRequestInput) => requestQuoteFromSupplier(activeTaskId as string, input),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["procurement", activeTaskId] }),
  });
  // The RFQ form that is currently open (null = closed).
  const [rfqForm, setRfqForm] = useState<{ q: QuoteScore; i: number; item: string; qty: number; stated: boolean } | null>(null);

  async function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    setFileError(null);

    // Excel: read the sheet in the browser and turn it into prompt text.
    if (file.name.toLowerCase().endsWith(".xlsx")) {
      try {
        const bom = await parseBomFile(file); // checks type and size (5 MB)
        setAttachedFile({ name: file.name, content: bomToPromptText(bom), items: bom.totalRows });
      } catch (err) {
        setFileError((err as Error).message);
      } finally {
        input.value = "";
      }
      return;
    }

    // CSV / TXT
    if (file.size > MAX_FILE_BYTES) {
      setFileError(`File is too large (max ${MAX_FILE_BYTES / 1024} KB).`);
      input.value = "";
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      setAttachedFile({ name: file.name, content: String(reader.result ?? "") });
      input.value = ""; // lets the same file be selected again later
    };
    reader.onerror = () => {
      setFileError("Couldn't read that file. Please try again.");
      input.value = "";
    };
    reader.readAsText(file);
  }

  // Risk analysis needs the buyer's country, so sending is blocked until it is on their account.
  const needsCountry = useRiskAnalysis && !isLoadingBuyer && !buyerCountry;

  // A request needs either some text or an attached BOM file.
  const canSubmit =
    (attachedFile ? true : Boolean(text.trim())) &&
    !text.includes("[Date]") &&
    !scopeUsed &&
    !(useRiskAnalysis && (isLoadingBuyer || !buyerCountry)) &&
    !needsLocation;

  function handleSubmit() {
    if (!canSubmit || create.isPending) return;

    const requestText = attachedFile
      ? `${attachedFile.content}${text.trim() ? `\n\nAdditional instructions: ${text.trim()}` : ""}`
      : text.trim();

    if (!requestText) return;

    // Snapshot of what is being sent, shown above the results once they arrive.
    const summary: SubmittedRequest = {
      text: text.trim(),
      priority,
      scope,
      countries,
      nearby,
      useRisk: useRiskAnalysis,
      fileName: attachedFile?.name,
    };

    // No requester email or country here: the server reads both from the buyer's account.
    // `countries` is the SUPPLIER country filter (empty = worldwide), not the delivery country.
    create.mutate(
      { text: requestText, useRiskAnalysis, priority, sourceMode: scope, countries, nearby },
      {
        onSuccess: (res) => {
          setSubmitted(summary);
          // Refresh the guest's used-search list so the banner and dropdown update.
          if (isGuest) qc.invalidateQueries({ queryKey: ["procurer-me"] });
          try {
            sessionStorage.setItem(`procurement-req:${res.taskId}`, JSON.stringify(summary));
          } catch {
            /* storage unavailable: the summary just won't survive a refresh */
          }
          router.replace(`${pathname}?task=${res.taskId}`, { scroll: false });
        },
        onError: () => {
          // A refused guest search (already used) should refresh the used-search list too.
          if (isGuest) qc.invalidateQueries({ queryKey: ["procurer-me"] });
        },
      }
    );
  }

  /** Put the submitted prompt and settings back into the form so the buyer can tweak and re-send. */
  function handleEdit() {
    if (!submitted) return;
    setText(submitted.text);
    setPriority(submitted.priority);
    setScope(submitted.scope);
    setCountries(submitted.countries ?? []); // ?? [] covers summaries saved before this field existed
    setNearby(submitted.nearby ?? "anywhere");
    setUseRiskAnalysis(submitted.useRisk);
  }

  /** Clear the form and the results panel. This is the only way (besides sending a new prompt) the results go away.
   *  The country filter is kept on purpose, so a buyer searching one region doesn't have to re-pick it every time. */
  function handleNewRequest() {
    setText("");
    setAttachedFile(null);
    setSubmitted(null);
    setViewed(new Set());
    router.replace(pathname, { scroll: false });
  }

  /* ---------- display-currency helpers ---------- */

  /** Show an amount (in currency `from`) in the chosen display currency.
   *  If a rate is missing it falls back to the original currency, correctly labelled. */
  function money(amount: number, from: string): string {
    const converted = convertAmount(fx, amount, from, displayCurrency);
    return converted === null ? formatMoney(amount, from) : formatMoney(converted, displayCurrency);
  }

  /** A line of a quote's price breakdown in the display currency.
   *  When the display currency is the buyer currency, use the server's own numbers
   *  so they match the plan card and the saved total exactly. */
  function quoteAmount(q: QuoteScore, field: "total" | "taxAmount" | "shipping"): string {
    if (!q.pricing) return q.totalCost === null ? "—" : money(q.totalCost, q.buyerCurrency);
    if (displayCurrency === q.pricing.buyerCurrency) {
      return formatMoney(q.pricing.converted[field], q.pricing.buyerCurrency);
    }
    return money(q.pricing.local[field], q.pricing.supplierCurrency);
  }

  /** "≈ ..." line under the supplier's own unit price, or null if there is nothing to add. */
  function unitApprox(q: QuoteScore): string | null {
    if (displayCurrency === q.currency) return null;
    if (q.pricing && displayCurrency === q.pricing.buyerCurrency) {
      return formatMoney(q.pricing.unitPriceConverted, q.pricing.buyerCurrency);
    }
    const converted = convertAmount(fx, q.unitPrice, q.currency, displayCurrency);
    return converted === null ? null : formatMoney(converted, displayCurrency);
  }

  /** "1 USD = 96.379 INR" style rate note, or null if the currencies match or a rate is missing.
   *  Shown as a tooltip on the total cell (not inline) so it can't wrap awkwardly. */
  function rateLine(q: QuoteScore): string | null {
    if (displayCurrency === q.currency) return null;
    let rate: number | null = null;
    if (q.pricing && displayCurrency === q.pricing.buyerCurrency) {
      rate = q.pricing.fxRate;
    } else if (fx?.rates[q.currency] && fx.rates[displayCurrency]) {
      rate = fx.rates[displayCurrency] / fx.rates[q.currency];
    }
    if (rate === null) return null;
    return `1 ${q.currency} = ${rate.toLocaleString("en-US", { maximumSignificantDigits: 5 })} ${displayCurrency}`;
  }

  const ratesAsOf = fx
    ? new Date(fx.fetchedAt).toLocaleString(undefined, {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;

  const state = data?.state;
  const task = data?.task;

  /* ---------- route-risk helpers ---------- */

  // Risk is matched by the supplier's country, using the data already fetched for this task.
  const riskFor = (country?: string | null): RiskAssessment | null => {
    if (!country) return null;
    const byCountry = state?.riskAssessment as Record<string, RiskAssessment> | null | undefined;
    return byCountry?.[country] ?? null;
  };

  const isProcessing = !!state && ["extracting", "sourcing", "comparing"].includes(state.status);

  /** Is this offer the one the system recommends for this BOM line? */
  const isRecommendedOffer = (itemName: string, q: QuoteScore): boolean =>
    !!state?.recommendedPlan?.legs.some(
      (l) =>
        (l.supplierId ?? l.supplierName) === (q.supplierId ?? q.supplierName) &&
        l.lineItems.some((li) => li.item === itemName)
    );

  // Chokepoints on this request's lanes, so the news shown is about THESE routes.
  const riskByCountry = state?.riskAssessment as Record<string, RiskAssessment> | null | undefined;
  const riskChokepointNames = Array.from(
    new Set(
      Object.values(riskByCountry ?? {}).flatMap((r) => (r?.chokepoints ?? []).map((c) => c.name))
    )
  );

  // Lane-specific news shows inside the results when the risk check found chokepoints.
  // Otherwise the general news feed at the bottom of the page is shown instead.
  const showLaneNews = state?.riskCheckStatus === "ok" && riskChokepointNames.length > 0;

  const rfqActionError =
    (sendRfq.isError && (sendRfq.error as Error).message) ||
    null;

  // The request box. Shown under the heading before a request, and pinned to the bottom once results are showing.
  const composer = (
    <RequestComposer
        compact={!!activeTaskId}
        text={text}
        onTextChange={setText}
        onSubmit={handleSubmit}
        canSubmit={canSubmit}
        isSending={create.isPending}
        allUsed={allUsed}
        scopeUsed={scopeUsed}
        usedScopes={usedScopes}
        attachedFile={attachedFile}
        onAttachClick={() => fileInputRef.current?.click()}
        onRemoveFile={() => setAttachedFile(null)}
        fileError={fileError}
        priority={priority}
        onPriorityChange={setPriority}
        scope={scope}
        onScopeChange={(next) => {
          setScope(next);
          // Swap the prompt only if it is empty or still an example.
          if (isExampleText(text)) setText(buildExamplePrompt(next));
        }}
        countries={countries}
        onCountriesChange={setCountries}
        nearby={nearby}
        onNearbyChange={setNearby}
        buyerCity={buyer?.city ?? ""}
        buyerState={buyer?.state ?? ""}
        buyerPincode={buyer?.pincode ?? ""}
        needsLocation={needsLocation}
        onSaveLocation={(pincode) => saveLocation.mutate(pincode)}
        savingLocation={saveLocation.isPending}
        saveLocationError={saveLocation.isError ? (saveLocation.error as Error).message : null}
        useRiskAnalysis={useRiskAnalysis}
        onRiskChange={setUseRiskAnalysis}
        isLoadingBuyer={isLoadingBuyer}
        buyerCountry={buyerCountry}
        needsCountry={needsCountry}
        onSaveCountry={(c) => saveCountry.mutate(c)}
        savingCountry={saveCountry.isPending}
        saveCountryError={saveCountry.isError ? (saveCountry.error as Error).message : null}
        sendError={create.isError ? (create.error as Error).message : null}
        hasDatePlaceholder={text.includes("[Date]")}
        examples={[
          { label: "50 microSD cards for the hardware team", text: buildRegisteredExample(), scope: "registered" },
          { label: "Motors for drones, web search", text: WEB_EXAMPLE, scope: "web" },
        ]}
        onPickExample={(ex) => {
          setScope(ex.scope);
          setText(ex.text);
        }}
      />
  );

  return (
    <main
      className={`w-full bg-slate-100 ${
        // Empty state: heading and request box sit lower, a bit above centre, like Claude's home screen.
        // Raise or lower the 10vh to move them.
        // With results showing: the page is exactly the screen height (3.5rem is the METTIS bar). The results
        // scroll in their own area and the request box sits below it, so nothing ever hides behind the box.
        activeTaskId
          ? "flex h-[calc(100vh_-_3.5rem_-_1px)] flex-col overflow-hidden"
          : "min-h-[calc(100vh-12rem)] px-6 pb-16 pt-[calc(2rem+10vh)]"
      }`}
    >
      {/* Guest trial banner */}
      {isGuest && (
        <div className={`mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#EA580C]/30 bg-[#EA580C]/10 px-4 py-2.5 text-xs text-neutral-800 ${activeTaskId ? "mx-6 mt-4 shrink-0" : ""}`}>
          <span>
            {allUsed
              ? "You've used all your free searches. Create a free account to keep going and request quotes."
              : `Free trial: one search per type (registered, registered + web, web only). ${usedScopes.length} of 3 used. Sign up to run more and request quotes.`}
          </span>
          <Link href="/procurement/register" className="font-medium text-[#EA580C] hover:underline">
            Create free account
          </Link>
        </div>
      )}

      {/* Empty state: the request box sits in the middle, under the heading */}
      {!activeTaskId && composer}
      {/* The file picker the "+" menu opens */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".xlsx,.csv,.txt"
        onChange={handleFileSelected}
        className="hidden"
      />

      {/* Results panel — appears once a request has been sent, updates in place */}
      {activeTaskId && (
        <div className="flex-1 overflow-y-auto px-6 pb-6 pt-8">
        <div className="mx-auto w-full max-w-6xl space-y-6">
          {/* Fade-in used by the plan and per-item sections when they first appear */}
          <style>{`
            @keyframes fade-up {
              from { opacity: 0; transform: translateY(6px); }
              to { opacity: 1; transform: none; }
            }
            .fade-up { animation: fade-up 0.35s ease-out both; }
          `}</style>

          {/* The prompt the buyer sent, shown like a chat message. Stays until they click New request or send a new prompt. */}
          {submitted && (
            <div className="space-y-2">
              <div className="ml-auto w-fit max-w-[85%] rounded-2xl bg-neutral-50 px-4 py-3">
                {submitted.text && (
                  <p className="break-words text-sm text-neutral-900">{submitted.text}</p>
                )}
                <p className="mt-1 text-[11px] text-neutral-500">
                  Prioritise: {submitted.priority} · Search: {submitted.scope}
                  {filterCountries.length > 0 && ` · From: ${filterCountries.join(", ")}`}
                  {submitted.nearby && submitted.nearby !== "anywhere" && ` · Nearby: ${submitted.nearby}`}
                  {submitted.useRisk && " · Risk analysis on"}
                  {submitted.fileName && ` · ${submitted.fileName}`}
                </p>
              </div>
              <div className="flex items-center justify-end gap-3">
                <button
                  onClick={handleEdit}
                  className="text-[11px] font-medium text-neutral-500 hover:text-neutral-900"
                >
                  Edit
                </button>
                <button
                  onClick={handleNewRequest}
                  className="rounded-md border border-[#EA580C] px-3 py-1 text-[11px] font-medium text-[#EA580C] transition hover:bg-[#EA580C]/10"
                >
                  New request
                </button>
              </div>
            </div>
          )}

          {/* Thinking line: shimmers while the agent works, then folds into "Thought for Ns".
              The key resets its timer for each new task. */}
          {!isResultError && (
            <AgentActivity key={activeTaskId} status={state?.status} state={state} />
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <h2 className="truncate text-sm font-semibold text-neutral-900">
                  {isLoadingResult && !task ? "Loading…" : task?.itemsSummary ?? ""}
                </h2>
                {state && (
                  <div className="mt-1 flex items-center gap-2">
                    <span
                      className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLES[state.status] ?? "bg-neutral-100 text-neutral-600"}`}
                    >
                      {statusLabel(state.status)}
                    </span>
                    {state.request?.requiredBy && (
                      <span className="text-xs text-neutral-500">
                        needed by {formatDate(state.request.requiredBy)}
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-4">
                {/* Display currency: changes how amounts are shown, not how suppliers are ranked */}
                <SelectField label="Show totals in" value={displayCurrency} onChange={setDisplayCurrency}>
                  {DISPLAY_CURRENCIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </SelectField>
                <a
                  href={`/procurement/${activeTaskId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Open in new tab"
                  aria-label="Open in new tab"
                  className="text-neutral-500 hover:text-neutral-800"
                >
                  <ExternalLink size={14} />
                </a>
              </div>
            </div>
            {displayCurrency !== BUYER_CURRENCY && (
              <p className="text-[10px] text-neutral-400">
                {fx
                  ? `Approximate, converted at rates from ${ratesAsOf}. Suppliers invoice in their own currency.`
                  : "Exchange rates unavailable right now, showing original currencies."}
              </p>
            )}
          </div>

          {isResultError && (
            <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-800">
              {(resultError as Error)?.message ?? "Couldn't load this request."} Refresh the page to try again.
            </div>
          )}

          {state?.riskCheckStatus && (
            <RiskAssessmentBadge
              riskCheckStatus={state.riskCheckStatus}
              riskAssessment={state.riskAssessment as Record<string, RiskAssessment> | null}
              destinationCountry={state.request?.destinationCountry ?? buyerCountry}
            />
          )}

          {/* News for the chokepoints on this request's lanes (collapsible) */}
          {showLaneNews && (
            <CollapsibleNews title="news on your shipping routes" storageKey="news-lane-open">
              <RiskNewsFeed chokepoints={riskChokepointNames} title="News on your shipping routes" limit={8} collapsible />
            </CollapsibleNews>
          )}

          {/* The system's recommendation. Read-only: the buyer adds suppliers to the cart or sends
              an RFQ from the supplier table below. */}
          {state?.recommendedPlan && (
            <div className="fade-up space-y-3">
              <h3 className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                Recommended by the system
              </h3>
              <p className="text-[11px] text-neutral-500">
                Based on price, lead time and delivery cost. This is a suggestion: add suppliers to your cart or send an RFQ from the supplier table below.
              </p>
              <PlanCard plan={state.recommendedPlan} show={money} highlight />

              {isGuest && (
                <Link
                  href="/procurement/register"
                  className="inline-block rounded-md bg-[#EA580C] px-4 py-2 text-xs font-medium text-white hover:bg-[#EA580C]/90"
                >
                  Sign up to request quotes
                </Link>
              )}

              {state.alternativePlans && state.alternativePlans.length > 0 && (
                <details className="rounded-lg border border-neutral-200">
                  <summary className="cursor-pointer px-3.5 py-2 text-[11px] font-medium text-neutral-500 hover:text-neutral-700">
                    {state.alternativePlans.length} other viable combination
                    {state.alternativePlans.length === 1 ? "" : "s"}
                  </summary>
                  <div className="space-y-2 border-t border-neutral-100 p-3">
                    {state.alternativePlans.map((plan, i) => (
                      <PlanCard key={i} plan={plan} show={money} />
                    ))}
                  </div>
                </details>
              )}
            </div>
          )}

          {/* Per-supplier progress: RFQ sent / order placed, confirmed, paid, shipped */}
          {state?.rfqResults && state.rfqResults.length > 0 && (
            <div className="fade-up space-y-2">
              <h3 className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                Your orders &amp; quotes
              </h3>
              {state.rfqResults.map((r, idx) => (
                <SupplierProgress key={`${r.rfqId ?? r.supplierId}-${idx}`} r={r} />
              ))}

              <p className="text-[11px] text-neutral-500">
                {state.rfqResults.every((r) => r.orderType === "catalog")
                  ? "Nothing is final until you pay."
                  : "No order is final until the supplier confirms and you pay."}
              </p>
              <RfqQuoteStatus taskId={activeTaskId} results={state.rfqResults} />
            </div>
          )}

          {state?.status === "done" &&
            !state.recommendedPlan &&
            state.lineItemQuotes?.some(
              (liq) =>
                liq.topQuotes.some((q) => q.source && q.source !== "registered") ||
                (liq.scoredQuotes ?? []).some((q) => q.source && q.source !== "registered") ||
                (liq.leads?.length ?? 0) > 0
            ) && (
              <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                These results were found on the web and are unverified, so request a quote from the supplier
                directly.
              </div>
            )}

          {rfqActionError && (
            <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-800">
              {rfqActionError}
            </div>
          )}

          {/* Per-item view — each line item's top matching suppliers */}
          {state?.lineItemQuotes && state.lineItemQuotes.length > 0 && (
            <div className="fade-up space-y-4">
              <h3 className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                Per-item options
              </h3>
              {state.lineItemQuotes.map((liq, i) => {
                // Web results only exist when the buyer searched the web ("Registered + web" or "Web only").
                const searchMode = state.request?.sourceMode;
                const webEnabled = searchMode === "web" || searchMode === "both";
                // CHECK: if real catalog items are ever tagged source "catalog", change this to `q.source === "web"`
                // or they will land in the web table.
                const isWebQuote = (q: QuoteScore) => !!q.source && q.source !== "registered";

                const registeredQuotes = liq.topQuotes.filter((q) => !isWebQuote(q));

                // Every web quote (not just the top few). In-stock first, then cheapest first.
                // Lead time is assumed for web results, so price is the only fair order.
                const webQuotes = !webEnabled
                  ? []
                  : (liq.scoredQuotes ?? liq.topQuotes)
                      .filter((q) => isWebQuote(q) && q.totalCost !== null)
                      .sort(
                        (a, b) =>
                          Number(!!a.flags?.includes("out_of_stock")) -
                            Number(!!b.flags?.includes("out_of_stock")) ||
                          (a.totalCost ?? Infinity) - (b.totalCost ?? Infinity)
                      );

                // Suppliers that list the product but show no price.
                const leads = webEnabled ? liq.leads ?? [] : [];

                // Web quotes have an assumed lead time, so only registered quotes trigger this warning.
                const noneOnTime =
                  registeredQuotes.length > 0 && registeredQuotes.every((q) => q.meetsDeadline === false);

                // Cheapest registered total for this item, used to flag unusually expensive quotes.
                const registeredTotals = registeredQuotes
                  .map((q) => q.totalCost)
                  .filter((t): t is number => t !== null);
                const cheapestTotal = registeredTotals.length ? Math.min(...registeredTotals) : null;

                return (
                  <div key={i} className="space-y-2">
                    <p className="text-xs font-semibold text-neutral-800">
                      {liq.lineItem.item}{" "}
                      {liq.lineItem.quantityStated !== false && (
                        <span className="font-normal text-neutral-400">× {liq.lineItem.quantity}</span>
                      )}
                    </p>
                    {liq.lineItem.quantityStated === false && registeredQuotes.length > 0 && (
                      <p className="text-[11px] text-neutral-500">
                        Prices shown per unit. Add a quantity (e.g. "50 units of {liq.lineItem.item}") for exact totals and MOQ checks.
                      </p>
                    )}

                    {liq.webReply && <WebReplyCard reply={liq.webReply} lineItem={liq.lineItem} />}

                    {!liq.hasMatch && webQuotes.length === 0 && leads.length === 0 ? (
                      !liq.webReply && (
                        <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                          {isProcessing
                            ? "Finding suppliers for your request."
                            : filterCountries.length > 0
                              ? `No supplier found in ${filterCountries.join(", ")}. Try removing the country filter or adding more countries.`
                              : filterNearby !== "anywhere"
                                ? `No supplier found in your ${filterNearby}. Try widening to your state, or set Nearby to Anywhere.`
                                : "No supplier found for this item please try searching using web."}
                        </p>
                      )
                    ) : (
                      <>
                        {noneOnTime && (
                          <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                            No supplier can deliver by the required date. The earliest is{" "}
                            {Math.min(...registeredQuotes.map((q) => q.leadTimeDays))} days. Use web search to find
                            more suppliers.
                          </p>
                        )}

                        {registeredQuotes.length > 0 && (
                          <div className="overflow-x-auto rounded-lg border border-neutral-200">
                            <table className="w-full text-xs">
                              <thead className="border-b border-neutral-200 bg-neutral-50 text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
                                <tr>
                                  <th scope="col" className="px-4 py-3 text-left">Supplier</th>
                                  <th scope="col" className="px-4 py-3 text-left">Specifications</th>
                                  <th scope="col" className="px-4 py-3 text-right">Unit price</th>
                                  <th scope="col" className="px-4 py-3 text-center">Lead time</th>
                                  <th scope="col" className="px-4 py-3 text-right">Estimated total</th>
                                  <th scope="col" className="px-4 py-3 text-left">AI sourcing notes</th>
                                  <th scope="col" className="px-4 py-3 text-left">Compliance</th>
                                  <th scope="col" className="px-4 py-3 text-right">Action</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-neutral-200">
                                {registeredQuotes.map((q: QuoteScore, j: number) => {
                                  const rowKey = `${i}-${q.supplierId ?? q.supplierName}-${j}`;
                                  const href = q.supplierId ? `/suppliers/${q.supplierId}` : undefined;
                                  const isViewed = !!q.supplierId && viewed.has(q.supplierId);

                                  // Reuses the real risk data already fetched for this task —
                                  // matched by the supplier's country, not a separate per-row risk system.
                                  const rowRisk = riskFor(q.supplierCountry);

                                  // More than OUTLIER_MULTIPLE x the cheapest option is almost always a
                                  // data-entry or unit error, so flag it.
                                  const isOutlier =
                                    cheapestTotal !== null &&
                                    registeredTotals.length > 1 &&
                                    q.totalCost !== null &&
                                    q.totalCost > cheapestTotal * OUTLIER_MULTIPLE;

                                  const isRecommended = isRecommendedOffer(liq.lineItem.item, q);

                                  const belowMoq = q.meetsMoq === false;
                                  const lowStock = q.meetsStock === false;
                                  const cannotOrder = belowMoq || lowStock;

                                  // The RFQ already sent to this supplier for this BOM line, if any.
                                  const rfq = state.rfqResults?.find(
                                    (r) =>
                                      r.supplierId === q.supplierId &&
                                      (r.lineItemIndexes ?? [i]).includes(i)
                                  );
                                  const rfqActive = !!rfq && rfq.status !== "failed";
                                  const canRequest =
                                    !isGuest &&
                                    !!q.supplierId &&
                                    !isProcessing &&
                                    state.status !== "failed" &&
                                    !rfqActive;
                                  const isSendingThis =
                                    sendRfq.isPending &&
                                    sendRfq.variables?.lineItemIndex === i &&
                                    sendRfq.variables?.supplierId === q.supplierId;

                                  // Small grey line under the total: tax and shipping.
                                  // The exchange rate is a tooltip on the cell (see rateLine), not inline text.
                                  const detailParts: string[] = [];
                                  if (q.pricing) {
                                    if (q.pricing.converted.taxAmount > 0) {
                                      detailParts.push(
                                        `${q.pricing.taxInclusive ? "incl." : "+"} ${quoteAmount(q, "taxAmount")} tax`
                                      );
                                    }
                                    detailParts.push(
                                      q.pricing.converted.shipping > 0
                                        ? `${quoteAmount(q, "shipping")} shipping`
                                        : q.shippingKnown === false
                                          ? "shipping not quoted"
                                          : "free shipping"
                                    );
                                  }
                                  const approx = unitApprox(q);

                                  return (
                                    <tr key={rowKey} className={q.isBest ? "bg-green-50/40" : "hover:bg-slate-50"}>
                                      {/* Supplier */}
                                      <td className="px-4 py-3 font-medium">
                                        {href ? (
                                          <a
                                            href={href}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            onClick={() =>
                                              q.supplierId &&
                                              setViewed((s) => new Set(s).add(q.supplierId as string))
                                            }
                                            className="text-[#EA580C] hover:underline"
                                          >
                                            {q.supplierName}
                                          </a>
                                        ) : (
                                          <span className="text-neutral-900">{q.supplierName}</span>
                                        )}

                                        {/* Where the supplier is based, so buyers can see why it passed the filter */}
                                        {q.supplierCountry && (
                                          <div className="mt-0.5 text-[10px] font-normal text-neutral-400">
                                            {q.supplierCountry}
                                          </div>
                                        )}

                                        {/* The listing the supplier actually offered */}
                                        {q.offerItem && (
                                          <div className="mt-0.5 text-[11px] font-normal text-neutral-500">
                                            {q.offerItem}
                                          </div>
                                        )}

                                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                          <SupplierBadge quote={q} />
                                          <ProximityBadge proximity={q.proximity} />
                                          {q.flags?.includes("spec_mismatch") && (
                                              <span className="inline-flex rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                                                Check specs
                                              </span>
                                            )}
                                            {q.flags?.includes("specs_unconfirmed") && (
                                              <span className="inline-flex rounded-full border border-neutral-300 bg-white px-1.5 py-0.5 text-[10px] font-medium text-neutral-600">
                                                Specs not confirmed
                                              </span>
                                            )}
                                          {isRecommended && (
                                            <span className="inline-flex rounded-full bg-green-100 px-1.5 py-0.5 text-[10px] font-semibold text-green-700">
                                              Recommended
                                            </span>
                                          )}
                                          {isOutlier && (
                                            <span
                                              title={`This total is more than ${OUTLIER_MULTIPLE}x the cheapest option. Check the price with the supplier before requesting a quote.`}
                                              className="inline-flex rounded-full bg-red-100 px-1.5 py-0.5 text-[10px] font-medium text-red-700"
                                            >
                                              Price looks unusual
                                            </span>
                                          )}
                                          {belowMoq && (
                                            <span
                                              title={`This supplier's minimum order is ${q.moq}. You can still send an RFQ to ask if they can accommodate ${liq.lineItem.quantity}.`}
                                              className="inline-flex rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800"
                                            >
                                              Min. order {q.moq}
                                            </span>
                                          )}
                                          {lowStock && (
                                            <span
                                              title="This supplier has less stock than you need. An RFQ can confirm what they can supply."
                                              className="inline-flex rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800"
                                            >
                                              Only {q.quantityAvailable} in stock
                                            </span>
                                          )}
                                          {/* Only elevated/critical routes are flagged, so problems stand out */}
                                          {isFlagged(rowRisk) && rowRisk && (
                                            <span
                                              title={rowRisk.recommendation}
                                              className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                                                rowRisk.overall_status === "red"
                                                  ? "bg-red-100 text-red-700"
                                                  : "bg-yellow-100 text-yellow-700"
                                              }`}
                                            >
                                              <AlertTriangle size={10} />
                                              {rowRisk.overall_status === "red"
                                                ? "Critical route risk"
                                                : "Elevated route risk"}
                                            </span>
                                          )}
                                        </div>
                                        {isFlagged(rowRisk) && rowRisk && (
                                          <p
                                            className={`mt-1 max-w-[220px] text-[10px] font-normal leading-snug ${
                                              rowRisk.overall_status === "red" ? "text-red-600" : "text-yellow-700"
                                            }`}
                                          >
                                            {rowRisk.recommendation}
                                            {rowRisk.chokepoints.length > 0 && (
                                              <span className="block text-neutral-400">
                                                Via {rowRisk.chokepoints.map((c) => c.name).join(" · ")}
                                              </span>
                                            )}
                                          </p>
                                        )}
                                      </td>

                                      {/* Specifications */}
                                      <td className="px-4 py-3 align-top">
                                        <ProductSpecsCell specs={q.productSpecs} />
                                      </td>

                                      {/* Unit price: always the supplier's own price, plus an approximation.
                                            No-wrap and a minimum width so "$50.00 ≈ ₹4,627.53" never stacks over three lines. */}
                                        <td className="min-w-[110px] whitespace-nowrap px-4 py-3 text-right font-mono text-xs text-neutral-700">
                                          <div>{formatMoney(q.unitPrice, q.currency)}</div>
                                          {approx && <div className="text-[11px] text-neutral-400">≈ {approx}</div>}
                                          <PriceFreshness quote={q} />
                                        </td>

                                      {/* Lead time, judged against the deadline when the backend provides it */}
                                      <td className="px-4 py-3 text-center">
                                        <span
                                          className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${
                                            q.meetsDeadline === false
                                              ? "bg-red-100 text-red-700"
                                              : q.meetsDeadline === true
                                                ? "bg-green-100 text-green-700"
                                                : "bg-neutral-100 text-neutral-600"
                                          }`}
                                        >
                                          {q.leadTimeDays} {q.leadTimeDays === 1 ? "day" : "days"}
                                        </span>
                                        {q.meetsDeadline === false && (
                                          <div className="mt-1 text-[10px] font-medium text-red-600">
                                            Misses deadline
                                          </div>
                                        )}
                                      </td>

                                      {/* Estimated total, in the display currency ("—" if it couldn't be priced).
                                          The exchange rate is available on hover. */}
                                      <td
                                        title={rateLine(q) ?? undefined}
                                        className="px-4 py-3 text-right font-mono text-xs font-semibold text-neutral-900"
                                      >
                                        <div>{quoteAmount(q, "total")}</div>
                                        {detailParts.length > 0 && (
                                          <div className="text-[10px] font-normal text-neutral-400">
                                            {detailParts.join(" · ")}
                                          </div>
                                        )}
                                      </td>

                                      {/* AI sourcing notes */}
                                      <td className="px-4 py-3 text-xs">
                                        {q.isBest ? (
                                          <span className="inline-block rounded-md bg-green-50 px-2 py-1 font-medium text-green-700">
                                            {q.rationale}
                                          </span>
                                        ) : (
                                          <span className="text-neutral-500">{q.rationale}</span>
                                        )}
                                      </td>

                                      {/* Compliance / supplier trust */}
                                      <td className="px-4 py-3">
                                        <SupplierTrustCell supplierId={q.supplierId} isWeb={false} />
                                      </td>

                                      {/* Action: guests are sent to sign up. Everyone else can add to cart,
                                          and sees either the RFQ stage or a "Send RFQ" button. */}
                                      <td className="px-4 py-3 text-right">
                                        <div className="flex flex-col items-end gap-1.5">
                                          {isGuest ? (
                                            <Link
                                              href="/procurement/register"
                                              className="inline-block whitespace-nowrap rounded-md border border-[#EA580C] px-3 py-1.5 text-[11px] font-medium text-[#EA580C] transition hover:bg-[#EA580C]/10"
                                            >
                                              Sign up to order
                                            </Link>
                                          ) : (
                                            <>
                                              <button
                                                onClick={() => addToCart(q, i, liq.lineItem.item, liq.lineItem.quantity)}
                                                disabled={cannotOrder}
                                                title={cannotOrder ? "Below this supplier's minimum order or stock. Send an RFQ instead." : undefined}
                                                className="whitespace-nowrap rounded-md bg-[#EA580C] px-3 py-1.5 text-[11px] font-medium text-white transition hover:bg-[#EA580C]/90 disabled:cursor-not-allowed disabled:opacity-40"
                                              >
                                                {q.supplierId && cart[cartKey(q.supplierId, i)] ? "In cart ✓" : "Add to cart"}
                                              </button>

                                              {rfqActive && rfq ? (
                                                <StageChip stage={rfq.stage ?? "sent"} />
                                              ) : canRequest ? (
                                                <button
                                                  onClick={() => {
                                                    if (isOutlier && !window.confirm("This price is much higher than the cheapest option. Request a quote anyway?")) return;
                                                    setRfqForm({
                                                      q,
                                                      i,
                                                      item: liq.lineItem.item,
                                                      qty: liq.lineItem.quantity,
                                                      stated: liq.lineItem.quantityStated !== false,
                                                    });
                                                  }}
                                                  disabled={sendRfq.isPending}
                                                  className={`whitespace-nowrap rounded-md px-3 py-1.5 text-[11px] font-medium transition disabled:opacity-40 ${
                                                    cannotOrder
                                                      ? "bg-[#EA580C] text-white hover:bg-[#EA580C]/90"
                                                      : "border border-[#EA580C] text-[#EA580C] hover:bg-[#EA580C]/10"
                                                  }`}
                                                >
                                                  {isSendingThis ? "Sending…" : rfq?.status === "failed" ? "Retry RFQ" : "Send RFQ"}
                                                </button>
                                              ) : null}
                                            </>
                                          )}
                                          {!isGuest && q.supplierId && (
                                              <ChatWithSupplierButton supplierId={q.supplierId} item={liq.lineItem.item} />
                                            )}    

                                          {href && (
                                            <a
                                              href={href}
                                              target="_blank"
                                              rel="noopener noreferrer"
                                              onClick={() =>
                                                q.supplierId &&
                                                setViewed((s) => new Set(s).add(q.supplierId as string))
                                              }
                                              className="text-[10px] font-medium text-neutral-400 hover:text-neutral-700"
                                            >
                                              {isViewed ? "Viewed" : "View supplier"}
                                            </a>
                                          )}
                                        </div>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}

                        <SupplierAnalysis
                            quotes={registeredQuotes}
                            item={liq.lineItem.item}
                            quantity={liq.lineItem.quantity}
                            quantityStated={liq.lineItem.quantityStated !== false}
                            show={money}
                            isRecommended={(q) => isRecommendedOffer(liq.lineItem.item, q)}
                          />

                        {/* Web results: name and price only */}
                        {webQuotes.length > 0 && (
                          <div className="overflow-x-auto rounded-lg border border-neutral-200">
                            <div className="flex items-center justify-between gap-3 border-b border-amber-200 bg-amber-50 px-4 py-2 text-[11px] text-amber-800">
                              <span className="font-medium">
                                Found on the web: {webQuotes.length} supplier{webQuotes.length === 1 ? "" : "s"}
                              </span>
                              <span>Unverified. Confirm the price with the supplier.</span>
                            </div>
                            <table className="w-full text-xs">
                              <thead className="border-b border-neutral-200 bg-neutral-50 text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
                                <tr>
                                  <th scope="col" className="px-4 py-3 text-left">Supplier</th>
                                  <th scope="col" className="px-4 py-3 text-left">Product</th>
                                  <th scope="col" className="px-4 py-3 text-right">Price</th>
                                  <th scope="col" className="px-4 py-3 text-right">Action</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-neutral-200">
                                {webQuotes.map((q, j) => {
                                  const approx = unitApprox(q);
                                  const outOfStock = !!q.flags?.includes("out_of_stock");
                                  const flagged = (q.flags ?? []).some((f) => f !== "out_of_stock");
                                  const sourceHref = safeHref(q.sourceUrl);

                                  return (
                                    <tr
                                      key={`web-${i}-${q.sourceUrl ?? q.supplierName}-${j}`}
                                      className={`hover:bg-slate-50 ${outOfStock ? "opacity-70" : ""}`}
                                    >
                                      <td className="px-4 py-3 font-medium">
                                        {sourceHref ? (
                                          <a
                                            href={sourceHref}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="text-[#EA580C] hover:underline"
                                          >
                                            {q.supplierName}
                                          </a>
                                        ) : (
                                          <span className="text-neutral-900">{q.supplierName}</span>
                                        )}

                                        {/* Where the supplier is based, so buyers can see why it passed the filter */}
                                        {q.supplierCountry && (
                                          <div className="mt-0.5 text-[10px] font-normal text-neutral-400">
                                            {q.supplierCountry}
                                          </div>
                                        )}
                                      </td>

                                      {/* Product cell: ONE <td>, badges rendered once */}
                                      <td className="px-4 py-3 text-neutral-700">
                                        {q.offerItem ?? liq.lineItem.item}
                                        {flagged && (
                                          <span
                                            title="This listing may be a different size or variant. Check the page before ordering."
                                            className="ml-2 inline-block rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800"
                                          >
                                            Check listing
                                          </span>
                                        )}
                                        {outOfStock && (
                                          <span className="ml-2 inline-block rounded-full bg-red-100 px-1.5 py-0.5 text-[10px] font-medium text-red-700">
                                            Out of stock
                                          </span>
                                        )}
                                      </td>

                                      <td className="min-w-[110px] whitespace-nowrap px-4 py-3 text-right font-mono text-xs font-semibold text-neutral-900">
                                        <div>{formatMoney(q.unitPrice, q.currency)}</div>
                                        {approx && (
                                          <div className="text-[11px] font-normal text-neutral-400">≈ {approx}</div>
                                        )}
                                      </td>
                                      <td className="px-4 py-3 text-right">
                                        <a
                                          href={webRfqHref(liq.lineItem, q)}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="inline-block whitespace-nowrap rounded-md border border-[#EA580C] px-3 py-1.5 text-[11px] font-medium text-[#EA580C] transition hover:bg-[#EA580C]/10"
                                        >
                                          Open supplier site
                                        </a>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}

                        {/* Suppliers that list the product but show no price */}
                        {leads.length > 0 && (
                          <div className="rounded-lg border border-neutral-200">
                            <div className="border-b border-neutral-200 bg-neutral-50 px-4 py-2 text-[11px] font-medium text-neutral-600">
                              More suppliers: price not shown
                            </div>
                            <ul className="divide-y divide-neutral-200">
                              {leads.map((l, k) => (
                                <li
                                  key={`lead-${i}-${l.sourceUrl}-${k}`}
                                  className="flex items-center justify-between gap-4 px-4 py-3 text-xs"
                                >
                                  <div className="min-w-0">
                                    <a
                                      href={safeHref(l.sourceUrl) ?? "#"}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="font-medium text-[#EA580C] hover:underline"
                                    >
                                      {l.supplierName}
                                    </a>
                                    <div className="truncate text-[11px] text-neutral-500">{l.productTitle}</div>
                                  </div>
                                  <a
                                    href={webRfqHref(liq.lineItem, l)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-block whitespace-nowrap rounded-md border border-[#EA580C] px-3 py-1.5 text-[11px] font-medium text-[#EA580C] transition hover:bg-[#EA580C]/10"
                                  >
                                    Open supplier site
                                  </a>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {state?.status === "failed" && (
            <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-800">
              {state.failureReason ?? "This request couldn't be completed."}
            </div>
          )}
        </div>
        </div>
      )}

      {/* Cart bar: items the buyer has added, with a remove button on each. Checkout comes later. */}
      {activeTaskId && Object.keys(cart).length > 0 && (
        <div className="shrink-0 px-6 pt-2">
          <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 rounded-lg border border-[#EA580C]/30 bg-[#EA580C]/10 px-4 py-2 text-xs">
            <div className="flex flex-wrap gap-2">
              {Object.entries(cart).map(([key, l]) => (
                <span key={key} className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-1 text-[11px] text-neutral-800">
                  {l.supplierName} · {l.item} × {l.qty}
                  <button onClick={() => removeFromCart(key)} aria-label="Remove" className="text-neutral-400 hover:text-neutral-800">×</button>
                </span>
              ))}
            </div>
            <button disabled title="Checkout is coming soon" className="rounded-md bg-neutral-300 px-3 py-1.5 text-[11px] font-medium text-white">
              Checkout ({Object.keys(cart).length})
            </button>
          </div>
        </div>
      )}

      {/* With results showing, the request box sits below the scrolling results, at the same width as them */}
      {activeTaskId && (
        <div className="shrink-0 px-6 pb-4 pt-2">
          <div className="mx-auto w-full max-w-6xl [&>*]:!max-w-none">{composer}</div>
        </div>
      )}

      {/* Page links. Global route risk and the general news now live in the header (they open in a new tab). */}
      {!activeTaskId && (
      <footer className="mx-auto mt-10 flex w-full max-w-[820px] items-center justify-center gap-1 text-xs text-neutral-400">
        <Link href="/procurement" className="text-neutral-500 hover:text-neutral-700 hover:underline">
          View past requests
        </Link>
        <span>·</span>
        <Link href="/supply-chain" className="text-neutral-500 hover:text-neutral-700 hover:underline">
          Manage suppliers
        </Link>
      </footer>
      )}

      {/* RFQ form: opens when the buyer clicks "Send RFQ" on a supplier row */}
      {rfqForm && (
        <RfqFormModal
          q={rfqForm.q}
          item={rfqForm.item}
          defaultQty={rfqForm.qty}
          qtyStated={rfqForm.stated}
          defaultDate={state?.request?.requiredBy}
          defaultCity={buyer?.city ?? ""}
          defaultPincode={buyer?.pincode ?? ""}
          sending={sendRfq.isPending}
          error={sendRfq.isError ? (sendRfq.error as Error).message : null}
          onClose={() => { sendRfq.reset(); setRfqForm(null); }}
         onSubmit={(v, files) =>
          sendRfq.mutate(
            { lineItemIndex: rfqForm.i, supplierId: rfqForm.q.supplierId as string, offerItem: rfqForm.q.offerItem, ...v },
            {
              onSuccess: async (res) => {
                setRfqForm(null);
                if (files.length === 0) return;
                try {
                  if (!res.rfqId) throw new Error("no RFQ ID was returned");
                  await uploadRfqFiles(res.rfqId, files);
                } catch (err) {
                  window.alert(`RFQ sent, but the files didn't upload: ${(err as Error).message}`);
                }
              },
            }
          )
        }
        />
      )}
    </main>
  );
}

/** Small toggle with a chevron that shows or hides its children.
 *  Starts collapsed so the page stays short, and remembers the buyer's choice in the browser. */
function CollapsibleNews({
  title,
  storageKey,
  children,
}: {
  title: string;
  storageKey: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved !== null) setOpen(saved === "1");
    } catch {
      /* storage unavailable: just use the default */
    }
  }, [storageKey]);

  function toggle() {
    setOpen((o) => {
      const next = !o;
      try {
        localStorage.setItem(storageKey, next ? "1" : "0");
      } catch {
        /* ignore */
      }
      return next;
    });
  }

  return (
    <div>
      <button
        onClick={toggle}
        aria-expanded={open}
        className="flex items-center gap-1.5 text-[11px] font-medium text-neutral-500 transition hover:text-neutral-800"
      >
        <ChevronDown
          size={14}
          className={`transition-transform ${open ? "rotate-180" : ""}`}
          aria-hidden
        />
        {open ? "Hide" : "Show"} {title}
      </button>
      {open && <div className="mt-2">{children}</div>}
    </div>
  );
}

/** Lead time and delivery cost of one supplier in a plan. Lead time is the slowest item. */
function legStats(leg: FulfillmentLeg) {
  return {
    leadTime: Math.max(0, ...leg.quotes.map((q) => q.leadTimeDays)),
    shipping: leg.quotes.reduce((s, q) => s + (q.pricing?.converted.shipping ?? 0), 0),
  };
}

/** Read-only summary of a plan. The system recommends; the buyer decides. */
function PlanCard({
  plan,
  show,
  highlight,
}: {
  plan: FulfillmentPlan;
  /** Formats an amount (in the given source currency) in the buyer's display currency. */
  show: (amount: number, from: string) => string;
  highlight?: boolean;
}) {
  const title =
    plan.type === "partial"
      ? "Partial fulfilment"
      : plan.legs.length === 1
        ? "Single supplier"
        : `Split across ${plan.legs.length} suppliers`;
  const slowest = Math.max(0, ...plan.legs.map((l) => legStats(l).leadTime));

  return (
    <div
      className={`rounded-lg border p-3 ${
        highlight ? "border-green-200 bg-green-50" : "border-neutral-200 bg-white"
      }`}
    >
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-2 text-xs font-semibold text-neutral-900">
          {title}
          {highlight && (
            <span className="rounded-full bg-green-100 px-1.5 py-0.5 text-[10px] font-semibold text-green-700">
              Recommended
            </span>
          )}
        </span>
        <span className="text-xs font-semibold text-neutral-900">
          {show(plan.totalCost, BUYER_CURRENCY)}
        </span>
      </div>
      <p className="mt-1 text-xs text-neutral-500">{plan.rationale}</p>
      {slowest > 0 && (
        <p className="mt-1 text-[11px] text-neutral-500">
          Everything arrives within {slowest} days. The slowest supplier sets the date.
        </p>
      )}

      <div className="mt-2 space-y-2">
        {plan.legs.map((leg, i) => {
          const { leadTime, shipping } = legStats(leg);
          return (
            <div key={i} className="text-xs text-neutral-600">
              <div className="flex items-center justify-between">
                <span className="font-medium text-neutral-800">{leg.supplierName}</span>
                <span>{show(leg.legCost, BUYER_CURRENCY)}</span>
              </div>
              <div className="flex items-center justify-between gap-3 text-[11px] text-neutral-500">
                <span>{leg.lineItems.map((li) => li.item).join(", ")}</span>
                <span className="shrink-0">
                  {leadTime > 0 ? `${leadTime} days` : ""}
                  {shipping > 0 ? ` · ${show(shipping, BUYER_CURRENCY)} shipping` : ""}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {plan.unmatchedItems.length > 0 && (
        <p className="mt-2 text-xs text-amber-700">
          No registered supplier found for: {plan.unmatchedItems.map((li) => li.item).join(", ")}
        </p>
      )}
    </div>
  );
}

const STAGE_STYLE: Record<RfqStage, { label: string; cls: string }> = {
  sent: { label: "RFQ sent", cls: "bg-neutral-100 text-neutral-600" },
  confirmed: { label: "Supplier confirmed", cls: "bg-blue-100 text-blue-700" },
  declined: { label: "Declined", cls: "bg-red-100 text-red-700" },
  expired: { label: "No reply", cls: "bg-amber-100 text-amber-800" },
  paid: { label: "Paid", cls: "bg-green-100 text-green-700" },
  shipped: { label: "Shipped", cls: "bg-green-100 text-green-700" },
  delivered: { label: "Delivered", cls: "bg-green-100 text-green-700" },
  cancelled: { label: "Cancelled", cls: "bg-neutral-100 text-neutral-500" },
};

/** `order` is true for catalog orders, where "confirmed" reads as "Order placed". */
function StageChip({ stage, order }: { stage: RfqStage; order?: boolean }) {
  const s = STAGE_STYLE[stage];
  const label = order && stage === "confirmed" ? "Order placed" : s.label;
  return (
    <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium ${s.cls}`}>
      {label}
    </span>
  );
}

const STEPS: { stage: RfqStage; label: string }[] = [
  { stage: "sent", label: "RFQ sent" },
  { stage: "confirmed", label: "Confirmed" },
  { stage: "paid", label: "Paid" },
  { stage: "shipped", label: "Shipped" },
  { stage: "delivered", label: "Delivered" },
];
const STEP_ORDER: RfqStage[] = ["sent", "confirmed", "paid", "shipped", "delivered"];

/** One supplier's RFQ or catalog order: where it is now. Paying and cancelling happen in RfqQuoteStatus below. */
function SupplierProgress({ r }: { r: RfqResult }) {
  const stage: RfqStage = r.stage ?? "sent";
  const sendFailed = r.status === "failed";
  const closed = stage === "declined" || stage === "expired" || stage === "cancelled";
  const reached = STEP_ORDER.indexOf(stage);
  const isOrder = r.orderType === "catalog";
  // Catalog orders skip the "RFQ sent" step, and "confirmed" reads as "Order placed".
  const steps = (isOrder ? STEPS.filter((s) => s.stage !== "sent") : STEPS).map((s) =>
    isOrder && s.stage === "confirmed" ? { ...s, label: "Order placed" } : s
  );

  return (
    <div className="space-y-2 rounded-lg border border-neutral-200 bg-white p-3 text-xs">
      <div className="flex items-center justify-between gap-3">
        <span className="font-semibold text-neutral-900">
          {r.supplierName}
          {r.referenceNumber && (
            <span className="ml-2 font-normal text-neutral-400">{r.referenceNumber}</span>
          )}
        </span>
        {sendFailed ? (
          <span className="inline-block rounded-full bg-red-100 px-2.5 py-1 text-[11px] font-medium text-red-700">
            Not sent
          </span>
        ) : (
          <StageChip stage={stage} order={isOrder} />
        )}
      </div>

      {sendFailed && (
        <p className="text-[11px] text-red-600">
          {r.error ?? (isOrder ? "This order couldn't be placed." : "This RFQ couldn't be sent.")}
        </p>
      )}

      {!sendFailed && !closed && (
        <ol className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
          {steps.map((s) => {
            const done = reached >= STEP_ORDER.indexOf(s.stage);
            return (
              <li
                key={s.stage}
                className={`flex items-center gap-1 ${done ? "font-medium text-green-700" : "text-neutral-400"}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${done ? "bg-green-600" : "bg-neutral-300"}`} />
                {s.label}
              </li>
            );
          })}
        </ol>
      )}

      {!sendFailed && r.emailed === false && stage === "sent" && (
        <p className="text-[11px] text-amber-700">
          Email not delivered. The supplier will see this RFQ in their dashboard.
        </p>
      )}

      {!sendFailed && stage === "sent" && !isOrder && (
        <p className="text-[11px] text-neutral-500">Waiting for the supplier to confirm price and lead time.</p>
      )}

      {stage === "confirmed" && r.confirmedTotal != null && (
        <div className="rounded-md bg-blue-50 px-3 py-2 text-blue-800">
          {isOrder ? "Order total" : "Confirmed"}:{" "}
          {formatMoney(r.confirmedTotal, r.confirmedCurrency ?? BUYER_CURRENCY)}
          {r.confirmedLeadTimeDays != null && ` · ${r.confirmedLeadTimeDays} days`}
          <span className="block text-[11px] text-blue-700">Use "Pay now" below to complete payment.</span>
        </div>
      )}

      {stage === "paid" && (
        <p className="text-[11px] text-neutral-500">
          Payment received. The supplier has been notified and will ship your items.
        </p>
      )}
      {(stage === "shipped" || stage === "delivered") && (r.carrier || r.trackingNumber) && (
        <p className="text-[11px] text-neutral-500">
          {[r.carrier, r.trackingNumber].filter(Boolean).join(" · ")}
        </p>
      )}
      {(stage === "declined" || stage === "expired") && (
        <p className="text-[11px] text-amber-700">
          {stage === "declined" ? "This supplier declined." : "This supplier hasn't replied."} Request a
          quote from another supplier in the table below.
        </p>
      )}
    </div>
  );
}

function WebReplyCard({
  reply,
  lineItem,
}: {
  reply: WebReply;
  lineItem: { item: string; quantity: number };
}) {
  return (
    <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-3 text-sm text-neutral-700">
      <p className="leading-relaxed">{reply.message}</p>
      {reply.options.length > 0 && (
        <ul className="mt-2 space-y-1.5 border-t border-neutral-200 pt-2 text-xs text-neutral-600">
          {reply.options.map((o) => {
            const leadHref = webRfqHref(lineItem, {
              supplierName: o.supplier,
              contactEmail: o.email,
              sourceUrl: o.url,
            });
            return (
              <li key={o.id} className="flex flex-wrap items-baseline gap-x-1.5">
                <span className="font-semibold text-neutral-800">[{o.id}]</span>
                <a
                  href={safeHref(o.url) ?? "#"}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#EA580C] hover:underline"
                >
                  {o.title}
                </a>
                <span className="text-neutral-400">· {o.supplier}</span>
                <span className="font-medium text-neutral-800">
                  · {o.priceText ?? "price on request"}
                </span>
                {o.tier === "close" && (
                  <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                    close match
                  </span>
                )}
                {o.kind === "lead" && (
                  <a
                    href={leadHref}
                    {...externalLinkProps(leadHref)}
                    className="text-[11px] font-medium text-[#EA580C] hover:underline"
                  >
                    Open supplier site
                  </a>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-2 text-[10px] text-neutral-400">
        Found on the web. Prices are as listed on each store and unverified until the supplier confirms.
      </p>
    </div>
  );
}