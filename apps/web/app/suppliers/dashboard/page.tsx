"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { formatMoney } from "../../../lib/format";
import { ThemeToggle } from "../../../components/ThemeToggle";
import { fetchMyOffers, hasPartNumber } from "../../../lib/supplyChainApi";
import {
  AlertCircle,
  ArrowUpRight,
  Bell,
  Building2,
  CalendarDays,
  Check,
  CheckCircle2,
  CircleHelp,
  Clock3,
  ExternalLink,
  FileCheck2,
  FileText,
  Layers3,
  LogOut,
  Menu,
  Package,
  Pencil,
  Plus,
  Search,
  Send,
  ShieldCheck,
  ShoppingCart,
  UploadCloud,
  X,
  Zap,
  type LucideIcon,
} from "lucide-react";
import {
  declineSupplierOrder,
  fetchMySupplierOrders,
  startShipping,
  type SupplierOrder,
} from "../../../lib/supplierOrdersApi";
import { authHeaders, fetchCurrentSupplier, logoutSupplier } from "../../../lib/supplierAuthApi";
import {
  fetchSupplierProfile,
  updateMyProfile,
  type SupplierProfile,
  type SupplierProduct,
} from "../../../lib/supplierProfileApi";

/* -------------------------------------------------------------------------- */
/*  Constants                                                                 */
/* -------------------------------------------------------------------------- */

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001/api";

const inputClass =
  "w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 hover:border-slate-300 focus:border-blue-600 focus:bg-white focus:ring-2 focus:ring-blue-600/15 disabled:cursor-not-allowed disabled:text-slate-500 disabled:hover:border-slate-200";

const btnSecondary =
  "inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-white";

const btnPrimary =
  "inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-blue-600";

const btnDark =
  "inline-flex items-center gap-2 rounded-lg bg-slate-950 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500/40";

const cardShadow = "shadow-[0_1px_2px_rgba(15,23,42,0.03)]";
const eyebrow = "text-[10px] font-semibold uppercase tracking-[0.13em] text-slate-400";

const BUSINESS_TYPES = [
  "Manufacturer",
  "Manufacturer / Supplier",
  "Trading company",
  "Distributor / Wholesaler",
  "Service provider",
];

const CERT_SLOTS = [
  { id: "iso9001", label: "ISO 9001 certificate", short: "ISO 9001" },
  { id: "tradeLicense", label: "Trade license", short: "Trade license" },
  { id: "insurance", label: "Insurance (COI)", short: "Insurance" },
] as const;

const MAX_CERT_BYTES = 5 * 1024 * 1024;

type View = "overview" | "catalog" | "profile";
const VIEWS: View[] = ["overview", "catalog", "profile"];

type SavedCert = { id: string; fileName: string; uploadedAt: string };

type RfqLite = {
  id: string;
  referenceNumber: string;
  requesterName: string;
  currency: string | null;
  lineItems: { productName: string; quantity: number; unitPrice?: number | null }[];
  status: string; // "sent" | "quoted" | "revision_requested" | "accepted"
  dueDate: string | null;
  createdAt: string;
};

type DashboardStats = {
  openRfqs: number | null;
  awaitingQuote: number | null;
  /** Sent, and the reply-by date has passed. Matches the "Overdue" tab on the RFQ page. */
  overdue: number | null;
  activeOrders: number | null;
  /** `undefined` = still loading, `[]` = none. */
  quoteActivity?: { month: string; count: number }[];
};

/**
 * Open RFQs      → every RFQ the buyer hasn't accepted yet ("sent" or "quoted")
 * Awaiting quote → status "sent": the buyer is waiting for you
 * Quote activity → RFQs received per calendar month, last 7 months
 */
/** Same rule as the RFQ page: overdue = reply-by date is before today. */
function isPast(date: string | null): boolean {
  if (!date) return false;
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return d.getTime() < today.getTime();
}

function buildRfqStats(rfqs: RfqLite[]): Pick<DashboardStats, "openRfqs" | "awaitingQuote" | "overdue" | "quoteActivity"> {
  const now = new Date();
  const months = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - 6 + i, 1);
    return {
      key: `${d.getFullYear()}-${d.getMonth()}`,
      month: d.toLocaleDateString(undefined, { month: "short" }),
      count: 0,
    };
  });
  rfqs.forEach((r) => {
    const d = new Date(r.createdAt);
    const m = months.find((x) => x.key === `${d.getFullYear()}-${d.getMonth()}`);
    if (m) m.count += 1;
  });
  return {
    openRfqs: rfqs.filter((r) => r.status !== "accepted").length,
    // "sent" RFQs split by reply-by date, same as the Awaiting quote / Overdue tabs on /suppliers/rfqs
    awaitingQuote: rfqs.filter((r) => r.status === "sent" && !isPast(r.dueDate)).length,
    overdue: rfqs.filter((r) => r.status === "sent" && isPast(r.dueDate)).length,
    quoteActivity: months.some((m) => m.count > 0) ? months.map(({ month, count }) => ({ month, count })) : [],
  };
}

/* -------------------------------------------------------------------------- */
/*  Small building blocks                                                     */
/* -------------------------------------------------------------------------- */

function Field({
  label,
  hint,
  children,
  span2,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
  span2?: boolean;
}) {
  return (
    <label className={`block space-y-1.5 ${span2 ? "sm:col-span-2" : ""}`}>
      <span className="block text-xs font-semibold text-slate-600">{label}</span>
      {children}
      {hint && <span className="block text-xs text-slate-400">{hint}</span>}
    </label>
  );
}

function Card({
  icon: Icon,
  title,
  description,
  action,
  children,
  flush,
  className = "",
}: {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  flush?: boolean;
  className?: string;
}) {
  return (
    <section className={`overflow-hidden rounded-xl border border-slate-200 bg-white ${cardShadow} ${className}`}>
      <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
        <div className="flex items-center gap-3">
          {Icon && (
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
              <Icon className="size-4" />
            </span>
          )}
          <div>
            <h2 className="text-sm font-bold text-slate-900">{title}</h2>
            {description && <p className="mt-0.5 text-xs text-slate-500">{description}</p>}
          </div>
        </div>
        {action}
      </header>
      <div className={flush ? "" : "space-y-5 p-5 sm:p-6"}>{children}</div>
    </section>
  );
}

function MetricCard({
  icon: Icon,
  label,
  value,
  note,
  accent,
  href,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  note: string;
  accent: string;
  href?: string;
  onClick?: () => void;
}) {
  const cls = `group block min-h-[142px] w-full rounded-xl border border-slate-200 bg-white p-5 text-left ${cardShadow} transition duration-200 hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40`;
  const body = (
    <>
      <div className="flex items-start justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-[0.13em] text-slate-500">{label}</span>
        <span className={`rounded-lg p-2 ${accent}`}>
          <Icon className="size-4" aria-hidden="true" />
        </span>
      </div>
      <div
        className={`mt-4 font-mono text-2xl font-bold tracking-tight ${value === "—" ? "text-slate-300" : "text-slate-900"}`}
      >
        {value}
      </div>
      <div className="mt-2 flex items-center gap-1.5 text-xs text-slate-500">
        {note}
        <ArrowUpRight className="size-3.5 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true" />
      </div>
    </>
  );
  return href ? (
    <Link href={href} className={cls}>
      {body}
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={cls}>
      {body}
    </button>
  );
}

function fmtUploadDate(value: string): string {
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function fmtActivityDate(value: string): string {
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleDateString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

function CertificateDropzone({
  label,
  file,
  saved,
  error,
  onSelect,
  onClear,
}: {
  label: string;
  file: File | null;
  saved: SavedCert | null;
  error: string | null;
  onSelect: (file: File | null) => void;
  onClear: () => void;
}) {
  return (
    <div>
      <label
        className={`group relative flex h-32 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed px-3 text-center transition focus-within:ring-2 focus-within:ring-blue-500/30 ${
          error
            ? "border-red-300 bg-red-50/50"
            : file
            ? "border-amber-300 bg-amber-50/40"
            : saved
            ? "border-emerald-300 bg-emerald-50/40"
            : "border-slate-300 bg-slate-50/60 hover:border-blue-600 hover:bg-blue-50/50"
        }`}
      >
        <input
          type="file"
          accept=".pdf,.jpg,.jpeg,application/pdf,image/jpeg"
          className="sr-only"
          onChange={(e) => {
            onSelect(e.target.files?.[0] ?? null);
            e.target.value = "";
          }}
        />
        {file ? (
          <>
            <FileText size={22} className="text-amber-600" />
            <span className="max-w-full truncate text-xs font-semibold text-slate-800">{file.name}</span>
            <span className="text-[11px] text-slate-500">
              {(file.size / 1024).toFixed(0)} KB · not saved yet · click to replace
            </span>
          </>
        ) : saved ? (
          <>
            <FileText size={22} className="text-emerald-600" />
            <span className="max-w-full truncate text-xs font-semibold text-slate-800">{saved.fileName}</span>
            <span className="text-[11px] text-slate-500">
              Uploaded {fmtUploadDate(saved.uploadedAt)} · Supplier-declared · click to replace
            </span>
          </>
        ) : (
          <>
            <UploadCloud size={22} className="text-slate-400 transition group-hover:text-blue-600" />
            <span className="text-xs font-semibold text-slate-800">{label}</span>
            <span className="text-[11px] text-slate-400">PDF or JPG, max 5 MB</span>
          </>
        )}
      </label>
      {file && (
        <button
          type="button"
          onClick={onClear}
          className="mt-1.5 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-red-600"
        >
          <X size={12} />
          Remove
        </button>
      )}
      {error && <p className="mt-1.5 text-xs text-red-600">{error}</p>}
    </div>
  );
}

function QuoteActivity({ data }: { data?: { month: string; count: number }[] }) {
  const total = data?.reduce((s, d) => s + d.count, 0) ?? 0;
  const max = Math.max(1, ...(data?.map((d) => d.count) ?? [1]));
  return (
    <Card icon={FileText} title="Quote activity" description="Requests received, last 7 months">
      {data === undefined ? (
        <div className="h-48 animate-pulse rounded-xl bg-slate-100" role="status" aria-label="Loading quote activity" />
      ) : data.length > 0 ? (
        <>
          <p className="font-mono text-3xl font-bold tracking-tight text-slate-900">
            {total}
            <span className="ml-2 font-sans text-sm font-normal text-slate-500">requests received</span>
          </p>
          <div className="flex h-40 items-end gap-3" role="img" aria-label="Requests received per month">
            {data.map((d, i) => (
              <div key={d.month} className="flex flex-1 flex-col items-center gap-2">
                <div className="flex h-32 w-full items-end rounded-lg bg-slate-50">
                  <div
                    className={`w-full rounded-lg ${i === data.length - 1 ? "bg-blue-600" : "bg-blue-600/35"}`}
                    style={{ height: `${Math.max(6, (d.count / max) * 100)}%` }}
                    title={`${d.month}: ${d.count}`}
                  />
                </div>
                <span className="text-[11px] text-slate-500">{d.month}</span>
              </div>
            ))}
          </div>
        </>
      ) : (
        <p className="py-8 text-center text-sm text-slate-500">
          Your monthly request volume will show here once buyers start sending RFQs.
        </p>
      )}
    </Card>
  );
}

/* -------------------------------------------------------------------------- */
/*  Open orders table: RFQs that need a quote + orders that need action       */
/* -------------------------------------------------------------------------- */

type QueueStatus = "Action required" | "Ready to ship" | "Shipped" | "Awaiting payment";

type QueueRow = {
  key: string;
  kind: "rfq" | "order";
  id: string;
  ref: string;
  sub: string;
  summary: string;
  status: QueueStatus;
  flag?: { text: string; tone: "rose" | "amber" };
  value: string;
  dateLabel: string;
  dateSub: string;
  group: number;
  t: number;
};

const QUEUE_FILTERS = ["All", "Action required", "Ready to ship", "Shipped", "Awaiting payment"] as const;
const PAGE_STEP = 8;

const PILL: Record<QueueStatus, string> = {
  "Action required": "border-rose-200 bg-rose-50 text-rose-700",
  "Ready to ship": "border-blue-200 bg-blue-50 text-blue-700",
  Shipped: "border-emerald-200 bg-emerald-50 text-emerald-700",
  "Awaiting payment": "border-amber-200 bg-amber-50 text-amber-700",
};

const btnRowPrimary =
  "inline-flex h-8 items-center gap-1.5 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white transition hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 disabled:opacity-50";
const btnRowOutline =
  "inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 disabled:cursor-not-allowed disabled:opacity-50";

function fmtDay(value: string | null): string {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

function rfqNeed(r: RfqLite): "revision" | "awaiting" | "overdue" | null {
  if (r.status === "revision_requested") return "revision";
  if (r.status !== "sent") return null;
  return isPast(r.dueDate) ? "overdue" : "awaiting";
}

function OpenOrdersTable({
  rfqs,
  orders,
  ordersFailed,
}: {
  rfqs: RfqLite[] | null;
  orders: SupplierOrder[] | null;
  ordersFailed: boolean;
}) {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<(typeof QUEUE_FILTERS)[number]>("All");
  const [search, setSearch] = useState("");
  const [shown, setShown] = useState(PAGE_STEP);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loading = rfqs === null || (orders === null && !ordersFailed);

  const rows = useMemo(() => {
    const out: QueueRow[] = [];

    (rfqs ?? []).forEach((r) => {
      const need = rfqNeed(r);
      if (!need) return; // quoted / accepted RFQs are waiting on the buyer, not on you
      const items = r.lineItems ?? [];
      const priced = items.length > 0 && items.every((li) => typeof li.unitPrice === "number");
      const total = priced ? items.reduce((sum, li) => sum + (li.unitPrice as number) * li.quantity, 0) : null;
      const due = r.dueDate ? new Date(r.dueDate).getTime() : NaN;
      out.push({
        key: `rfq-${r.id}`,
        kind: "rfq",
        id: r.id,
        ref: r.referenceNumber,
        sub: `RFQ · ${r.requesterName}`,
        summary: items.map((li) => `${li.quantity} × ${li.productName}`).join(", ") || "No items",
        status: "Action required",
        flag:
          need === "overdue"
            ? { text: "Overdue", tone: "rose" }
            : need === "revision"
            ? { text: "Revision requested", tone: "amber" }
            : undefined,
        value: total !== null ? formatMoney(total, r.currency ?? "INR") : "—",
        dateLabel: `Reply by ${fmtDay(r.dueDate)}`,
        dateSub: `Received ${fmtDay(r.createdAt)}`,
        group: 0,
        t: need === "revision" ? -1 : Number.isNaN(due) ? Number.MAX_SAFE_INTEGER : due,
      });
    });

    (orders ?? []).forEach((o) => {
      const status: QueueStatus | null =
        o.status === "pending"
          ? "Awaiting payment"
          : o.status === "confirmed"
          ? "Ready to ship"
          : o.status === "shipped"
          ? "Shipped"
          : null;
      if (!status) return; // delivered / cancelled are done
      out.push({
        key: `order-${o.id}`,
        kind: "order",
        id: o.id,
        ref: `#${o.id.replace(/-/g, "").slice(0, 8).toUpperCase()}`,
        sub: `Order · ${o.requesterName}`,
        summary: o.items.map((i) => `${i.quantity} × ${i.itemName}`).join(", "),
        status,
        value: o.total !== null ? formatMoney(Number(o.total), o.currency) : "—",
        dateLabel: `Placed ${fmtDay(o.createdAt)}`,
        dateSub: status === "Awaiting payment" ? "Waiting for the buyer" : status === "Shipped" ? "On its way" : "Paid, ready to ship",
        group: status === "Ready to ship" ? 1 : status === "Awaiting payment" ? 2 : 3,
        t: -new Date(o.createdAt).getTime(),
      });
    });

    return out.sort((a, b) => a.group - b.group || a.t - b.t);
  }, [rfqs, orders]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { All: rows.length };
    rows.forEach((r) => {
      c[r.status] = (c[r.status] ?? 0) + 1;
    });
    return c;
  }, [rows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter(
      (r) =>
        (filter === "All" || r.status === filter) &&
        (!q || `${r.ref} ${r.sub} ${r.summary}`.toLowerCase().includes(q))
    );
  }, [rows, filter, search]);

  const visible = filtered.slice(0, shown);

  async function act(row: QueueRow, kind: "decline" | "ship") {
    const message =
      kind === "decline"
        ? `Decline order ${row.ref}? The reserved stock goes back to your catalog.`
        : `Mark order ${row.ref} as shipped? The buyer will be notified by email.`;
    if (!window.confirm(message)) return;
    setBusy(row.key);
    setActionError(null);
    setNotice(null);
    try {
      if (kind === "decline") await declineSupplierOrder(row.id);
      else await startShipping(row.id);
      await queryClient.invalidateQueries({ queryKey: ["supplier-orders-mine"] });
      setNotice(kind === "decline" ? `Order ${row.ref} declined.` : `Order ${row.ref} marked as shipped.`);
    } catch (err) {
      setActionError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card
      title="Open orders"
      description={loading ? "Loading…" : `${filtered.length} ${filtered.length === 1 ? "item" : "items"} matching your view`}
      flush
    >
      <div className="flex flex-col gap-3 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex max-w-full gap-1 overflow-x-auto pb-0.5" role="tablist" aria-label="Filter open orders">
          {QUEUE_FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              role="tab"
              aria-selected={filter === f}
              onClick={() => {
                setFilter(f);
                setShown(PAGE_STEP);
              }}
              className={`whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                filter === f ? "bg-slate-950 text-white" : "text-slate-500 hover:bg-slate-100 hover:text-slate-800"
              }`}
            >
              {f}
              <span className="ml-1.5 tabular-nums opacity-60">{counts[f] ?? 0}</span>
            </button>
          ))}
        </div>
        <div className="relative w-full sm:max-w-[240px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setShown(PAGE_STEP);
            }}
            placeholder="Search RFQ, order or buyer"
            aria-label="Search open orders"
            className={`${inputClass} h-9 pl-9 text-xs`}
          />
        </div>
      </div>

      {(actionError || notice) && (
        <div
          role={actionError ? "alert" : "status"}
          className={`flex items-start gap-2 border-b px-5 py-2.5 text-xs sm:px-6 ${
            actionError ? "border-red-200 bg-red-50 text-red-700" : "border-emerald-200 bg-emerald-50 text-emerald-700"
          }`}
        >
          {actionError ? <AlertCircle size={14} className="mt-0.5 shrink-0" /> : <CheckCircle2 size={14} className="mt-0.5 shrink-0" />}
          <span>{actionError ?? notice}</span>
        </div>
      )}

      {loading ? (
        <div className="space-y-3 p-5" role="status" aria-label="Loading open orders">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex animate-pulse items-center gap-4 border-b border-slate-100 py-4 last:border-0">
              <div className="size-9 rounded-lg bg-slate-100" />
              <div className="flex-1 space-y-2">
                <div className="h-3 w-1/3 rounded bg-slate-100" />
                <div className="h-2 w-2/3 rounded bg-slate-100" />
              </div>
              <div className="h-8 w-20 rounded bg-slate-100" />
            </div>
          ))}
        </div>
      ) : ordersFailed && rows.length === 0 ? (
        <p role="alert" className="px-6 py-10 text-center text-sm text-red-600">
          Couldn&apos;t load your orders. Refresh the page to try again.
        </p>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
          <div className="flex size-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
            <CheckCircle2 className="size-6" />
          </div>
          <h3 className="mt-4 text-sm font-bold text-slate-900">All caught up</h3>
          <p className="mt-1 max-w-xs text-xs leading-relaxed text-slate-500">
            Nothing here needs your attention in this view.
          </p>
          {(filter !== "All" || search) && (
            <button
              type="button"
              onClick={() => {
                setFilter("All");
                setSearch("");
              }}
              className={`${btnRowOutline} mt-5`}
            >
              View everything
            </button>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-left">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50/70">
                <th className={`px-5 py-3 sm:px-6 ${eyebrow}`}>Order</th>
                <th className={`px-3 py-3 ${eyebrow}`}>Status</th>
                <th className={`px-3 py-3 ${eyebrow}`}>Value</th>
                <th className={`px-3 py-3 ${eyebrow}`}>Date</th>
                <th className={`px-5 py-3 text-right sm:px-6 ${eyebrow}`}>Action</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.key} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/70">
                  <td className="px-5 py-4 align-top sm:px-6">
                    <div className="flex items-start gap-3">
                      <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
                        <FileCheck2 className="size-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="font-mono text-xs font-bold text-slate-900">{row.ref}</div>
                        <div className="mt-1 text-[11px] font-medium text-slate-500">{row.sub}</div>
                        <div className="mt-1 max-w-[240px] truncate text-[11px] text-slate-400" title={row.summary}>
                          {row.summary}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-4 align-top">
                    <span
                      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-[11px] font-semibold ${PILL[row.status]}`}
                    >
                      <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
                      {row.status}
                    </span>
                    {row.flag && (
                      <div
                        className={`mt-2 flex items-center gap-1 text-[10px] font-semibold ${
                          row.flag.tone === "rose" ? "text-rose-600" : "text-amber-600"
                        }`}
                      >
                        <Clock3 className="size-3" />
                        {row.flag.text}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-4 align-top font-mono text-xs font-bold text-slate-800">{row.value}</td>
                  <td className="px-3 py-4 align-top">
                    <div className="flex items-center gap-1.5 whitespace-nowrap text-xs font-semibold text-slate-700">
                      <CalendarDays className="size-3.5 text-slate-400" />
                      {row.dateLabel}
                    </div>
                    <div className="mt-1 text-[10px] text-slate-400">{row.dateSub}</div>
                  </td>
                  <td className="px-5 py-4 text-right align-top sm:px-6">
                    {row.kind === "rfq" ? (
                      <Link href={`/suppliers/rfqs?rfq=${row.id}`} className={btnRowPrimary}>
                        {row.flag?.text === "Revision requested" ? "Review request" : "Send quote"}
                        <ArrowUpRight className="size-3.5" />
                      </Link>
                    ) : row.status === "Awaiting payment" ? (
                      <button
                        type="button"
                        onClick={() => act(row, "decline")}
                        disabled={busy === row.key}
                        className={btnRowOutline}
                      >
                        {busy === row.key ? "Declining…" : "Decline order"}
                      </button>
                    ) : row.status === "Ready to ship" ? (
                      <button
                        type="button"
                        onClick={() => act(row, "ship")}
                        disabled={busy === row.key}
                        className={btnRowOutline}
                      >
                        {busy === row.key ? "Updating…" : "Confirm dispatch"}
                        <Send className="size-3.5" />
                      </button>
                    ) : (
                      <Link
                        href="/suppliers/orders"
                        className="inline-flex h-8 items-center gap-1 rounded-lg px-3 text-xs font-semibold text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
                      >
                        View details
                        <ArrowUpRight className="size-3.5" />
                      </Link>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!loading && rows.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3 text-xs sm:px-6">
          {filtered.length > shown ? (
            <button
              type="button"
              onClick={() => setShown((n) => n + PAGE_STEP)}
              className="font-semibold text-blue-600 hover:text-blue-700"
            >
              Show more ({filtered.length - shown} left)
            </button>
          ) : (
            <span className="text-slate-400">Showing all {filtered.length}</span>
          )}
          <span className="flex gap-4">
            <Link href="/suppliers/rfqs" className="font-semibold text-slate-500 hover:text-slate-800">
              All RFQs
            </Link>
            <Link href="/suppliers/orders" className="font-semibold text-slate-500 hover:text-slate-800">
              All orders
            </Link>
          </span>
        </div>
      )}
    </Card>
  );
}

/* -------------------------------------------------------------------------- */
/*  Form state                                                                */
/* -------------------------------------------------------------------------- */

type FormState = {
  businessName: string;
  region: string;
  contactName: string;
  phone: string;
  gstNumber: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  companyOverview: string;
  businessType: string;
  yearEstablished: string;
  totalEmployees: string;
  mainProducts: string;
  certifications: string;
};

function profileToForm(p: SupplierProfile): FormState {
  return {
    businessName: p.businessName ?? "",
    region: p.region ?? "",
    contactName: p.contactName ?? "",
    phone: p.phone ?? "",
    gstNumber: p.gstNumber ?? "",
    address: p.address ?? "",
    city: p.city ?? "",
    state: p.state ?? "",
    pincode: p.pincode ?? "",
    companyOverview: p.companyOverview ?? "",
    businessType: p.businessType ?? "",
    yearEstablished: p.yearEstablished?.toString() ?? "",
    totalEmployees: p.totalEmployees ?? "",
    mainProducts: p.mainProducts ?? "",
    certifications: p.certifications ?? "",
  };
}

function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase())
      .join("") || "?"
  );
}

/* -------------------------------------------------------------------------- */
/*  Page                                                                      */
/* -------------------------------------------------------------------------- */

export default function SupplierDashboardPage() {
  const router = useRouter();

  const [supplier, setSupplier] = useState<SupplierProfile | null>(null);
  const [products, setProducts] = useState<SupplierProduct[]>([]);
  const [form, setForm] = useState<FormState | null>(null);
  const [view, setView] = useState<View>("overview");
  const [menuOpen, setMenuOpen] = useState(false);

  const [rfqStats, setRfqStats] = useState<Omit<DashboardStats, "activeOrders">>({
    openRfqs: null,
    awaitingQuote: null,
    overdue: null,
    quoteActivity: undefined,
  });
  const [recentRfqs, setRecentRfqs] = useState<RfqLite[]>([]);
  const [allRfqs, setAllRfqs] = useState<RfqLite[] | null>(null);

  // Query key shared with the orders page, so React Query reuses one request/cache.
  const { data: ordersData, isError: ordersFailed } = useQuery({
    queryKey: ["supplier-orders-mine"],
    queryFn: fetchMySupplierOrders,
    refetchInterval: 30_000,
    enabled: !!supplier,
  });

    // The supplier's own offers (including drafts), used to count how many have a part number.
  const { data: myOffers } = useQuery({
    queryKey: ["supplier-offers-mine"],
    queryFn: fetchMyOffers,
    enabled: !!supplier,
  });

  const stats: DashboardStats = {
    ...rfqStats,
    activeOrders: ordersData
      ? ordersData.orders.filter((o) => o.status === "confirmed" || o.status === "shipped").length
      : null,
  };

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState(false);

  const [certFiles, setCertFiles] = useState<Record<string, File | null>>({});
  const [certErrors, setCertErrors] = useState<Record<string, string | null>>({});
  const [savedCerts, setSavedCerts] = useState<SavedCert[]>([]);

  /* ------------------------------ data loading ----------------------------- */

  useEffect(() => {
    let cancelled = false;

    async function load() {
      const current = await fetchCurrentSupplier().catch(() => null);
      if (cancelled) return;

      if (!current) {
        router.push("/suppliers/login");
        return;
      }

      setSupplier(current);
      setForm(profileToForm(current));

      try {
        const { products: theirProducts } = await fetchSupplierProfile(current.id);
        if (!cancelled) setProducts(theirProducts);
      } catch {
        // Products are secondary — the rest of the dashboard should still work.
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [router]);

  // Restore the active view from the URL hash (#catalog, #profile)
  useEffect(() => {
    const h = window.location.hash.slice(1) as View;
    if (VIEWS.includes(h)) setView(h);
  }, []);

  // RFQ numbers for the KPI cards, chart and activity feed
  useEffect(() => {
    if (!supplier) return;
    let cancelled = false;
    fetch(`${API_BASE}/rfqs/me`, { headers: { "Content-Type": "application/json", ...authHeaders() } })
      .then((r) => {
        if (!r.ok) throw new Error("Request failed");
        return r.json() as Promise<{ rfqs: RfqLite[] }>;
      })
      .then((d) => {
        if (cancelled) return;
        setRfqStats((prev) => ({ ...prev, ...buildRfqStats(d.rfqs) }));
        setAllRfqs(d.rfqs);
        setRecentRfqs(
          [...d.rfqs].sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt)).slice(0, 4)
        );
      })
      .catch(() => {
        if (!cancelled) {
          setRfqStats((prev) => ({ ...prev, quoteActivity: [] }));
          setAllRfqs((prev) => prev ?? []);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [supplier]);

  // Certificates already stored for this supplier. Fails quietly until the endpoint exists.
  const supplierId = supplier?.id;
  useEffect(() => {
    if (!supplierId) return;
    let cancelled = false;
    fetch(`${API_BASE}/suppliers/me/certificates`, { headers: { ...authHeaders() } })
      .then((r) => {
        if (!r.ok) throw new Error("Request failed");
        return r.json() as Promise<{ certificates: SavedCert[] }>;
      })
      .then((d) => {
        if (!cancelled) setSavedCerts(d.certificates ?? []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [supplierId]);

  /* ----------------------------- derived values ---------------------------- */

  const isDirty = useMemo(() => {
    if (!supplier || !form) return false;
    return JSON.stringify(profileToForm(supplier)) !== JSON.stringify(form);
  }, [supplier, form]);

  const pendingCerts = Object.entries(certFiles).filter(([, f]) => f) as [string, File][];
  const hasChanges = isDirty || pendingCerts.length > 0;

    const partNumbers = useMemo(() => {
    if (!myOffers) return null; // still loading
    const active = myOffers.filter((o) => o.status !== "inactive");
    return { total: active.length, with: active.filter(hasPartNumber).length };
  }, [myOffers]);

   const completeness = useMemo(() => {
    if (!form) return 0;
    const checks = [
      form.businessName,
      form.contactName,
      form.phone,
      form.gstNumber,
      form.address,
      form.city,
      form.state,
      form.pincode,
      form.businessType,
      form.companyOverview,
      form.mainProducts,
      form.certifications,
    ];
    const filled = checks.filter((v) => v.trim() !== "").length + (products.length > 0 ? 1 : 0);
    // Share of products with a part number. Left out while loading or when there are no products.
    const partShare = partNumbers && partNumbers.total > 0 ? partNumbers.with / partNumbers.total : null;
    const denominator = checks.length + 1 + (partShare === null ? 0 : 1);
    return Math.round(((filled + (partShare ?? 0)) / denominator) * 100);
  }, [form, products, partNumbers]);

  const health = useMemo(() => {
    if (!form) return null;
    const detailFields = [
      form.businessName,
      form.region,
      form.gstNumber,
      form.businessType,
      form.contactName,
      form.phone,
      form.address,
      form.city,
      form.state,
      form.pincode,
    ];
    const certIds = new Set<string>([
      ...savedCerts.map((c) => c.id),
      ...Object.entries(certFiles)
        .filter(([, f]) => f)
        .map(([id]) => id),
    ]);
    return {
      details: detailFields.every((v) => v.trim() !== ""),
      catalog: products.length > 0,
      certs: CERT_SLOTS.filter((s) => certIds.has(s.id)).length,
      certIds,
    };
  }, [form, products, certFiles, savedCerts]);

  /* -------------------------------- effects -------------------------------- */

  useEffect(() => {
    if (!saveSuccess) return;
    const t = setTimeout(() => setSaveSuccess(false), 3500);
    return () => clearTimeout(t);
  }, [saveSuccess]);

  useEffect(() => {
    if (!hasChanges) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [hasChanges]);

  /* -------------------------------- handlers ------------------------------- */

  function go(next: View) {
    setView(next);
    setMenuOpen(false);
    window.history.replaceState(null, "", next === "overview" ? window.location.pathname : `#${next}`);
    window.scrollTo({ top: 0 });
  }

  function updateField<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev));
  }

  function handleDiscard() {
    if (!supplier) return;
    setForm(profileToForm(supplier));
    setCertFiles({});
    setCertErrors({});
    setSaveError(null);
  }

  function handleCertSelect(id: string, file: File | null) {
    if (file && file.size > MAX_CERT_BYTES) {
      setCertErrors((prev) => ({ ...prev, [id]: "File is larger than 5 MB." }));
      return;
    }
    setCertErrors((prev) => ({ ...prev, [id]: null }));
    setCertFiles((prev) => ({ ...prev, [id]: file }));
  }

  async function handleSave(e?: React.FormEvent) {
    e?.preventDefault();
    if (!form || !hasChanges) return;

    if (isDirty && (!form.businessName.trim() || !form.region.trim())) {
      setSaveError("Company name and region are required.");
      go("profile");
      return;
    }

    setIsSaving(true);
    setSaveError(null);
    setSaveSuccess(false);

    try {
      if (isDirty) {
        const updated = await updateMyProfile({
          businessName: form.businessName,
          region: form.region,
          contactName: form.contactName || null,
          phone: form.phone || null,
          gstNumber: form.gstNumber || null,
          address: form.address || null,
          city: form.city || null,
          state: form.state || null,
          pincode: form.pincode || null,
          companyOverview: form.companyOverview || null,
          businessType: form.businessType || null,
          yearEstablished: form.yearEstablished ? Number(form.yearEstablished) : null,
          totalEmployees: form.totalEmployees || null,
          mainProducts: form.mainProducts || null,
          certifications: form.certifications || null,
        });
        setSupplier(updated.supplier);
        setForm(profileToForm(updated.supplier));
      }

      if (pendingCerts.length > 0) {
        const fd = new FormData();
        pendingCerts.forEach(([id, file]) => fd.append(id, file));

        const res = await fetch(`${API_BASE}/suppliers/me/certificates`, {
          method: "POST",
          headers: { ...authHeaders() },
          body: fd,
        });
        if (!res.ok) throw new Error((await res.text()) || "Certificate upload failed");

        const data = (await res.json()) as { certificates: SavedCert[] };
        setSavedCerts(data.certificates ?? []);
        setCertFiles({});
      }

      setSaveSuccess(true);
    } catch (err) {
      setSaveError((err as Error).message);
    } finally {
      setIsSaving(false);
    }
  }

  async function handleLogout() {
    await logoutSupplier();
    router.push("/suppliers/login");
  }

  /* -------------------------------- loading -------------------------------- */

  if (isLoading || !form || !supplier || !health) {
    return (
      <main className="min-h-svh bg-slate-50">
        <div className="h-[72px] border-b border-slate-200 bg-white" />
        <div
          className="mx-auto max-w-[1500px] animate-pulse space-y-6 px-4 py-8 sm:px-6 lg:px-8"
          role="status"
          aria-label="Loading your dashboard"
        >
          <div className="h-32 rounded-xl bg-slate-200/70" />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-36 rounded-xl bg-slate-200/70" />
            ))}
          </div>
          <div className="h-72 rounded-xl bg-slate-200/70" />
        </div>
      </main>
    );
  }

  const businessTypeOptions =
    form.businessType && !BUSINESS_TYPES.includes(form.businessType)
      ? [form.businessType, ...BUSINESS_TYPES]
      : BUSINESS_TYPES;

  const displayName = supplier.contactName?.trim() || supplier.businessName;
  const fmt = (n: number | null) => (n == null ? "—" : String(n).padStart(2, "0"));
  const hasActivity = stats.quoteActivity === undefined || stats.quoteActivity.length > 0;
  const strengthLabel = completeness >= 90 ? "Excellent" : completeness >= 60 ? "Good" : "Needs work";
  const location = [supplier.city, supplier.region].filter(Boolean).join(", ");
  const awaiting = (stats.awaitingQuote ?? 0) + (stats.overdue ?? 0);

  const navTab = (active: boolean) =>
    `rounded-md px-3 py-2 text-sm font-medium transition-colors text-left ${
      active ? "bg-slate-100 text-slate-950" : "text-slate-500 hover:bg-slate-50 hover:text-slate-900"
    }`;

  /* --------------------------------- render -------------------------------- */

  return (
    <div className="supplier-dash min-h-svh bg-slate-50 text-slate-900">
      {/* Header: sits directly under the global METIS bar (h-14) */}
      <header className="sticky top-14 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-[72px] max-w-[1500px] items-center gap-4 px-4 sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 lg:hidden"
            aria-label="Toggle navigation"
          >
            <Menu className="size-5" />
          </button>

          <div className="flex min-w-fit items-center gap-2">
            <Layers3 className="size-4 text-slate-400" aria-hidden="true" />
            <span className="hidden text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400 sm:block">
              Supplier workspace
            </span>
          </div>

          <div className="hidden h-7 w-px bg-slate-200 lg:block" aria-hidden="true" />

          <nav
            aria-label="Workspace"
            className={`${
              menuOpen ? "flex" : "hidden"
            } absolute left-4 right-4 top-[72px] flex-col gap-1 rounded-xl border border-slate-200 bg-white p-2 shadow-lg lg:static lg:flex lg:flex-row lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none`}
          >
            <button type="button" onClick={() => go("overview")} className={navTab(view === "overview")} aria-current={view === "overview" ? "page" : undefined}>
              Overview
            </button>
            <Link href="/suppliers/rfqs" className={`${navTab(false)} flex items-center gap-2`}>
              RFQs
              {stats.openRfqs ? (
                <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-slate-600">
                  {stats.openRfqs}
                </span>
              ) : null}
            </Link>
            <button type="button" onClick={() => go("catalog")} className={navTab(view === "catalog")} aria-current={view === "catalog" ? "page" : undefined}>
              Catalog
            </button>
            <Link href="/suppliers/orders" className={navTab(false)}>
              Orders
            </Link>
            <button type="button" onClick={() => go("profile")} className={navTab(view === "profile")} aria-current={view === "profile" ? "page" : undefined}>
              Company profile
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className={`${navTab(false)} flex items-center gap-2 lg:hidden`}
            >
              <LogOut size={15} /> Sign out
            </button>
          </nav>

          <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
            <div className="hidden items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 md:flex">
              <span className="size-1.5 rounded-full bg-emerald-500" />
              Live workspace
            </div>
            <Link
              href="/suppliers/rfqs"
              aria-label="Notifications"
              className="relative rounded-md p-2 text-slate-500 hover:bg-slate-100"
            >
              <Bell className="size-[18px]" />
              {awaiting > 0 && (
                <span className="absolute right-1 top-1 flex size-3.5 items-center justify-center rounded-full bg-rose-500 text-[8px] font-bold text-white">
                  {awaiting > 9 ? "9+" : awaiting}
                </span>
              )}
            </Link>
            <ThemeToggle />
            <a
              href="mailto:support@metis.com"
              aria-label="Help"
              className="rounded-md p-2 text-slate-500 hover:bg-slate-100"
            >
              <CircleHelp className="size-[18px]" />
            </a>
            <button
              type="button"
              onClick={handleLogout}
              className="hidden rounded-md p-2 text-slate-500 hover:bg-slate-100 lg:block"
              aria-label="Sign out"
              title="Sign out"
            >
              <LogOut className="size-[18px]" />
            </button>
            <span
              title={`${displayName} · ${supplier.email}`}
              className="ml-1 flex size-8 items-center justify-center rounded-full bg-blue-100 text-xs font-bold text-blue-700"
            >
              {initials(displayName)}
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1500px] space-y-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        {/* ------------------------------ OVERVIEW ------------------------------ */}
        {view === "overview" && (
          <>
            {/* Identity card */}
            <section
              className={`grid grid-cols-1 gap-5 overflow-hidden rounded-xl border border-slate-200 bg-white p-5 ${cardShadow} md:grid-cols-12 md:items-center md:p-6`}
            >
              <div className="flex items-center gap-4 md:col-span-5">
                <div className="flex size-14 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-lg font-bold text-white shadow-sm">
                  {initials(supplier.businessName)}
                </div>
                <div className="min-w-0">
                  <div className={`${eyebrow} mb-1 flex items-center gap-2`}>
                    Active supplier account <span className="size-1 rounded-full bg-emerald-500" />
                  </div>
                  <h1 className="truncate text-xl font-bold tracking-tight text-slate-950">{supplier.businessName}</h1>
                  <div className="mt-1 truncate text-xs text-slate-500">
                    {[location, form.businessType].filter(Boolean).join(" / ") || "Add your location and business type"}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 border-y border-slate-100 py-4 md:col-span-4 md:border-y-0 md:border-l md:py-0 md:pl-6">
                <div className="min-w-0">
                  <div className={eyebrow}>Primary contact</div>
                  <div className="mt-1 truncate text-sm font-semibold text-slate-800">{displayName}</div>
                  <div className="mt-0.5 truncate text-xs text-slate-500">{supplier.email}</div>
                </div>
                <div>
                  <div className={eyebrow}>Compliance</div>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {health.certs === 0 ? (
                      <span className="text-xs text-slate-400">No documents yet</span>
                    ) : (
                      CERT_SLOTS.filter((s) => health.certIds.has(s.id)).map((s) => (
                        <span
                          key={s.id}
                          className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-700"
                        >
                          <ShieldCheck className="size-3" />
                          {s.short}
                        </span>
                      ))
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-4 md:col-span-3 md:justify-end">
                <div>
                  <div className={eyebrow}>Profile strength</div>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="font-mono text-2xl font-bold text-slate-950">{completeness}%</span>
                    <span className="text-xs text-slate-500">{strengthLabel}</span>
                  </div>
                </div>
                <div className="h-10 w-px bg-slate-200" />
                <div className="flex flex-col gap-1.5">
                  <Link href={`/suppliers/${supplier.id}`} className="text-xs font-semibold text-blue-600 hover:text-blue-700">
                    Public profile <ArrowUpRight className="inline size-3" />
                  </Link>
                  {completeness < 100 && (
                    <button type="button" onClick={() => go("profile")} className="text-left text-xs font-semibold text-blue-600 hover:text-blue-700">
                      Complete profile <ArrowUpRight className="inline size-3" />
                    </button>
                  )}
                </div>
              </div>
            </section>

            {/* KPIs */}
            <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
              <MetricCard
                icon={Zap}
                label="Awaiting your quote"
                value={fmt(stats.awaitingQuote)}
                note={(stats.awaitingQuote ?? 0) > 0 ? "Reply before the due date" : "Nothing waiting right now"}
                accent="bg-blue-50 text-blue-600"
                href="/suppliers/rfqs?tab=awaiting"
              />
              <MetricCard
                icon={Zap}
                label="Overdue"
                value={fmt(stats.overdue)}
                note={(stats.overdue ?? 0) > 0 ? "Past the reply-by date" : "Nothing overdue"}
                accent="bg-rose-50 text-rose-600"
                href="/suppliers/rfqs?tab=overdue"
              />
              <MetricCard
                icon={FileText}
                label="Open RFQs"
                value={fmt(stats.openRfqs)}
                note="Sent or quoted, not yet accepted"
                accent="bg-slate-100 text-slate-600"
                href="/suppliers/rfqs?tab=all"
              />
              <MetricCard
                icon={ShoppingCart}
                label="Active orders"
                value={fmt(stats.activeOrders)}
                note="Confirmed or shipped"
                accent="bg-emerald-50 text-emerald-600"
                href="/suppliers/orders"
              />
              <MetricCard
                icon={Package}
                label="Products listed"
                value={String(products.length).padStart(2, "0")}
                note="In your catalog"
                accent="bg-amber-50 text-amber-600"
                onClick={() => go("catalog")}
              />
            </section>

            {/* Work queue + side column */}
            <section className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
              <div className="space-y-4 lg:col-span-8">
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
                  <div>
                    <div className="mb-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-blue-600">
                      Your work queue
                    </div>
                    <h2 className="text-xl font-bold tracking-tight text-slate-950">Review &amp; take action</h2>
                    <p className="mt-1 text-sm text-slate-500">Keep requests and orders moving.</p>
                  </div>
                  <Link href="/supply-chain" className={`${btnDark} w-fit`}>
                    <Plus className="size-4" />
                    Add product
                  </Link>
                </div>

                <OpenOrdersTable rfqs={allRfqs} orders={ordersData?.orders ?? null} ordersFailed={!!ordersFailed} />

                {hasActivity && <QuoteActivity data={stats.quoteActivity} />}
              </div>

              <aside className="space-y-4 lg:col-span-4">
                {/* Recent activity */}
                <Card title="Recent activity" description="Latest requests from buyers">
                  {recentRfqs.length === 0 ? (
                    <p className="py-4 text-center text-xs text-slate-500">
                      New buyer requests will appear here.
                    </p>
                  ) : (
                    <div className="relative space-y-5 before:absolute before:bottom-2 before:left-[15px] before:top-2 before:w-px before:bg-slate-200">
                      {recentRfqs.map((r, i) => {
                        const isNew = r.status === "sent";
                        return (
                          <div key={`${r.createdAt}-${i}`} className="relative flex gap-3">
                            <div
                              className={`z-10 flex size-8 shrink-0 items-center justify-center rounded-full border-4 border-white ${
                                isNew
                                  ? "bg-blue-100 text-blue-600"
                                  : r.status === "accepted"
                                  ? "bg-emerald-100 text-emerald-600"
                                  : "bg-slate-100 text-slate-500"
                              }`}
                            >
                              {r.status === "accepted" ? <CheckCircle2 className="size-3.5" /> : <FileText className="size-3.5" />}
                            </div>
                            <div className="min-w-0 pt-0.5">
                              <div className="text-xs font-semibold leading-5 text-slate-800">
                                {isNew ? "New RFQ awaiting your quote" : r.status === "accepted" ? "Quote accepted by buyer" : "Quote sent to buyer"}
                              </div>
                              <div className="mt-1 font-mono text-[10px] text-slate-400">{fmtActivityDate(r.createdAt)}</div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </Card>

                {/* Profile health (dark card) */}
                <section className="rounded-xl border border-slate-200 bg-slate-950 p-5 text-white shadow-[0_8px_24px_rgba(15,23,42,0.12)]">
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                        Profile health
                      </div>
                      <div className="mt-2 text-lg font-bold tracking-tight">{strengthLabel}</div>
                    </div>
                    <div className="rounded-lg bg-blue-500/15 p-2 text-blue-300">
                      <ShieldCheck className="size-4" />
                    </div>
                  </div>
                  <div
                    className="mt-5 h-2 overflow-hidden rounded-full bg-white/10"
                    role="progressbar"
                    aria-valuenow={completeness}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label="Profile completeness"
                  >
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${completeness === 100 ? "bg-emerald-500" : "bg-blue-500"}`}
                      style={{ width: `${completeness}%` }}
                    />
                  </div>
                  <div className="mt-3 flex justify-between text-xs">
                    <span className="text-slate-400">Completeness</span>
                    <span className="font-mono font-bold text-blue-300">{completeness} / 100</span>
                  </div>
                  <ul className="mt-5 space-y-3 text-xs">
                    {[
                      { label: "Business details", ok: health.details, to: "profile" as View },
                      { label: "Product catalog", ok: health.catalog, to: "catalog" as View },
                    ].map((r) => (
                      <li key={r.label} className="flex items-center justify-between">
                        <span className="text-slate-300">{r.label}</span>
                        {r.ok ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-400">
                            <Check size={13} /> Complete
                          </span>
                        ) : (
                          <button type="button" onClick={() => go(r.to)} className="font-semibold text-blue-300 hover:underline">
                            Finish
                          </button>
                        )}
                      </li>



                    ))}

                    {partNumbers && partNumbers.total > 0 && (
                      <li className="flex items-center justify-between">
                        <span className="text-slate-300">Part numbers</span>
                        {partNumbers.with === partNumbers.total ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-400">
                            <Check size={13} /> Complete
                          </span>
                        ) : (
                          <Link href="/supply-chain" className="font-semibold text-blue-300 hover:underline">
                            {partNumbers.with} / {partNumbers.total} · Finish
                          </Link>
                        )}
                      </li>
                    )}

                    <li className="flex items-center justify-between">
                      <span className="text-slate-300">Certifications</span>
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          health.certs === CERT_SLOTS.length ? "text-emerald-400" : "text-slate-300"
                        }`}
                      >
                        {health.certs === CERT_SLOTS.length && <Check size={13} />}
                        {health.certs} / {CERT_SLOTS.length}
                      </span>
                    </li>
                  </ul>
                  <button
                    type="button"
                    onClick={() => go("profile")}
                    className="mt-5 flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/5 text-xs font-semibold text-white hover:bg-white/10"
                  >
                    Edit company profile
                    <ArrowUpRight className="size-3.5" />
                  </button>
                </section>

                {/* Help */}
                <div className="flex items-start gap-3 rounded-xl border border-blue-100 bg-blue-50/70 p-4">
                  <div className="rounded-lg bg-white p-2 text-blue-600 shadow-sm">
                    <CircleHelp className="size-4" />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-slate-800">Need help?</div>
                    <div className="mt-1 text-[11px] leading-4 text-slate-500">
                      Our support team can help with quotes, orders and your profile.
                    </div>
                    <a
                      href="mailto:support@metis.com"
                      className="mt-2 inline-block text-[11px] font-bold text-blue-700 hover:text-blue-800"
                    >
                      Contact support <ArrowUpRight className="ml-0.5 inline size-3" />
                    </a>
                  </div>
                </div>
              </aside>
            </section>
          </>
        )}

        {/* ------------------------------- CATALOG ------------------------------ */}
        {view === "catalog" && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="text-xl font-bold tracking-tight text-slate-950">Product catalog</h1>
                <p className="mt-1 text-sm text-slate-500">
                  {products.length} {products.length === 1 ? "product" : "products"} listed for buyers.
                </p>
              </div>
              <Link href="/supply-chain" className={btnDark}>
                <Plus size={16} />
                Add product
              </Link>
            </div>

            <Card title="All products" flush>
              {products.length === 0 ? (
                <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
                  <span className="flex size-12 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                    <Package size={20} />
                  </span>
                  <p className="mt-2 text-sm font-bold text-slate-900">No products listed yet</p>
                  <p className="max-w-xs text-xs text-slate-500">
                    Add your first product so buyers can find it and request a quote.
                  </p>
                  <Link href="/supply-chain" className={`${btnPrimary} mt-3`}>
                    <Plus size={16} />
                    Add product
                  </Link>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[620px] border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-100 bg-slate-50/70">
                        {["Product name", "Category", "MOQ", "Lead time"].map((h) => (
                          <th key={h} className={`px-5 py-3 ${eyebrow}`}>
                            {h}
                          </th>
                        ))}
                        <th className={`px-5 py-3 text-right ${eyebrow}`}>Unit price</th>
                        <th className="px-5 py-3">
                          <span className="sr-only">Actions</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {products.map((p) => (
                        <tr key={p.id} className="border-b border-slate-100 last:border-0 transition hover:bg-slate-50/70">
                          <td className="px-5 py-4 font-semibold text-slate-900">{p.item}</td>
                          <td className="px-5 py-4">
                            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
                              {p.category ?? "Uncategorized"}
                            </span>
                          </td>
                          <td className="px-5 py-4 text-slate-600">{p.moq}</td>
                          <td className="px-5 py-4 text-slate-600">{p.leadTimeDays} days</td>
                          <td className="px-5 py-4 text-right font-mono text-xs font-bold text-slate-800">
                            {formatMoney(Number(p.unitPrice), p.currency)}
                          </td>
                          <td className="px-5 py-4 text-right">
                            <Link
                              href="/supply-chain"
                              aria-label={`Edit ${p.item}`}
                              className="inline-flex rounded-md p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-blue-600"
                            >
                              <Pencil size={14} />
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>
        )}

        {/* ------------------------------- PROFILE ------------------------------ */}
        {view === "profile" && (
          <form onSubmit={handleSave} className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="text-xl font-bold tracking-tight text-slate-950">Company profile</h1>
                <p className="mt-1 text-sm text-slate-500">What buyers see on your public profile.</p>
              </div>
              <Link href={`/suppliers/${supplier.id}`} className={btnSecondary}>
                <ExternalLink size={15} />
                View public profile
              </Link>
            </div>

            <Card icon={Building2} title="Business details">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Company name">
                  <input required value={form.businessName} onChange={(e) => updateField("businessName", e.target.value)} className={inputClass} />
                </Field>
                <Field label="Region">
                  <input required value={form.region} onChange={(e) => updateField("region", e.target.value)} className={inputClass} />
                </Field>
                <Field label="GST number">
                  <input value={form.gstNumber} onChange={(e) => updateField("gstNumber", e.target.value)} className={inputClass} />
                </Field>
                <Field label="Business type">
                  <select value={form.businessType} onChange={(e) => updateField("businessType", e.target.value)} className={inputClass}>
                    <option value="">Select a type</option>
                    {businessTypeOptions.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Primary contact email" hint="This is your login email and can't be changed here.">
                  <input value={supplier.email} disabled readOnly className={inputClass} />
                </Field>
                <Field label="Contact person">
                  <input value={form.contactName} onChange={(e) => updateField("contactName", e.target.value)} className={inputClass} />
                </Field>
                <Field label="Phone">
                  <input type="tel" value={form.phone} onChange={(e) => updateField("phone", e.target.value)} className={inputClass} />
                </Field>
                <Field label="Registered address" span2>
                  <textarea value={form.address} onChange={(e) => updateField("address", e.target.value)} rows={2} className={`${inputClass} resize-none`} />
                </Field>
                <Field label="City">
                  <input value={form.city} onChange={(e) => updateField("city", e.target.value)} className={inputClass} />
                </Field>
                <div className="grid grid-cols-2 gap-4">
                  <Field label="State">
                    <input value={form.state} onChange={(e) => updateField("state", e.target.value)} className={inputClass} />
                  </Field>
                  <Field label="Pincode">
                    <input inputMode="numeric" value={form.pincode} onChange={(e) => updateField("pincode", e.target.value)} className={inputClass} />
                  </Field>
                </div>
              </div>
            </Card>

            <Card icon={FileText} title="Company overview" description="Shown on your public profile.">
              <Field label="Overview">
                <textarea
                  value={form.companyOverview}
                  onChange={(e) => updateField("companyOverview", e.target.value)}
                  rows={4}
                  placeholder="What your company does, your specialty, and what sets you apart…"
                  className={inputClass}
                />
              </Field>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Year established">
                  <input type="number" value={form.yearEstablished} onChange={(e) => updateField("yearEstablished", e.target.value)} placeholder="2015" className={inputClass} />
                </Field>
                <Field label="Total employees">
                  <input value={form.totalEmployees} onChange={(e) => updateField("totalEmployees", e.target.value)} placeholder="11-50 People" className={inputClass} />
                </Field>
                <Field label="Main products" span2>
                  <input value={form.mainProducts} onChange={(e) => updateField("mainProducts", e.target.value)} placeholder="Electronic Components, Integrated Circuits…" className={inputClass} />
                </Field>
                <Field label="Certifications" span2>
                  <input value={form.certifications} onChange={(e) => updateField("certifications", e.target.value)} placeholder="ISO 9001, RoHS…" className={inputClass} />
                </Field>
              </div>
            </Card>

            <Card
              icon={ShieldCheck}
              title="Compliance & certificates"
              description="Upload documents to build buyer trust. Files are saved with the Save changes button below."
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                {CERT_SLOTS.map((slot) => (
                  <CertificateDropzone
                    key={slot.id}
                    label={slot.label}
                    file={certFiles[slot.id] ?? null}
                    saved={savedCerts.find((c) => c.id === slot.id) ?? null}
                    error={certErrors[slot.id] ?? null}
                    onSelect={(f) => handleCertSelect(slot.id, f)}
                    onClear={() => handleCertSelect(slot.id, null)}
                  />
                ))}
              </div>
            </Card>
          </form>
        )}

        {/* Save bar (catalog/profile only; saving works from any tab that has pending changes) */}
        {(view === "profile" || hasChanges) && (
          <div className={`rounded-xl border border-slate-200 bg-white ${cardShadow}`}>
            <div className="px-4 py-3 sm:px-5">
              {saveError && (
                <div role="alert" className="mb-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                  <AlertCircle size={16} className="mt-0.5 shrink-0" />
                  <span>Couldn&apos;t save your changes: {saveError}</span>
                </div>
              )}
              <div className="flex items-center justify-between gap-3">
                <p className="flex items-center gap-2 text-sm text-slate-600">
                  <span className={`size-2 rounded-full ${hasChanges ? "bg-amber-500" : "bg-slate-300"}`} aria-hidden />
                  {hasChanges ? "You have unsaved changes" : "No changes to save"}
                </p>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={handleDiscard} disabled={!hasChanges || isSaving} className={btnSecondary}>
                    Discard
                  </button>
                  <button type="button" disabled={!hasChanges || isSaving} onClick={() => handleSave()} className={btnPrimary}>
                    {isSaving ? "Saving…" : "Save changes"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Success toast */}
      {saveSuccess && (
        <div
          role="status"
          className="fixed right-4 top-20 z-50 flex items-center gap-2 rounded-xl border border-emerald-200 bg-white px-4 py-3 text-sm text-emerald-700 shadow-lg"
        >
          <CheckCircle2 size={16} />
          Changes saved
        </div>
      )}
    </div>
  );
}