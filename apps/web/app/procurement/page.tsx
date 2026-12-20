"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery, useQueries } from "@tanstack/react-query";
import { format, formatDistanceToNowStrict } from "date-fns";
import {
  ArrowLeft,
  Boxes,
  Building2,
  CalendarDays,
  Check,
  FileText,
  Plus,
  Search,
  Sparkles,
  User,
} from "lucide-react";
import {
  listProcurementTasks,
  fetchProcurementTask,
  type ProcurementTaskSummary,
} from "../../lib/procurementApi";
import { fetchTaskRfqs, type TaskRfq } from "../../lib/rfqQuotesApi";
import { formatMoney } from "../../lib/format";
import { QuoteModal } from "../../components/RfqQuoteStatus";

/* ================================================================== */
/* Styles (light theme, matching the Sourcing Hub reference)           */
/* ================================================================== */

const CARD = "rounded-xl border border-slate-200 bg-white";
const LABEL = "text-[10px] font-semibold uppercase tracking-wider text-slate-500";

const GRAY = "bg-slate-100 text-slate-600 border-slate-200";
const AMBER = "bg-amber-50 text-amber-800 border-amber-200";
const ORANGE = "bg-[#EA580C]/10 text-[#EA580C] border-[#EA580C]/25";
const GREEN = "bg-green-50 text-green-700 border-green-200";
const RED = "bg-red-50 text-red-700 border-red-200";
const VIOLET = "bg-violet-50 text-violet-700 border-violet-200";

const BTN_PRIMARY =
  "rounded-md bg-[#EA580C] px-3 py-1.5 text-[11px] font-medium text-white transition hover:bg-[#EA580C]/90";
const BTN_OUTLINE =
  "rounded-md border border-[#EA580C] px-3 py-1.5 text-[11px] font-medium text-[#EA580C] transition hover:bg-[#EA580C]/10";

/* ================================================================== */
/* Small helpers                                                       */
/* ================================================================== */

type Loose = Record<string, unknown>;
const asObj = (v: unknown): Loose => (v && typeof v === "object" ? (v as Loose) : {});

function pickStr(o: Loose, keys: string[]): string | undefined {
  for (const k of keys) {
    const v = o[k];
    if (typeof v === "string" && v.trim()) return v.trim();
    if (typeof v === "number" && Number.isFinite(v)) return String(v);
  }
  return undefined;
}
function pickNum(o: Loose, keys: string[]): number | undefined {
  for (const k of keys) {
    const v = o[k];
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  }
  return undefined;
}
function pickList(o: Loose, keys: string[]): string[] {
  for (const k of keys) {
    const v = o[k];
    if (Array.isArray(v)) {
      const out = v.filter((x): x is string => typeof x === "string" && x.trim() !== "");
      if (out.length) return out;
    }
  }
  return [];
}

function statusLabel(status: string): string {
  const s = status.replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function fmtDate(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "—" : format(d, "MMM d, yyyy");
}
function fmtStamp(value: string | number | null | undefined): string {
  if (value == null) return "";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "" : format(d, "MMM d, HH:mm");
}
function dur(ms: number): string {
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 60) return `${Math.max(m, 1)} min`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h`;
  return `${Math.round(h / 24)} d`;
}
const ago = (iso: string) => `${formatDistanceToNowStrict(new Date(iso))} ago`;
const shortId = (id: string) => `REQ-${id.replace(/-/g, "").slice(0, 6).toUpperCase()}`;
const toMs = (v: string | null | undefined): number | undefined => {
  if (!v) return undefined;
  const t = new Date(v).getTime();
  return Number.isNaN(t) ? undefined : t;
};

/* ================================================================== */
/* Request details (read defensively: fields differ per request)       */
/* ================================================================== */

type TaskDetail = Awaited<ReturnType<typeof fetchProcurementTask>>;

type Info = {
  requiredBy?: string;
  qty: number | null;
  part?: string;
  material?: string;
  budget?: string;
  priority?: string;
  certs: string[];
};

function readInfo(d: TaskDetail | undefined): Info {
  const req = asObj(d?.state.request);
  const items = Array.isArray(req.items) ? req.items.map(asObj) : [];
  const qtys = items.map((i) => pickNum(i, ["quantity", "qty"])).filter((n): n is number => n != null);
  const first = items[0] ?? {};
  const budgetNum = pickNum(req, ["budget", "targetBudget", "maxBudget"]);
  const currency = pickStr(req, ["currency"]);
  return {
    requiredBy: pickStr(req, ["requiredBy"]),
    qty: qtys.length ? qtys.reduce((a, b) => a + b, 0) : pickNum(req, ["quantity", "qty"]) ?? null,
    part: pickStr(first, ["partNumber", "sku", "mpn", "part_number"]) ?? pickStr(req, ["partNumber"]),
    material: pickStr(first, ["material"]) ?? pickStr(req, ["material"]),
    budget:
      budgetNum != null ? (currency ? formatMoney(budgetNum, currency) : budgetNum.toLocaleString()) : undefined,
    priority: pickStr(req, ["prioritise", "prioritize", "priority"]),
    certs: pickList(req, ["certifications", "certs", "requiredCertifications"]),
  };
}

/* ================================================================== */
/* Stage logic                                                         */
/* ================================================================== */

const NOT_ORDER_STATUSES = [
  "extracting",
  "sourcing",
  "comparing",
  "needs_info",
  "awaiting_approval",
  "failed",
  "rejected",
  "cancelled",
  "canceled",
];
const FAILED_STATUSES = ["failed", "rejected", "cancelled", "canceled"];
const isOrder = (t: ProcurementTaskSummary) => !NOT_ORDER_STATUSES.includes(t.status);

type Stage = "planning" | "placing" | "rfq" | "quotes" | "pay" | "progress" | "transit" | "delivered" | "failed";

function stageOf(task: ProcurementTaskSummary, rfqs: TaskRfq[] | undefined): Stage {
  if (FAILED_STATUSES.includes(task.status)) return "failed";
  if (!isOrder(task)) return "planning";
  const list = rfqs ?? [];
  const orders = list.filter((r) => r.order);
  if (orders.length > 0) {
    const st = orders.map((r) => r.order?.status);
    if (st.includes("pending")) return "pay";
    if (st.every((s) => s === "delivered")) return "delivered";
    if (st.includes("shipped")) return "transit";
    return "progress";
  }
  if (list.some((r) => r.quote)) return "quotes";
  if (list.length === 0 && task.status === "purchasing") return "placing";
  return "rfq";
}

function stageChip(task: ProcurementTaskSummary, stage: Stage): { label: string; cls: string } {
  switch (stage) {
    case "planning":
      return {
        label: statusLabel(task.status),
        cls: task.status === "needs_info" || task.status === "awaiting_approval" ? AMBER : GRAY,
      };
    case "placing":
      return { label: "Placing order", cls: GRAY };
    case "rfq":
      return { label: "Awaiting supplier quotes", cls: AMBER };
    case "quotes":
      return { label: "Quotes received", cls: ORANGE };
    case "pay":
      return { label: "Awaiting payment", cls: AMBER };
    case "progress":
      return { label: "Order confirmed", cls: VIOLET };
    case "transit":
      return { label: "In transit", cls: VIOLET };
    case "delivered":
      return { label: "Delivered", cls: GREEN };
    case "failed":
      return { label: statusLabel(task.status), cls: RED };
  }
}

type Filter = "all" | "planning" | "rfq" | "quotes" | "pay" | "progress" | "delivered";
const FILTERS: { id: Filter; label: string; match: (s: Stage) => boolean }[] = [
  { id: "all", label: "All", match: () => true },
  { id: "planning", label: "Drafts", match: (s) => s === "planning" || s === "failed" },
  { id: "rfq", label: "In RFQ / bidding", match: (s) => s === "rfq" || s === "placing" },
  { id: "quotes", label: "Quotes received", match: (s) => s === "quotes" },
  { id: "pay", label: "Order placed", match: (s) => s === "pay" },
  { id: "progress", label: "In production / transit", match: (s) => s === "progress" || s === "transit" },
  { id: "delivered", label: "Delivered", match: (s) => s === "delivered" },
];

type SortId = "recent" | "pending" | "value";
const SORTS: { id: SortId; label: string }[] = [
  { id: "recent", label: "Most recent" },
  { id: "pending", label: "Pending action first" },
  { id: "value", label: "Highest value" },
];
const SORT_PRIORITY: Stage[] = ["quotes", "pay", "planning", "rfq", "placing", "progress", "transit", "delivered", "failed"];

function quoteBadge(rfq: TaskRfq): { label: string; cls: string } {
  const status = rfq.order?.status;
  if (!rfq.quote && !rfq.order) return { label: "Waiting for reply", cls: GRAY };
  if (!rfq.order) return { label: "Awaiting your decision", cls: ORANGE };
  if (status === "pending") return { label: "Awaiting payment", cls: AMBER };
  if (status === "confirmed") return { label: "Paid · confirmed", cls: GREEN };
  if (status === "shipped") return { label: "Shipped", cls: GREEN };
  if (status === "delivered") return { label: "Delivered", cls: GREEN };
  return { label: statusLabel(status ?? "unknown"), cls: GRAY };
}

const quoteCurrency = (r: TaskRfq) => r.quote?.currency ?? r.currency ?? "USD";
const quoteTotal = (r: TaskRfq) => (r.quote?.totalPrice == null ? null : Number(r.quote.totalPrice));

/** Only compares when 2+ quotes share a currency, so "lowest" is always fair. */
function comparable(rfqs: TaskRfq[]): TaskRfq[] {
  const priced = rfqs.filter((r) => quoteTotal(r) != null);
  return new Set(priced.map(quoteCurrency)).size === 1 && priced.length >= 2 ? priced : [];
}
function lowestId(rfqs: TaskRfq[]): string | null {
  const c = comparable(rfqs);
  return c.length ? c.reduce((a, b) => (quoteTotal(b)! < quoteTotal(a)! ? b : a)).id : null;
}
function fastestId(rfqs: TaskRfq[]): string | null {
  const c = rfqs.filter((r) => r.quote?.leadTimeDays != null);
  if (c.length < 2) return null;
  const best = c.reduce((a, b) => (Number(b.quote!.leadTimeDays) < Number(a.quote!.leadTimeDays) ? b : a));
  return c.filter((r) => r.quote!.leadTimeDays === best.quote!.leadTimeDays).length === c.length ? null : best.id;
}

/* ================================================================== */
/* Page                                                                */
/* ================================================================== */

type Row = { task: ProcurementTaskSummary; rfqs?: TaskRfq[]; stage: Stage; info: Info };

export default function ProcurementListPage() {
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<SortId>("recent");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showDetail, setShowDetail] = useState(false);

  const { data, isLoading, error } = useQuery({
    queryKey: ["procurement-tasks"],
    queryFn: listProcurementTasks,
    refetchInterval: 5000,
  });

  const tasks = data ?? [];
  const orders = tasks.filter(isOrder);

  // RFQs + quotes for approved orders (progress bars, filters, stats).
  const rfqQueries = useQueries({
    queries: orders.map((task) => ({
      queryKey: ["task-rfqs", task.id],
      queryFn: () => fetchTaskRfqs(task.id),
      staleTime: 15_000,
      refetchInterval: 30_000,
    })),
  });
  const rfqsByTask: Record<string, TaskRfq[] | undefined> = {};
  orders.forEach((t, i) => {
    rfqsByTask[t.id] = rfqQueries[i]?.data?.rfqs;
  });

  // Request details (quantity, needed-by date) for the list cards. Cached for 5 minutes.
  const detailQueries = useQueries({
    queries: tasks.map((task) => ({
      queryKey: ["procurement", task.id],
      queryFn: () => fetchProcurementTask(task.id),
      staleTime: 5 * 60_000,
    })),
  });
  const infoByTask: Record<string, Info> = {};
  tasks.forEach((t, i) => {
    infoByTask[t.id] = readInfo(detailQueries[i]?.data);
  });

  const rows: Row[] = tasks.map((task) => ({
    task,
    rfqs: rfqsByTask[task.id],
    stage: stageOf(task, rfqsByTask[task.id]),
    info: infoByTask[task.id],
  }));

  const count = (f: Filter) => rows.filter((r) => FILTERS.find((x) => x.id === f)!.match(r.stage)).length;
  const stats = {
    active: rows.filter((r) => ["placing", "rfq", "quotes", "pay", "progress", "transit"].includes(r.stage)).length,
    action: rows.filter((r) => r.stage === "quotes" || r.stage === "pay").length,
    moving: rows.filter((r) => r.stage === "progress" || r.stage === "transit").length,
  };

  const value = (r: Row) => Math.max(0, ...(r.rfqs ?? []).map((x) => quoteTotal(x) ?? 0));
  const q = search.trim().toLowerCase();
  const visible = rows
    .filter((r) => FILTERS.find((f) => f.id === filter)!.match(r.stage))
    .filter((r) => {
      if (!q) return true;
      const hay = [r.task.itemsSummary, shortId(r.task.id), r.info.part ?? "", ...(r.rfqs ?? []).map((x) => x.supplier.businessName)];
      return hay.join(" ").toLowerCase().includes(q);
    })
    .sort((a, b) => {
      if (sort === "value") return value(b) - value(a);
      if (sort === "pending") {
        const p = SORT_PRIORITY.indexOf(a.stage) - SORT_PRIORITY.indexOf(b.stage);
        if (p !== 0) return p;
      }
      return new Date(b.task.createdAt).getTime() - new Date(a.task.createdAt).getTime();
    });

  const selected = visible.find((r) => r.task.id === selectedId) ?? visible[0];

  return (
    <main className="flex min-h-screen w-full flex-col bg-slate-50 lg:h-[calc(100vh-4rem)] lg:min-h-0">
      {/* Header */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 py-3 lg:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white">
            <Boxes size={18} aria-hidden />
          </span>
          <div className="min-w-0">
            <h1 className="text-base font-bold tracking-tight text-slate-900">Orders &amp; quotes</h1>
            <p className="hidden text-[11px] text-slate-500 sm:block">Request &amp; RFQ history, every negotiation on record</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-5">
          <div className="hidden items-center gap-5 md:flex">
            <Stat value={stats.active} label="active requests" />
            <Stat value={stats.action} label="awaiting action" />
            <Stat value={stats.moving} label="in production / transit" />
          </div>
          <Link
            href="/procurement/new"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#EA580C] px-3.5 py-2 text-xs font-medium text-white transition hover:bg-[#EA580C]/90"
          >
            <Plus size={14} aria-hidden />
            New request
          </Link>
        </div>
      </header>

      <div className="grid min-h-0 flex-1 lg:grid-cols-[400px_1fr]">
        {/* Master list */}
        <aside
          className={`${showDetail ? "hidden" : "flex"} min-h-0 flex-col border-r border-slate-200 bg-white lg:flex`}
        >
          <div className="space-y-3 border-b border-slate-200 p-4">
            <label className="relative block">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by request ID, part, project or supplier…"
                aria-label="Search requests"
                className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-xs text-slate-900 outline-none placeholder:text-slate-400 focus:border-[#EA580C]"
              />
            </label>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter requests by stage">
              {FILTERS.map((f) => (
                <button
                  key={f.id}
                  onClick={() => setFilter(f.id)}
                  aria-pressed={filter === f.id}
                  className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                    filter === f.id
                      ? "border-[#EA580C] bg-[#EA580C] text-white"
                      : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50"
                  }`}
                >
                  {f.label}
                  <span className={`ml-1 ${filter === f.id ? "text-white/80" : "text-slate-400"}`}>{count(f.id)}</span>
                </button>
              ))}
            </div>
            <div className="flex items-center justify-end gap-2">
              <label htmlFor="sort" className="text-[11px] font-medium text-slate-500">
                Sort
              </label>
              <select
                id="sort"
                value={sort}
                onChange={(e) => setSort(e.target.value as SortId)}
                className="w-44 rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-900"
              >
                {SORTS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-4">
            {error && (
              <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                Failed to load: {(error as Error).message}
              </div>
            )}
            {isLoading && <p className="text-xs text-slate-500">Loading…</p>}
            {data && visible.length === 0 && (
              <p className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">
                {tasks.length === 0 ? "No procurement requests yet." : "No requests match this search or filter."}
              </p>
            )}
            {visible.map((r) => (
              <RequestCard
                key={r.task.id}
                row={r}
                selected={selected?.task.id === r.task.id}
                onSelect={() => {
                  setSelectedId(r.task.id);
                  setShowDetail(true);
                }}
              />
            ))}
          </div>
        </aside>

        {/* Detail */}
        <section className={`${showDetail ? "block" : "hidden"} min-h-0 min-w-0 overflow-y-auto p-4 lg:block lg:p-8`}>
          {selected ? (
            <RequestDetail key={selected.task.id} row={selected} onBack={() => setShowDetail(false)} />
          ) : (
            <div className="flex h-full items-center justify-center">
              <p className="text-sm text-slate-500">Select a request from the list to see its full history.</p>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <div className="text-right">
      <p className="font-mono text-lg font-semibold leading-5 text-slate-900">{value}</p>
      <p className="text-[10px] font-medium uppercase tracking-wider text-slate-500">{label}</p>
    </div>
  );
}

function Chip({ cls, children }: { cls: string; children: React.ReactNode }) {
  return (
    <span className={`shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-medium ${cls}`}>
      {children}
    </span>
  );
}

/* ================================================================== */
/* List card                                                           */
/* ================================================================== */

function RequestCard({ row, selected, onSelect }: { row: Row; selected: boolean; onSelect: () => void }) {
  const { task, rfqs, stage, info } = row;
  const chip = stageChip(task, stage);
  const total = rfqs?.length ?? 0;
  const responded = rfqs?.filter((r) => r.quote).length ?? 0;

  return (
    <button
      onClick={onSelect}
      aria-current={selected}
      className={`w-full rounded-xl border p-4 text-left transition ${
        selected
          ? "border-[#EA580C] bg-[#EA580C]/[0.04] ring-1 ring-[#EA580C]"
          : "border-slate-200 bg-white hover:border-slate-300 hover:shadow-sm"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[11px] text-slate-400">{shortId(task.id)}</span>
        <Chip cls={chip.cls}>{chip.label}</Chip>
      </div>
      <p className="mt-1.5 truncate text-sm font-semibold text-slate-900">{task.itemsSummary}</p>
      {(info.qty != null || info.requiredBy) && (
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-slate-500">
          {info.qty != null && <span>{info.qty.toLocaleString()} units</span>}
          {info.qty != null && info.requiredBy && <span aria-hidden>·</span>}
          {info.requiredBy && (
            <span className="inline-flex items-center gap-1">
              <CalendarDays size={11} aria-hidden />
              needed by {fmtDate(info.requiredBy)}
            </span>
          )}
        </p>
      )}
      <div className="mt-2.5 flex items-center gap-2">
        <div className="h-1 flex-1 overflow-hidden rounded-full bg-slate-100">
          <div
            className="h-full rounded-full bg-[#EA580C] transition-all"
            style={{ width: total ? `${(responded / total) * 100}%` : "0%" }}
          />
        </div>
        <span className="shrink-0 text-[10px] font-medium text-slate-500">
          {total ? `${responded}/${total} responded` : "no RFQs yet"}
        </span>
      </div>
      <p className="mt-1.5 text-[10px] text-slate-400">
        Raised {ago(task.createdAt)}
        {responded > 0 && stage !== "delivered" ? ` · ${responded} ${responded === 1 ? "quote" : "quotes"} on file` : ""}
      </p>
    </button>
  );
}

/* ================================================================== */
/* Detail pane                                                         */
/* ================================================================== */

type DetailTab = "timeline" | "suppliers" | "quotes" | "order";

function RequestDetail({ row, onBack }: { row: Row; onBack: () => void }) {
  const { task, stage, info } = row;
  const rfqs = row.rfqs ?? [];
  const [tab, setTab] = useState<DetailTab>("timeline");
  const [openEntry, setOpenEntry] = useState<{ id: string; pay?: boolean } | null>(null);

  const { data } = useQuery({
    queryKey: ["procurement", task.id],
    queryFn: () => fetchProcurementTask(task.id),
    staleTime: 5 * 60_000,
  });

  const failed = (data?.state.rfqResults ?? []).filter((r) => r.status === "failed");
  const quoted = rfqs.filter((r) => r.quote);
  const ordered = rfqs.filter((r) => r.order);
  const chip = stageChip(task, stage);
  const modalRfq = openEntry ? rfqs.find((r) => r.id === openEntry.id) : undefined;

  const TABS: { id: DetailTab; label: string; icon?: boolean }[] = [
    { id: "timeline", label: "Timeline" },
    { id: "suppliers", label: `Suppliers (${rfqs.length})` },
    { id: "quotes", label: `Quotes (${quoted.length})` },
    { id: "order", label: "Order & docs", icon: true },
  ];

  const specs: { label: string; value: string; mono?: boolean }[] = [];
  if (info.part) specs.push({ label: "Part", value: info.part, mono: true });
  if (info.qty != null) specs.push({ label: "Quantity", value: `${info.qty.toLocaleString()} units`, mono: true });
  specs.push({ label: "Target delivery", value: fmtDate(info.requiredBy) });
  if (info.material) specs.push({ label: "Material", value: info.material });
  if (info.budget) specs.push({ label: "Budget", value: info.budget, mono: true });
  if (info.priority) specs.push({ label: "Priority", value: statusLabel(info.priority) });
  specs.push({ label: "Suppliers asked", value: String(rfqs.length), mono: true });
  specs.push({ label: "Quotes received", value: String(quoted.length), mono: true });

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      {/* Header banner */}
      <div className={`${CARD} p-6`}>
        <button
          onClick={onBack}
          className="mb-3 inline-flex items-center gap-1 text-xs font-medium text-slate-500 transition hover:text-slate-800 lg:hidden"
        >
          <ArrowLeft size={13} aria-hidden />
          All requests
        </button>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-mono text-[11px] text-slate-400">{shortId(task.id)}</p>
            <h2 className="mt-0.5 text-2xl font-bold tracking-tight text-slate-900">{task.itemsSummary}</h2>
            <p className="mt-1 text-xs text-slate-500">
              Raised {ago(task.createdAt)} ·{" "}
              {rfqs.length > 0 ? `${quoted.length}/${rfqs.length} suppliers responded` : "no RFQs sent yet"}
            </p>
          </div>
          <span className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium ${chip.cls}`}>{chip.label}</span>
        </div>

        <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 lg:grid-cols-5">
          {specs.map((s) => (
            <div key={s.label}>
              <dt className={LABEL}>{s.label}</dt>
              <dd className={`mt-0.5 text-xs text-slate-900 ${s.mono ? "font-mono" : "font-medium"}`}>{s.value}</dd>
            </div>
          ))}
        </dl>

        {info.certs.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-1.5">
            <span className={LABEL}>Certs required</span>
            {info.certs.map((c) => (
              <span key={c} className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-700">
                {c}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Tabs */}
      <div
        role="tablist"
        aria-label="Request sections"
        className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-slate-200"
      >
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`-mb-px inline-flex items-center whitespace-nowrap border-b-2 px-3 py-2.5 text-sm transition ${
              tab === t.id
                ? "border-slate-900 font-semibold text-slate-900"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            {t.icon && <FileText size={13} className="mr-1.5" aria-hidden />}
            {t.label}
          </button>
        ))}
      </div>

      {tab === "timeline" && (
        <div className={`${CARD} p-6`}>
          <Timeline task={task} stage={stage} rfqs={rfqs} />
        </div>
      )}

      {tab === "suppliers" && (
        <SuppliersGrid
          rfqs={rfqs}
          stage={stage}
          failedNames={failed.map((f) => f.supplierName)}
          onOpen={(id, pay) => setOpenEntry({ id, pay })}
        />
      )}

      {tab === "quotes" && <QuotesTable rfqs={quoted} onOpen={(id, pay) => setOpenEntry({ id, pay })} />}

      {tab === "order" && <OrderPanel ordered={ordered} onOpen={(id, pay) => setOpenEntry({ id, pay })} />}

      {modalRfq?.quote && (
        <QuoteModal
          rfq={modalRfq}
          taskId={task.id}
          startAtPayment={openEntry?.pay}
          onClose={() => setOpenEntry(null)}
        />
      )}
    </div>
  );
}

/* ================================================================== */
/* Timeline (with "wait" pills between milestones)                     */
/* ================================================================== */

type Pill = { text: string; tone: "info" | "warn"; icon?: "sparkles" | "building" | "user" };
type Step = { title: string; desc: string; time?: string; pill?: Pill };

function Timeline({ task, stage, rfqs }: { task: ProcurementTaskSummary; stage: Stage; rfqs: TaskRfq[] }) {
  const quoted = rfqs.filter((r) => r.quote);
  const ordered = rfqs.filter((r) => r.order);
  const waiting = rfqs.length - quoted.length;
  const now = Date.now();

  const t0 = toMs(task.createdAt);
  const qTimes = quoted
    .map((r) => toMs(r.quote?.createdAt))
    .filter((n): n is number => n != null)
    .sort((a, b) => a - b);
  const firstQ = qTimes[0];
  const lastQ = qTimes[qTimes.length - 1];
  const orderT = toMs((ordered[0]?.order as unknown as { createdAt?: string } | undefined)?.createdAt);

  const cnt: Record<Stage, number> = {
    failed: 0, planning: 1, placing: 1, rfq: 2, quotes: 3, pay: 3, progress: 4, transit: 5, delivered: 6,
  };

  const steps: Step[] = [
    {
      title: stage === "failed" ? "Request could not continue" : "Request created",
      desc: task.itemsSummary,
      time: fmtStamp(t0),
      pill: stage === "failed" ? { text: statusLabel(task.status), tone: "warn" } : undefined,
    },
    {
      title: rfqs.length > 0 ? `RFQs sent to ${rfqs.length} ${rfqs.length === 1 ? "supplier" : "suppliers"}` : "RFQs sent to suppliers",
      desc:
        rfqs.length > 0
          ? rfqs.map((r) => r.supplier.businessName).join(", ")
          : stage === "planning"
          ? "Suppliers are contacted once you approve the plan"
          : "Suppliers are being contacted",
      pill:
        stage === "planning"
          ? task.status === "needs_info"
            ? { text: "Waiting · more information needed from you", tone: "warn", icon: "user" }
            : task.status === "awaiting_approval"
            ? { text: "Waiting · approve the plan to send RFQs", tone: "warn", icon: "user" }
            : { text: "Preparing your plan", tone: "info", icon: "sparkles" }
          : stage === "placing"
          ? { text: "Sending requests now", tone: "info", icon: "sparkles" }
          : firstQ != null && t0 != null
          ? { text: `${dur(firstQ - t0)} · supplier response`, tone: "info", icon: "building" }
          : undefined,
    },
    {
      title: quoted.length > 0 ? `${quoted.length} ${quoted.length === 1 ? "quote" : "quotes"} received` : "Supplier quotes",
      desc:
        quoted.length > 0
          ? quoted
              .map((r) =>
                r.quote?.totalPrice != null
                  ? `${r.supplier.businessName} ${formatMoney(r.quote.totalPrice, quoteCurrency(r))}`
                  : r.supplier.businessName
              )
              .join(" · ")
          : "Quotes appear here as suppliers reply",
      time: fmtStamp(firstQ),
      pill:
        stage === "rfq" && t0 != null
          ? {
              text: `Waiting · ${dur(now - t0)} elapsed · ${waiting > 0 ? waiting : "all"} ${waiting === 1 ? "supplier" : "suppliers"} yet to reply`,
              tone: "warn",
              icon: "building",
            }
          : orderT != null && lastQ != null
          ? { text: `${dur(orderT - lastQ)} · buyer review`, tone: "info", icon: "user" }
          : undefined,
    },
    {
      title: "Order awarded & payment",
      desc:
        ordered.length > 0
          ? ordered.map((r) => `${r.supplier.businessName} · ${quoteBadge(r).label}`).join(" · ")
          : "Accept a quote to place the order",
      time: fmtStamp(orderT),
      pill:
        stage === "quotes"
          ? { text: `Waiting${lastQ != null ? ` · ${dur(now - lastQ)} elapsed` : ""} · awaiting your selection`, tone: "warn", icon: "user" }
          : stage === "pay"
          ? { text: "Waiting · payment needed to confirm the order", tone: "warn", icon: "user" }
          : undefined,
    },
    {
      title: "Production & dispatch",
      desc: "The supplier ships once the order is confirmed",
      pill: stage === "progress" ? { text: "Supplier is preparing your order", tone: "info", icon: "building" } : undefined,
    },
    {
      title: "Delivery",
      desc: stage === "delivered" ? "Your order has arrived" : "Pending",
      pill: stage === "transit" ? { text: "In transit", tone: "info", icon: "building" } : undefined,
    },
  ];

  const done = cnt[stage];

  return (
    <ol>
      {steps.map((s, i) => {
        const state = i < done ? "done" : i === done ? "current" : "future";
        const last = i === steps.length - 1;
        const Icon = s.pill?.icon === "sparkles" ? Sparkles : s.pill?.icon === "user" ? User : Building2;
        return (
          <li key={i} className="relative grid grid-cols-[32px_1fr] gap-x-4 pb-7 last:pb-0 sm:grid-cols-[32px_1fr_auto]">
            {!last && (
              <span
                aria-hidden
                className={`absolute bottom-0 left-[15px] top-8 w-0.5 ${state === "done" ? "bg-green-500" : "bg-slate-200"}`}
              />
            )}
            <span
              aria-hidden
              className={`z-10 grid h-8 w-8 place-items-center rounded-full border-2 ${
                state === "done"
                  ? "border-green-500 bg-green-500 text-white"
                  : state === "current"
                  ? "border-[#EA580C] bg-white ring-4 ring-[#EA580C]/15"
                  : "border-slate-200 bg-white"
              }`}
            >
              {state === "done" && <Check size={16} strokeWidth={3} />}
              {state === "current" && <span className="h-2.5 w-2.5 rounded-full bg-[#EA580C]" />}
            </span>

            <div className={state === "future" ? "opacity-50" : ""}>
              <h4 className="pt-1 text-[15px] font-semibold text-slate-900">{s.title}</h4>
              <p className="text-sm text-slate-500">{s.desc}</p>
              {s.pill && (
                <span
                  className={`mt-2.5 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium ${
                    s.pill.tone === "warn" ? "bg-amber-50 text-amber-800" : "bg-violet-50 text-violet-700"
                  }`}
                >
                  <Icon size={12} aria-hidden />
                  {s.pill.text}
                </span>
              )}
            </div>

            <time className="col-start-2 pt-1 font-mono text-[11px] text-slate-400 sm:col-start-3">
              {state === "future" ? "" : s.time ?? ""}
            </time>
          </li>
        );
      })}
    </ol>
  );
}

/* ================================================================== */
/* Suppliers tab (one card per RFQ)                                    */
/* ================================================================== */

function SuppliersGrid({
  rfqs,
  stage,
  failedNames,
  onOpen,
}: {
  rfqs: TaskRfq[];
  stage: Stage;
  failedNames: string[];
  onOpen: (id: string, pay?: boolean) => void;
}) {
  if (rfqs.length === 0) {
    return (
      <div className={`${CARD} p-10 text-center text-sm text-slate-500`}>
        {stage === "planning"
          ? "No RFQs yet. Approve the plan on this request and suppliers will be contacted."
          : "Requests are still going out to suppliers."}
      </div>
    );
  }
  const low = lowestId(rfqs.filter((r) => r.quote));
  const fast = fastestId(rfqs.filter((r) => r.quote));

  return (
    <div className="space-y-3">
      <div className="grid gap-3 md:grid-cols-2">
        {rfqs.map((rfq) => {
          const badge = quoteBadge(rfq);
          const quote = rfq.quote;
          return (
            <article key={rfq.id} className={`${CARD} flex flex-col p-4`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="truncate text-sm font-semibold text-slate-900">{rfq.supplier.businessName}</h3>
                  <p className="font-mono text-[11px] text-slate-400">RFQ {rfq.referenceNumber}</p>
                </div>
                <Chip cls={badge.cls}>{badge.label}</Chip>
              </div>

              {quote ? (
                <>
                  <dl className="mt-3 grid grid-cols-3 gap-2">
                    <div>
                      <dt className={LABEL}>Total</dt>
                      <dd className="mt-0.5 font-mono text-xs font-semibold text-slate-900">
                        {quote.totalPrice == null ? "—" : formatMoney(quote.totalPrice, quoteCurrency(rfq))}
                      </dd>
                    </div>
                    <div>
                      <dt className={LABEL}>Lead time</dt>
                      <dd className="mt-0.5 font-mono text-xs text-slate-900">
                        {quote.leadTimeDays == null ? "—" : `${quote.leadTimeDays} d`}
                      </dd>
                    </div>
                    <div>
                      <dt className={LABEL}>Valid until</dt>
                      <dd className="mt-0.5 text-xs text-slate-900">{fmtDate(quote.validUntil)}</dd>
                    </div>
                  </dl>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {rfq.id === low && <Chip cls={GREEN}>Lowest price</Chip>}
                    {rfq.id === fast && <Chip cls={VIOLET}>Fastest</Chip>}
                  </div>
                </>
              ) : (
                <p className="mt-3 text-xs text-slate-500">No quote yet. It will appear here when this supplier replies.</p>
              )}

              {quote && (
                <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                  {rfq.order?.status === "pending" && (
                    <button onClick={() => onOpen(rfq.id, true)} className={BTN_PRIMARY}>
                      Pay now
                    </button>
                  )}
                  <button onClick={() => onOpen(rfq.id)} className={rfq.order ? BTN_OUTLINE : BTN_PRIMARY}>
                    {rfq.order ? "View order" : "Review & accept"}
                  </button>
                </div>
              )}
            </article>
          );
        })}
      </div>
      {failedNames.length > 0 && (
        <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
          Couldn&apos;t send a request to {failedNames.join(", ")}.
        </p>
      )}
    </div>
  );
}

/* ================================================================== */
/* Quotes tab (comparison table)                                       */
/* ================================================================== */

function QuotesTable({ rfqs, onOpen }: { rfqs: TaskRfq[]; onOpen: (id: string, pay?: boolean) => void }) {
  if (rfqs.length === 0) {
    return (
      <div className={`${CARD} p-10 text-center text-sm text-slate-500`}>
        No supplier has sent a quote yet. They appear here as soon as a supplier replies.
      </div>
    );
  }
  const low = lowestId(rfqs);
  const fast = fastestId(rfqs);
  const sorted = rfqs
    .slice()
    .sort((a, b) => (quoteTotal(a) ?? Infinity) - (quoteTotal(b) ?? Infinity));

  return (
    <div className={`${CARD} overflow-x-auto`}>
      <table className="w-full min-w-[720px] text-left text-xs">
        <thead>
          <tr className="border-b border-slate-200 text-slate-500">
            {["Supplier", "Total", "Lead time", "Valid until", "Received", "Status", ""].map((h) => (
              <th key={h} className={`px-4 py-3 ${LABEL}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((rfq) => {
            const quote = rfq.quote!;
            const badge = quoteBadge(rfq);
            return (
              <tr key={rfq.id} className={`border-b border-slate-100 last:border-0 ${rfq.id === low ? "bg-green-50/60" : ""}`}>
                <td className="px-4 py-3.5">
                  <div className="font-medium text-slate-900">{rfq.supplier.businessName}</div>
                  <div className="font-mono text-[10px] text-slate-400">{rfq.referenceNumber}</div>
                </td>
                <td className="px-4 py-3.5">
                  <div className="font-mono font-semibold text-slate-900">
                    {quote.totalPrice == null ? "—" : formatMoney(quote.totalPrice, quoteCurrency(rfq))}
                  </div>
                  {rfq.id === low && <div className="mt-1"><Chip cls={GREEN}>Lowest</Chip></div>}
                </td>
                <td className="px-4 py-3.5">
                  <div className="font-mono text-slate-900">
                    {quote.leadTimeDays == null ? "—" : `${quote.leadTimeDays} ${quote.leadTimeDays === 1 ? "day" : "days"}`}
                  </div>
                  {rfq.id === fast && <div className="mt-1"><Chip cls={VIOLET}>Fastest</Chip></div>}
                </td>
                <td className="px-4 py-3.5 text-slate-700">{fmtDate(quote.validUntil)}</td>
                <td className="px-4 py-3.5 text-slate-700">{fmtDate(quote.createdAt)}</td>
                <td className="px-4 py-3.5">
                  <Chip cls={badge.cls}>{badge.label}</Chip>
                </td>
                <td className="px-4 py-3.5">
                  <div className="flex justify-end gap-2">
                    {rfq.order?.status === "pending" && (
                      <button onClick={() => onOpen(rfq.id, true)} className={BTN_PRIMARY}>
                        Pay now
                      </button>
                    )}
                    <button onClick={() => onOpen(rfq.id)} className={rfq.order ? BTN_OUTLINE : BTN_PRIMARY}>
                      {rfq.order ? "View order" : "Review & accept"}
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/* ================================================================== */
/* Order & docs tab                                                    */
/* ================================================================== */

const ORDER_STEPS = ["Order placed", "Payment confirmed", "Shipped", "Delivered"];

function OrderPanel({ ordered, onOpen }: { ordered: TaskRfq[]; onOpen: (id: string, pay?: boolean) => void }) {
  if (ordered.length === 0) {
    return (
      <div className={`${CARD} p-10 text-center text-sm text-slate-500`}>
        No order yet. Accept a quote and your order and payment details will appear here, with the full
        negotiation history kept on this request.
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {ordered.map((rfq) => {
        const status = rfq.order?.status;
        const doneCount = status === "pending" ? 1 : status === "shipped" ? 3 : status === "delivered" ? 4 : 2;
        const badge = quoteBadge(rfq);
        const total = rfq.quote?.totalPrice;
        return (
          <article key={rfq.id} className={`${CARD} p-6`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className={LABEL}>Awarded to</p>
                <h3 className="mt-0.5 text-lg font-bold tracking-tight text-slate-900">{rfq.supplier.businessName}</h3>
                <p className="font-mono text-[11px] text-slate-400">RFQ {rfq.referenceNumber}</p>
              </div>
              <Chip cls={badge.cls}>{badge.label}</Chip>
            </div>

            <ol className="mt-5 grid grid-cols-4 gap-2">
              {ORDER_STEPS.map((label, i) => (
                <li key={label} className="text-center">
                  <div
                    className={`mx-auto mb-1.5 h-1.5 rounded-full ${
                      i < doneCount ? "bg-green-500" : i === doneCount ? "bg-[#EA580C]" : "bg-slate-200"
                    }`}
                  />
                  <span className={`text-[11px] ${i < doneCount ? "text-slate-900" : "text-slate-400"}`}>{label}</span>
                </li>
              ))}
            </ol>

            <dl className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
              <div>
                <dt className={LABEL}>Order total</dt>
                <dd className="mt-0.5 font-mono text-sm font-semibold text-slate-900">
                  {total == null ? "—" : formatMoney(total, quoteCurrency(rfq))}
                </dd>
              </div>
              <div>
                <dt className={LABEL}>Lead time</dt>
                <dd className="mt-0.5 font-mono text-sm text-slate-900">
                  {rfq.quote?.leadTimeDays == null ? "—" : `${rfq.quote.leadTimeDays} days`}
                </dd>
              </div>
              <div>
                <dt className={LABEL}>Payment</dt>
                <dd className="mt-0.5 text-sm text-slate-900">{status === "pending" ? "Awaiting payment" : "Paid"}</dd>
              </div>
              <div>
                <dt className={LABEL}>Order status</dt>
                <dd className="mt-0.5 text-sm text-slate-900">{statusLabel(status ?? "unknown")}</dd>
              </div>
            </dl>

            <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
              {status === "pending" ? (
                <button onClick={() => onOpen(rfq.id, true)} className={BTN_PRIMARY}>
                  Pay now
                </button>
              ) : (
                <Link href={`/billing?highlight=${rfq.order!.id}`} className={BTN_PRIMARY}>
                  Invoices in Billing
                </Link>
              )}
              <button onClick={() => onOpen(rfq.id)} className={BTN_OUTLINE}>
                View order
              </button>
              <span className="ml-auto inline-flex items-center gap-1.5 text-[11px] text-slate-400">
                <FileText size={12} aria-hidden />
                Purchase order, invoice and receipts live in Billing
              </span>
            </div>
          </article>
        );
      })}
    </div>
  );
}