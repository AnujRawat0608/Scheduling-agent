"use client";

import { useState, useRef, useEffect, Suspense } from "react";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import Link from "next/link";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { formatMoney } from "../../../lib/format";
import { useFxRates, useDisplayCurrency, convertAmount, DISPLAY_CURRENCIES } from "../../../lib/fxApi";
import { hasProcurerToken, fetchCurrentProcurer, updateProcurerCountry } from "../../../lib/procurerAuthApi";
import { parseBomFile, bomToPromptText } from "../../../lib/bomParser";
import { GlobalRiskOverview } from "../../../components/GlobalRiskOverview";
import { RiskAssessmentBadge } from "../../../components/RiskAssessmentBadge";
import { SupplierBadge } from "../../../components/SupplierBadge";
import { COUNTRIES } from "../../../lib/countries";
import { findApprovalTarget, buildRfqMailHref } from "../../../lib/procurementSourcing";
import { Paperclip, ArrowUp, X, ExternalLink, Check, ChevronDown, AlertTriangle, Calculator } from "lucide-react";
import { AgentActivity } from "../../../components/AgentActivity";
import { RfqQuoteStatus } from "../../../components/RfqQuoteStatus";
import { RiskNewsFeed } from "../../../components/RiskNews";
import { SupplierTrustCell } from "../../../components/SupplierTrustCell";

import {
  createProcurementTask,
  fetchProcurementTask,
  approveProcurementTask,
  rejectProcurementTask,
  type QuoteScore,
  type FulfillmentPlan,
  type RiskAssessment,
} from "../../../lib/procurementApi";

type SourceMode = "plm" | "bom" | "type";
type Priority = "balanced" | "cheapest" | "fastest";
// Which suppliers to search. Sent to the backend as `sourceMode`.
type SearchScope = "registered" | "both" | "web";

type RejectCategory = "price" | "risk" | "lead_time" | "supplier" | "other";
const REJECT_REASONS: { value: RejectCategory; label: string }[] = [
  { value: "price", label: "Price too high" },
  { value: "risk", label: "Route or supply risk" },
  { value: "lead_time", label: "Lead time too long" },
  { value: "supplier", label: "Don't trust this supplier" },
  { value: "other", label: "Other" },
];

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
};

const MAX_FILE_BYTES = 200 * 1024; // 200 KB is plenty for a CSV/TXT BOM (Excel files have their own 5 MB limit)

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
/** Mail link for a supplier found on the web (not registered). Falls back to their page when no email is known. */
/** Link for a supplier found on the web: always the product page the result came from. */
function webRfqHref(
  _item: { item: string; quantity: number },
  q: { supplierName: string; contactEmail?: string; sourceUrl?: string }
): string {
  return q.sourceUrl ?? "#";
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

/** "awaiting_approval" -> "Awaiting approval" (display only) */
function statusLabel(status: string): string {
  const s = status.replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// Date-only strings ("2026-10-12") are parsed as UTC by `new Date()`, which can show the
// previous day in some timezones. Parse them as local dates instead.
function formatDate(value: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString();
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

  const [mode, setMode] = useState<SourceMode>("type");
  const [text, setText] = useState("");
  // `items` is only set for Excel BOMs (shown in the file chip).
  const [attachedFile, setAttachedFile] = useState<{ name: string; content: string; items?: number } | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [useRiskAnalysis, setUseRiskAnalysis] = useState(false);
  const [priority, setPriority] = useState<Priority>("balanced");
  const [scope, setScope] = useState<SearchScope>("registered");
  // Supplier country filter. Empty = worldwide (no filtering).
  const [countries, setCountries] = useState<string[]>([]);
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

  const buyerCountry = buyer?.country?.trim() || "";

  // Guest trial: one free search per search type. Guests can't approve or order.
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

  // The prompt the buyer sent, shown above the results.
  const [submitted, setSubmitted] = useState<SubmittedRequest | null>(null);

  // The country filter that was used for the request being shown (not the one currently in the form).
  const filterCountries = submitted?.countries ?? [];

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

  // Plan the buyer approved in this session (0 = recommended, n = alternativePlans[n - 1]).
  // After a reload this is null and rows fall back to matching the RFQ results by supplier.
  const [approvedPlan, setApprovedPlan] = useState<number | null>(null);

  // Display currency (buyer's choice, remembered in the browser) + live exchange rates
  const { data: fx } = useFxRates();
  const [displayCurrency, setDisplayCurrency] = useDisplayCurrency(BUYER_CURRENCY);

  const create = useMutation({
    mutationFn: createProcurementTask,
    onSuccess: () => {
      setApprovedPlan(null);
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
      const status = query.state.data?.state.status;
      return status === "done" || status === "failed" || status === "rfq_sent" ? false : 2000;
    },
  });

  // NOTE: accepts an optional selectedPlanIndex so per-row "Approve & Order"
  // can target the exact plan that matches that row's supplier, instead of
  // always approving the recommended plan.
  //
  // ⚠️ VERIFY: this assumes selectedPlanIndex 1 → alternativePlans[0],
  // 2 → alternativePlans[1], etc. (a 1-based offset, since 0/undefined means
  // "recommended"). Confirm this matches your backend's /approve handler
  // before relying on it for a real purchase — if your backend instead treats
  // selectedPlanIndex as a direct array index into alternativePlans, every
  // non-recommended approval here would target the wrong plan.
  const approve = useMutation({
    mutationFn: ({ plan }: { plan?: number; source: string }) =>
      approveProcurementTask(activeTaskId as string, plan, displayCurrency),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["procurement", activeTaskId] }),
  });

  // Which exact button was clicked? e.g. "recommended", "alt-0", "row-0-2".
  // null = nothing in flight. Each button compares against its own key, so only the
  // clicked one shows "Approving…" even when several buttons approve the same plan.
  const approvingSource: string | null = approve.isPending
    ? (approve.variables?.source ?? null)
    : null;

  const [rejecting, setRejecting] = useState(false);
  const [rejectCategory, setRejectCategory] = useState<RejectCategory>("price");
  const [rejectNote, setRejectNote] = useState("");

  const reject = useMutation({
    mutationFn: () =>
      rejectProcurementTask(activeTaskId as string, {
        category: rejectCategory,
        note: rejectNote.trim(),
      }),
    onSuccess: () => {
      setRejecting(false);
      setRejectNote("");
      qc.invalidateQueries({ queryKey: ["procurement", activeTaskId] });
    },
  });

  // Blocks a second approval while one is in flight, without greying out the other buttons.
  // Guests can never approve (the server blocks it too).
  function startApprove(plan: number | undefined, source: string) {
    if (approve.isPending || isGuest) return;
    // Remember the choice right away: the backend flips the status to "purchasing" while
    // the request is still running, and polling would otherwise render every row as
    // "Not selected" until the request finishes.
    const previous = approvedPlan;
    setApprovedPlan(plan ?? 0);
    approve.mutate({ plan, source }, { onError: () => setApprovedPlan(previous) });
  }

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

  const canSubmit =
    (mode === "bom" ? Boolean(attachedFile) : Boolean(text.trim())) &&
    !text.includes("[Date]") &&
    !scopeUsed &&
    !(useRiskAnalysis && (isLoadingBuyer || !buyerCountry));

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
      useRisk: useRiskAnalysis,
      fileName: attachedFile?.name,
    };

    // No requester email or country here: the server reads both from the buyer's account.
    // `countries` is the SUPPLIER country filter (empty = worldwide), not the delivery country.
    create.mutate(
      { text: requestText, useRiskAnalysis, priority, sourceMode: scope, countries },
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
    setUseRiskAnalysis(submitted.useRisk);
  }

  /** Clear the form and the results panel. This is the only way (besides sending a new prompt) the results go away.
   *  The country filter is kept on purpose, so a buyer searching one region doesn't have to re-pick it every time. */
  function handleNewRequest() {
    setText("");
    setAttachedFile(null);
    setSubmitted(null);
    setApprovedPlan(null);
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

  /** "1 USD = 96.379 INR" style rate note, or null if the currencies match or a rate is missing. */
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

  // How many of this request's suppliers ship via an elevated or critical route (shown in the banner).
  const affectedSuppliers = new Set(
    (state?.lineItemQuotes ?? [])
      .flatMap((l) => l.topQuotes)
      .filter((q) => isFlagged(riskFor(q.supplierCountry)))
      .map((q) => q.supplierId ?? q.supplierName)
  ).size;

  // Once approved, the task leaves "awaiting_approval" and per-row actions are no longer valid.
  const isLocked = !!state && ["purchasing", "rfq_sent", "done"].includes(state.status);
  const isProcessing = !!state && ["extracting", "sourcing", "comparing"].includes(state.status);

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

  return (
    <main className="min-h-screen w-full bg-slate-100 px-6 pb-16 pt-8">
      {/* Guest trial banner */}
      {isGuest && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#EA580C]/30 bg-[#EA580C]/10 px-4 py-2.5 text-xs text-neutral-800">
          <span>
            {allUsed
              ? "You've used all your free searches. Create a free account to keep going and place orders."
              : `Free trial: one search per type (registered, registered + web, web only). ${usedScopes.length} of 3 used. Sign up to run more and approve orders.`}
          </span>
          <Link href="/procurement/register" className="font-medium text-[#EA580C] hover:underline">
            Create free account
          </Link>
        </div>
      )}

      <GlobalRiskOverview affectedSuppliers={activeTaskId ? affectedSuppliers : undefined} />

      <div className="rounded-xl border border-neutral-200 bg-white p-5 shadow-sm">
        <div className="mb-5 flex items-start justify-between">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">Your team</p>
            <h1 className="mt-1 text-base font-semibold text-neutral-900">New request</h1>
          </div>

          <div className="flex items-center gap-1.5">
            <SourceTab label="From your PLM" disabled />
            <SourceTab label="Paste a BOM" active={mode === "bom"} onClick={() => setMode("bom")} />
            <SourceTab label="Just type it" active={mode === "type"} onClick={() => setMode("type")} />
            <span className="mx-1 h-5 w-px bg-neutral-200" aria-hidden />
            <Link
              href="/tariff"
              className="flex items-center gap-1 text-[11px] font-medium text-neutral-500 transition hover:text-[#EA580C]"
            >
              <Calculator size={12} />
              Tariff Estimator
            </Link>
          </div>
        </div>

        {/* Request options */}
        <div className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-2.5 rounded-lg bg-neutral-50 px-3.5 py-2.5">
          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-neutral-700">
            <input
              type="checkbox"
              checked={useRiskAnalysis}
              onChange={(e) => setUseRiskAnalysis(e.target.checked)}
              className="h-4 w-4 cursor-pointer rounded border-neutral-300 accent-[#EA580C] focus:ring-[#EA580C]"
            />
            Use supply chain risk analysis (beta)
          </label>

          {useRiskAnalysis && (
            <>
              {isLoadingBuyer && <span className="text-[11px] text-neutral-400">Loading your profile…</span>}

              {/* Destination = the country on the buyer's own account. */}
              {buyerCountry && (
                <span className="text-xs text-neutral-600">
                  Delivering to <span className="font-medium text-neutral-900">{buyerCountry}</span>{" "}
                  <span className="text-neutral-400">(from your profile)</span>
                </span>
              )}

              {/* Only for buyers who registered before country was collected. */}
              {needsCountry && (
                <SelectField
                  label="Your country"
                  value=""
                  onChange={(v) => {
                    if (v) saveCountry.mutate(v);
                  }}
                >
                  <option value="">Select country</option>
                  {COUNTRIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </SelectField>
              )}

              <span className="w-full text-[11px] text-neutral-400">
                Based on public news and manually assessed ratings while live data feeds are being connected. May be
                incomplete. Shipments within the same country are not analysed.
              </span>

              {needsCountry && (
                <span className="w-full text-[11px] text-amber-700">
                  {saveCountry.isPending
                    ? "Saving your country…"
                    : "Add your country to use route risk analysis. It is saved to your profile and used as the delivery destination."}
                </span>
              )}
              {saveCountry.isError && (
                <span className="w-full text-[11px] text-red-600">{(saveCountry.error as Error).message}</span>
              )}
            </>
          )}

          <span className="hidden h-5 w-px bg-neutral-200 sm:block" aria-hidden />

          <SelectField label="Prioritise" value={priority} onChange={(v) => setPriority(v as Priority)}>
            <option value="balanced">Balanced</option>
            <option value="cheapest">Cheapest</option>
            <option value="fastest">Fastest</option>
          </SelectField>

          <SelectField
  label="Search"
  value={scope}
  onChange={(v) => {
    const next = v as SearchScope;
    setScope(next);
    // Swap the prompt only if it is empty or still an example.
    if (isExampleText(text)) setText(buildExamplePrompt(next));
  }}
>
  <option value="registered">Registered suppliers{usedScopes.includes("registered") ? " · used" : ""}</option>
  <option value="both">Registered + web{usedScopes.includes("both") ? " · used" : ""}</option>
  <option value="web">Web only{usedScopes.includes("web") ? " · used" : ""}</option>
</SelectField>

          {/* Where the SUPPLIER is based. Nothing selected = worldwide. Works for every Search option. */}
          <CountryMultiSelect value={countries} onChange={setCountries} />

          {(scope !== "registered" || countries.length > 0) && (
            <span className="rounded-md bg-amber-50 px-2 py-1 text-[11px] text-amber-800">
              {scope !== "registered" &&
                "Web results are unverified and slower to load. Confirm prices with the supplier. "}
              {countries.length > 0 && "Suppliers whose country can't be confirmed are hidden."}
            </span>
          )}

          {scopeUsed && !allUsed && !create.isPending && !isProcessing && (
            <span className="rounded-md bg-amber-50 px-2 py-1 text-[11px] text-amber-800">
              You've used this search type. Pick another one, or sign up for unlimited searches.
            </span>
          )}
        </div>

        {mode === "type" && (
          <button
            onClick={() => setText(buildExamplePrompt(scope))}
            className="block w-full rounded-md bg-[#EA580C]/10 p-3.5 text-left transition hover:bg-[#EA580C]/20"
          >
            <p className="text-xs leading-relaxed text-neutral-800">
              Here is the part, the quantity, and the date it has to land.
            </p>
            <span className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-neutral-200 bg-white px-2 py-1 text-[10px] text-neutral-500">
              <Paperclip size={12} />
              example prompt click to use
            </span>
          </button>
        )}

        {mode === "bom" && (
          <div className="rounded-xl border border-dashed border-neutral-300 p-4">
            {attachedFile ? (
              <div className="flex items-center justify-between rounded-lg bg-neutral-50 px-3 py-2">
                <span className="flex items-center gap-2 text-sm text-neutral-700">
                  <Paperclip size={14} />
                  {attachedFile.name}
                  {attachedFile.items ? (
                    <span className="text-xs text-neutral-400">
                      · {attachedFile.items} {attachedFile.items === 1 ? "item" : "items"}
                    </span>
                  ) : null}
                </span>
                <button
                  onClick={() => setAttachedFile(null)}
                  className="text-neutral-400 hover:text-neutral-600"
                  aria-label="Remove file"
                >
                  <X size={14} />
                </button>
              </div>
            ) : (
              <button
                onClick={() => fileInputRef.current?.click()}
                className="flex w-full flex-col items-center gap-1 py-3 text-sm text-neutral-500 hover:text-neutral-700"
              >
                <Paperclip size={18} />
                Attach a BOM file (.xlsx, .csv or .txt)
              </button>
            )}
            {fileError && <p className="mt-2 text-xs text-red-600">{fileError}</p>}
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.csv,.txt"
              onChange={handleFileSelected}
              className="hidden"
            />
          </div>
        )}

        {create.isError && <p className="mt-3 text-sm text-red-600">{(create.error as Error).message}</p>}
        {text.includes("[Date]") && (
          <p className="mt-3 text-xs text-amber-700">Replace [Date] with the date you need the items by.</p>
        )}

        <div className="mt-4 flex items-center gap-2 rounded-lg border border-neutral-200 bg-white px-4 py-2.5">
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) handleSubmit();
            }}
            disabled={allUsed}
            aria-label="Procurement request"
            placeholder={
              allUsed
                ? "Sign up to run another search"
                : mode === "bom"
                  ? "Add any instructions for this BOM…"
                  : "Ask the agent to dispatch to custom sources or add instructions…"
            }
            className="flex-1 bg-transparent text-xs text-neutral-800 outline-none placeholder:text-neutral-400"
          />
          <button
            onClick={handleSubmit}
            disabled={create.isPending || !canSubmit}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#EA580C] text-white transition hover:bg-[#EA580C]/90 disabled:opacity-40"
            aria-label="Send"
          >
            <ArrowUp size={16} />
          </button>
        </div>
      </div>

      {/* Results panel — appears once a request has been sent, updates in place */}
      {activeTaskId && (
        <div className="mt-6 space-y-5 rounded-xl border border-neutral-200 bg-white p-5 shadow-sm">
          {/* The prompt the buyer sent. Stays until they click New request or send a new prompt. */}
          {submitted && (
            <div className="flex items-start justify-between gap-4 rounded-lg bg-neutral-50 px-4 py-3">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">Your request</p>
                {submitted.text && (
                  <p className="mt-1 break-words text-sm text-neutral-900">{submitted.text}</p>
                )}
                <p className="mt-1 text-[11px] text-neutral-500">
                  Prioritise: {submitted.priority} · Search: {submitted.scope}
                  {filterCountries.length > 0 && ` · From: ${filterCountries.join(", ")}`}
                  {submitted.useRisk && " · Risk analysis on"}
                  {submitted.fileName && ` · ${submitted.fileName}`}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-3">
                <button
                  onClick={handleEdit}
                  className="text-[11px] font-medium text-neutral-600 hover:text-neutral-900"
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

          <div className="flex items-start justify-between">
            <div>
              <h2 className="text-sm font-semibold text-neutral-900">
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

            <div className="flex shrink-0 flex-col items-end gap-1.5">
              <a
                href={`/procurement/${activeTaskId}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1 text-[11px] font-medium text-neutral-500 hover:text-neutral-800"
              >
                Open in new tab
                <ExternalLink size={12} />
              </a>

              {/* Display currency: changes how amounts are shown, not how suppliers are ranked */}
              <SelectField label="Show Estimated Total in" value={displayCurrency} onChange={setDisplayCurrency}>
                {DISPLAY_CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </SelectField>
              {displayCurrency !== BUYER_CURRENCY && (
                <p className="max-w-[260px] text-right text-[10px] text-neutral-400">
                  {fx
                    ? `Approximate, converted at rates from ${ratesAsOf}. Suppliers invoice in their own currency.`
                    : "Exchange rates unavailable right now, showing original currencies."}
                </p>
              )}
            </div>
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

          {!isResultError && <AgentActivity status={state?.status} state={state} />}

          {/* Consolidated view — the recommended plan, plus other viable combinations */}
          {state?.recommendedPlan && (
            <div className="space-y-3">
              <h3 className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                Recommended plan
              </h3>
              <PlanCard plan={state.recommendedPlan} show={money} highlight />

              {state.status === "awaiting_approval" && isGuest && (
                <Link
                  href="/procurement/register"
                  className="inline-block rounded-md bg-[#EA580C] px-4 py-2 text-xs font-medium text-white hover:bg-[#EA580C]/90"
                >
                  Sign up to approve this plan
                </Link>
              )}

              {state.status === "awaiting_approval" && !isGuest && (
                <div className="space-y-3">
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => startApprove(undefined, "recommended")}
                      disabled={approvingSource === "recommended" || reject.isPending}
                      className="rounded-md bg-[#EA580C] px-4 py-2 text-xs font-medium text-white transition hover:bg-[#EA580C]/90 disabled:opacity-40"
                    >
                      {approvingSource === "recommended" ? "Approving…" : "Approve this plan"}
                    </button>
                    <button
                      onClick={() => setRejecting((r) => !r)}
                      disabled={approve.isPending || reject.isPending}
                      className="rounded-md border border-neutral-300 px-4 py-2 text-xs font-medium text-neutral-700 transition hover:bg-neutral-50 disabled:opacity-40"
                    >
                      Reject
                    </button>
                    {approve.isError && (
                      <span className="text-xs text-red-600">{(approve.error as Error).message}</span>
                    )}
                  </div>

                  {rejecting && (
                    <div className="space-y-2.5 rounded-lg border border-neutral-200 bg-neutral-50 p-3.5">
                      <p className="text-xs font-medium text-neutral-800">Why are you rejecting this plan?</p>
                      <SelectField
                        label="Reason"
                        value={rejectCategory}
                        onChange={(v) => setRejectCategory(v as RejectCategory)}
                      >
                        {REJECT_REASONS.map((r) => (
                          <option key={r.value} value={r.value}>
                            {r.label}
                          </option>
                        ))}
                      </SelectField>
                      <input
                        value={rejectNote}
                        onChange={(e) => setRejectNote(e.target.value)}
                        placeholder="Add a note (optional)"
                        aria-label="Rejection note"
                        className="h-8 w-full rounded-lg border border-neutral-200 bg-white px-3 text-xs text-neutral-900 outline-none focus:border-[#EA580C] focus:ring-2 focus:ring-[#EA580C]/20"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => reject.mutate()}
                          disabled={reject.isPending}
                          className="rounded-md bg-red-600 px-3 py-1.5 text-[11px] font-medium text-white transition hover:bg-red-700 disabled:opacity-40"
                        >
                          {reject.isPending ? "Rejecting…" : "Confirm reject"}
                        </button>
                        <button
                          onClick={() => setRejecting(false)}
                          disabled={reject.isPending}
                          className="text-[11px] font-medium text-neutral-500 hover:text-neutral-800"
                        >
                          Cancel
                        </button>
                      </div>
                      {reject.isError && (
                        <p className="text-xs text-red-600">{(reject.error as Error).message}</p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {state.alternativePlans && state.alternativePlans.length > 0 && (
                <details className="rounded-lg border border-neutral-200">
                  <summary className="cursor-pointer px-3.5 py-2 text-[11px] font-medium text-neutral-500 hover:text-neutral-700">
                    {state.alternativePlans.length} other viable combination
                    {state.alternativePlans.length === 1 ? "" : "s"}
                  </summary>
                  <div className="space-y-2 border-t border-neutral-100 p-3">
                    {state.alternativePlans.map((plan, i) => (
                      <PlanCard
                        key={i}
                        plan={plan}
                        show={money}
                        onApprove={
                          state.status === "awaiting_approval" && !isGuest
                            ? () => startApprove(i + 1, `alt-${i}`)
                            : undefined
                        }
                        approving={approvingSource === `alt-${i}`}
                      />
                    ))}
                  </div>
                </details>
              )}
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

          {/* Per-item view — each line item's top matching suppliers */}
          {state?.lineItemQuotes && state.lineItemQuotes.length > 0 && (
            <div className="space-y-4">
              <h3 className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                Per-item options
              </h3>
              {state.lineItemQuotes.map((liq, i) => {
                // Web results only exist when the buyer searched the web ("Registered + web" or "Web only").
                const searchMode = state.request?.sourceMode;
                const webEnabled = searchMode === "web" || searchMode === "both";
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

                return (
                  <div key={i} className="space-y-2">
                    <p className="text-xs font-semibold text-neutral-800">
                      {liq.lineItem.item}{" "}
                      <span className="font-normal text-neutral-400">× {liq.lineItem.quantity}</span>
                    </p>

                    {!liq.hasMatch && webQuotes.length === 0 && leads.length === 0 ? (
                      <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                        {isProcessing
                          ? "Finding suppliers for your request."
                          : filterCountries.length > 0
                            ? `No supplier found in ${filterCountries.join(", ")}. Try removing the country filter or adding more countries.`
                            : "No supplier found for this item please try searching using web."}
                      </p>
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
                                  <th className="px-4 py-3 text-left">Supplier</th>
                                  <th className="px-4 py-3 text-right">Unit price</th>
                                  <th className="px-4 py-3 text-center">Lead time</th>
                                  <th className="px-4 py-3 text-right">Estimated total</th>
                                  <th className="px-4 py-3 text-left">AI sourcing notes</th>
                                  <th className="px-4 py-3 text-left">Compliance</th>
                                  <th className="px-4 py-3 text-right">Action</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-neutral-200">
                                {registeredQuotes.map((q: QuoteScore, j: number) => {
                                  const rowKey = `${i}-${q.supplierId ?? q.supplierName}-${j}`;
                                  const isWeb = !!q.source && q.source !== "registered";
                                  const href = isWeb
                                    ? q.sourceUrl
                                    : q.supplierId
                                      ? `/suppliers/${q.supplierId}`
                                      : undefined;
                                  const isViewed = !!q.supplierId && viewed.has(q.supplierId);

                                  // Reuses the real risk data already fetched for this task —
                                  // matched by the supplier's country, not a separate per-row risk system.
                                  const rowRisk = riskFor(q.supplierCountry);

                                  const approvalTarget = findApprovalTarget(
                                    liq.lineItem.item,
                                    q,
                                    state.recommendedPlan,
                                    state.alternativePlans
                                  );

                                  // Plan number this row's button approves:
                                  // 0 = recommended, n = alternativePlans[n - 1].
                                  const planNumber =
                                    approvalTarget && !isWeb
                                      ? approvalTarget.kind === "recommended"
                                        ? 0
                                        : approvalTarget.index + 1
                                      : null;

                                  // Is this the exact quote that was approved? Once the order is placed, the approved plan
                                  // becomes state.recommendedPlan (humanApproval.ts swaps it in), so plan 0 is the approved one.
                                  // While the order is still being placed, trust the click made in this session.
                                  const isApprovedRow =
                                    planNumber !== null &&
                                    (state.status === "purchasing" && approvedPlan !== null
                                      ? planNumber === approvedPlan
                                      : planNumber === 0);

                                  // Small grey line under the total: tax, shipping, and the rate used.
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
                                    const rl = rateLine(q);
                                    if (rl) detailParts.push(rl);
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
                                        {(q as QuoteScore & { offerItem?: string }).offerItem && (
                                          <div className="mt-0.5 text-[11px] font-normal text-neutral-500">
                                            {(q as QuoteScore & { offerItem?: string }).offerItem}
                                          </div>
                                        )}

                                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                          {isWeb ? (
                                            <span
                                              title={`Found on the web. Extraction confidence ${Math.round((q.confidence ?? 0) * 100)}%. Prices are indicative until the supplier confirms.`}
                                              className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800"
                                            >
                                              Found on web · unverified
                                            </span>
                                          ) : (
                                            <SupplierBadge quote={q} />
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

                                      {/* Unit price: always the supplier's own price, plus an approximation */}
                                      <td className="px-4 py-3 text-right font-mono text-xs text-neutral-700">
                                        <div>{formatMoney(q.unitPrice, q.currency)}</div>
                                        {approx && <div className="text-[10px] text-neutral-400">≈ {approx}</div>}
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

                                      {/* Estimated total, in the display currency ("—" if it couldn't be priced) */}
                                      <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-neutral-900">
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
                                        <SupplierTrustCell supplierId={q.supplierId} isWeb={isWeb} />
                                      </td>

                                      {/* Action: approve the exact plan that uses this supplier for
                                          this item (when one exists), otherwise trigger an RFQ.
                                          Guests only see a sign-up link for registered suppliers. */}
                                      <td className="px-4 py-3 text-right">
                                        <div className="flex flex-col items-end gap-1.5">
                                          {isGuest && !isWeb ? (
                                            <Link
                                              href="/procurement/register"
                                              className="inline-block whitespace-nowrap rounded-md border border-[#EA580C] px-3 py-1.5 text-[11px] font-medium text-[#EA580C] transition hover:bg-[#EA580C]/10"
                                            >
                                              Sign up to order
                                            </Link>
                                          ) : isWeb ? (
                                            <a
  href={webRfqHref(liq.lineItem, q)}
  {...externalLinkProps(webRfqHref(liq.lineItem, q))}
  className="inline-block whitespace-nowrap rounded-md border border-[#EA580C] px-3 py-1.5 text-[11px] font-medium text-[#EA580C] transition hover:bg-[#EA580C]/10"
>
  Open supplier site
</a>
                                          ) : planNumber !== null && state.status === "awaiting_approval" ? (
                                            <button
                                              onClick={() =>
                                                startApprove(
                                                  planNumber === 0 ? undefined : planNumber,
                                                  `row-${i}-${j}`
                                                )
                                              }
                                              disabled={approvingSource === `row-${i}-${j}`}
                                              className="whitespace-nowrap rounded-md bg-[#EA580C] px-3 py-1.5 text-[11px] font-medium text-white transition hover:bg-[#EA580C]/90 disabled:opacity-40"
                                            >
                                              {approvingSource === `row-${i}-${j}` ? "Approving…" : "Approve & Order"}
                                            </button>
                                          ) : isLocked ? (
                                            isApprovedRow ? (
                                              state.status === "purchasing" || approve.isPending ? (
                                                <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-md bg-[#EA580C]/10 px-3 py-1.5 text-[11px] font-medium text-[#EA580C]">
                                                  Placing order…
                                                </span>
                                              ) : (
                                                <>
                                                  <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-md bg-green-100 px-3 py-1.5 text-[11px] font-medium text-green-700">
                                                    <Check size={12} strokeWidth={3} />
                                                    Approved
                                                  </span>
                                                  <a
                                                    href={buildRfqMailHref(liq.lineItem, q)}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="inline-block whitespace-nowrap rounded-md border border-[#EA580C] px-3 py-1.5 text-[11px] font-medium text-[#EA580C] transition hover:bg-[#EA580C]/10"
                                                  >
                                                    Trigger Auto-RFQ
                                                  </a>
                                                </>
                                              )
                                            ) : (
                                              <button
                                                onClick={() =>
                                                  startApprove(
                                                    planNumber === 0 ? undefined : (planNumber ?? undefined),
                                                    `row-${i}-${j}`
                                                  )
                                                }
                                                disabled={
                                                  planNumber === null || approvingSource === `row-${i}-${j}`
                                                }
                                                title={
                                                  planNumber === null
                                                    ? "This quote isn't part of any fulfilment plan"
                                                    : undefined
                                                }
                                                className="whitespace-nowrap rounded-md border border-[#EA580C] px-3 py-1.5 text-[11px] font-medium text-[#EA580C] transition hover:bg-[#EA580C]/10 disabled:opacity-40"
                                              >
                                                {approvingSource === `row-${i}-${j}` ? "Selecting…" : "Select"}
                                              </button>
                                            )
                                          ) : (
                                            <a
                                              href={buildRfqMailHref(liq.lineItem, q)}
                                              target="_blank"
                                              rel="noopener noreferrer"
                                              className="inline-block whitespace-nowrap rounded-md border border-[#EA580C] px-3 py-1.5 text-[11px] font-medium text-[#EA580C] transition hover:bg-[#EA580C]/10"
                                            >
                                              Trigger Auto-RFQ
                                            </a>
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
                                              {isWeb ? "View source" : isViewed ? "Viewed" : "View supplier"}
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
                                  <th className="px-4 py-3 text-left">Supplier</th>
                                  <th className="px-4 py-3 text-left">Product</th>
                                  <th className="px-4 py-3 text-right">Price</th>
                                  <th className="px-4 py-3 text-right">Action</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-neutral-200">
                                {webQuotes.map((q, j) => {
                                  const approx = unitApprox(q);
                                  const outOfStock = !!q.flags?.includes("out_of_stock");
                                  const flagged = (q.flags ?? []).some((f) => f !== "out_of_stock");

                                  return (
                                    <tr
                                      key={`web-${i}-${q.sourceUrl ?? q.supplierName}-${j}`}
                                      className={`hover:bg-slate-50 ${outOfStock ? "opacity-70" : ""}`}
                                    >
                                      <td className="px-4 py-3 font-medium">
                                        {q.sourceUrl ? (
                                          <a
                                            href={q.sourceUrl}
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

                                      <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-neutral-900">
                                        <div>{formatMoney(q.unitPrice, q.currency)}</div>
                                        {approx && (
                                          <div className="text-[10px] font-normal text-neutral-400">≈ {approx}</div>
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
                                      href={l.sourceUrl}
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

          {isLocked && approve.isError && (
            <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-800">
              {(approve.error as Error).message}
            </div>
          )}

          {state?.status === "rfq_sent" && state.rfqResults && state.rfqResults.length > 0 && (
            <div className="space-y-1 rounded-md border border-green-200 bg-green-50 p-4 text-sm text-green-800">
              <p className="font-medium">
                RFQ sent to {state.rfqResults.map((r) => r.supplierName).join(", ")}. Waiting for supplier
                replies. No order is final until a supplier confirms.
              </p>
              <RfqQuoteStatus taskId={activeTaskId} results={state.rfqResults} />
            </div>
          )}

          {state?.status === "failed" && (
            <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-800">
              {state.failureReason ?? "This request couldn't be completed."}
            </div>
          )}
        </div>
      )}

      {/* General risk news: shown whenever the lane-specific news above is not (no request yet,
          risk analysis off, domestic lane, or no chokepoints found). Collapsible. */}
      {!showLaneNews && (
        <div className="mt-6 rounded-xl border border-neutral-200 bg-white px-5 py-3 shadow-sm">
          <CollapsibleNews title="latest supply chain risk news" storageKey="news-general-open">
            <RiskNewsFeed title="Latest supply chain risk news" limit={6} collapsible />
          </CollapsibleNews>
        </div>
      )}

      <footer className="mt-6 flex items-center justify-center gap-1 text-xs text-neutral-400">
        <span>Sourced against your supply chain catalog</span>
        <span>·</span>
        <Link href="/procurement" className="text-neutral-500 hover:text-neutral-700 hover:underline">
          View past requests
        </Link>
        <span>·</span>
        <Link href="/supply-chain" className="text-neutral-500 hover:text-neutral-700 hover:underline">
          Manage suppliers
        </Link>
      </footer>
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

function PlanCard({
  plan,
  show,
  highlight,
  onApprove,
  approving,
}: {
  plan: FulfillmentPlan;
  /** Formats an amount (in the given source currency) in the buyer's display currency. */
  show: (amount: number, from: string) => string;
  highlight?: boolean;
  /** When provided, shows an "Approve this plan" button for an alternative plan. */
  onApprove?: () => void;
  /** True only while THIS plan is the one being approved (drives the "Approving…" label). */
  approving?: boolean;
}) {
  const title =
    plan.type === "partial"
      ? "Partial fulfilment"
      : plan.legs.length === 1
        ? "Single Supplier"
        : `Split across ${plan.legs.length} suppliers`;

  return (
    <div
      className={`rounded-lg border p-3 ${
        highlight ? "border-green-200 bg-green-50" : "border-neutral-200 bg-white"
      }`}
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-neutral-900">{title}</span>
        <span className="text-xs font-semibold text-neutral-900">
          {show(plan.totalCost, BUYER_CURRENCY)}
        </span>
      </div>
      <p className="mt-1 text-xs text-neutral-500">{plan.rationale}</p>
      <div className="mt-2 space-y-1">
        {plan.legs.map((leg, i) => (
          <div key={i} className="flex items-center justify-between text-xs text-neutral-600">
            <span>
              {leg.supplierName} — {leg.lineItems.map((li) => li.item).join(", ")}
            </span>
            <span>{show(leg.legCost, BUYER_CURRENCY)}</span>
          </div>
        ))}
      </div>
      {plan.unmatchedItems.length > 0 && (
        <p className="mt-2 text-xs text-amber-700">
          No registered supplier found for: {plan.unmatchedItems.map((li) => li.item).join(", ")}
        </p>
      )}
      {onApprove && (
        <button
          onClick={onApprove}
          disabled={approving}
          className="mt-3 rounded-md border border-[#EA580C] px-3 py-1.5 text-[11px] font-medium text-[#EA580C] transition hover:bg-[#EA580C]/10 disabled:opacity-40"
        >
          {approving ? "Approving…" : "Approve this plan instead"}
        </button>
      )}
    </div>
  );
}

function SourceTab({
  label,
  active,
  disabled,
  onClick,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={disabled ? "Not connected yet" : undefined}
      className={`rounded-md border bg-white px-3 py-1.5 text-[11px] font-medium transition ${
        active
          ? "border-[#EA580C] text-[#EA580C]"
          : disabled
            ? "cursor-not-allowed border-neutral-200 text-neutral-300"
            : "border-neutral-200 text-neutral-800 hover:border-neutral-300"
      }`}
    >
      {label}
    </button>
  );
}

/** Multi-select for the supplier's country. Nothing selected = worldwide. */
function CountryMultiSelect({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // Start each opening with an empty search box.
  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  const toggle = (c: string) => onChange(value.includes(c) ? value.filter((x) => x !== c) : [...value, c]);

  const q = query.trim().toLowerCase();
  const options = q
    ? COUNTRIES.filter((c) => c.toLowerCase().includes(q))
    : [...value, ...COUNTRIES.filter((c) => !value.includes(c))]; // selected ones first

  const label = value.length === 0 ? "Worldwide" : value.length <= 2 ? value.join(", ") : `${value.length} countries`;

  return (
    <div ref={ref} className="relative flex items-center gap-2 text-xs font-medium text-neutral-600">
      Supplier from
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="relative flex h-8 min-w-[130px] max-w-[220px] cursor-pointer items-center rounded-lg border border-neutral-200 bg-white pl-3 pr-8 text-left text-xs font-medium text-neutral-900 shadow-sm outline-none transition hover:border-neutral-300 focus:border-[#EA580C] focus:ring-2 focus:ring-[#EA580C]/20"
      >
        <span className="truncate">{label}</span>
        <ChevronDown size={14} className="absolute right-2.5 text-neutral-400" aria-hidden />
      </button>

      {open && (
        <div className="absolute left-0 top-10 z-20 w-64 rounded-lg border border-neutral-200 bg-white p-2 shadow-lg">
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search countries…"
            aria-label="Search countries"
            className="mb-2 h-8 w-full rounded-md border border-neutral-200 px-2 text-xs text-neutral-900 outline-none focus:border-[#EA580C]"
          />
          <ul className="max-h-56 overflow-y-auto" role="listbox" aria-multiselectable>
            {options.map((c) => (
              <li key={c}>
                <label className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-xs text-neutral-800 hover:bg-neutral-50">
                  <input
                    type="checkbox"
                    checked={value.includes(c)}
                    onChange={() => toggle(c)}
                    className="h-3.5 w-3.5 cursor-pointer accent-[#EA580C]"
                  />
                  {c}
                </label>
              </li>
            ))}
            {options.length === 0 && <li className="px-2 py-1.5 text-xs text-neutral-400">No match</li>}
          </ul>
          <div className="mt-2 flex items-center justify-between border-t border-neutral-100 pt-2 text-[11px]">
            <span className="text-neutral-400">{value.length === 0 ? "Worldwide" : `${value.length} selected`}</span>
            <button
              type="button"
              onClick={() => onChange([])}
              disabled={value.length === 0}
              className="font-medium text-neutral-500 hover:text-neutral-800 disabled:opacity-40"
            >
              Clear
            </button>
          </div>
        </div>
      )}
    </div>
  );
}