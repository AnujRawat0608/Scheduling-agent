"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { hasProcurerToken } from "../../lib/procurerAuthApi";
import { formatMoney } from "../../lib/format";
import {
  listPlans, getPlan, createPlan, updateItem, removeItem, approvePlan, type PlanItem,
} from "../../lib/planningApi";

const field =
  "h-8 rounded-lg border border-neutral-200 bg-white px-2 text-xs text-neutral-900 outline-none focus:border-[#EA580C] focus:ring-2 focus:ring-[#EA580C]/20";

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

const format = (day: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-IN", { ...options, timeZone: "UTC" });

function flagFor(orderBy: string | null | undefined) {
  if (!orderBy) return null;
  const daysLeft = (Date.parse(orderBy) - Date.parse(today())) / 86_400_000;
  if (daysLeft < 0) return { label: "Late", cls: "bg-red-100 text-red-700" };
  if (daysLeft <= 7) return { label: "Order this week", cls: "bg-amber-100 text-amber-800" };
  return { label: "On track", cls: "bg-green-100 text-green-700" };
}

export default function PlanningPage() {
  const router = useRouter();
  const [authed, setAuthed] = useState(false);

  useEffect(() => {
    if (hasProcurerToken()) setAuthed(true);
    else router.replace("/procurement/login");
  }, [router]);

  return authed ? <Planner /> : null;
}

function Planner() {
  const qc = useQueryClient();
  const [text, setText] = useState("");
  // A reminder email links here with ?plan=<id>.
  const [planId, setPlanId] = useState(() => new URLSearchParams(window.location.search).get("plan") ?? "");

  const plans = useQuery({ queryKey: ["plans"], queryFn: listPlans });
  const detail = useQuery({
    queryKey: ["plan", planId],
    queryFn: () => getPlan(planId),
    enabled: !!planId,
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["plans"] });
    qc.invalidateQueries({ queryKey: ["plan", planId] });
  };

  const create = useMutation({
    mutationFn: createPlan,
    onSuccess: (res) => {
      setText("");
      setPlanId(res.plan.id);
      qc.invalidateQueries({ queryKey: ["plans"] });
    },
  });
  const edit = useMutation({
    mutationFn: (v: { id: string; quantity?: number; needBy?: string }) =>
      updateItem(planId, v.id, { quantity: v.quantity, needBy: v.needBy }),
    onSettled: refresh,
  });
  const remove = useMutation({ mutationFn: (id: string) => removeItem(planId, id), onSettled: refresh });
  const approve = useMutation({ mutationFn: () => approvePlan(planId), onSettled: refresh });

  const items = detail.data?.items ?? [];
  const approved = detail.data?.plan.status === "approved";
  const incomplete = items.filter((i) => !i.quantity || !i.needBy).length;
  const error = (create.error ?? plans.error ?? detail.error ?? edit.error ?? remove.error ?? approve.error) as Error | null;

  // Items grouped by the month they must be ordered in. Undated items come first.
  const months = new Map<string, PlanItem[]>();
  [...items]
    .sort((a, b) => (a.orderBy ?? "").localeCompare(b.orderBy ?? ""))
    .forEach((i) => {
      const key = i.orderBy ? format(i.orderBy, { month: "long", year: "numeric" }) : "Needs a date";
      months.set(key, [...(months.get(key) ?? []), i]);
    });

  return (
    <div className="min-h-[calc(100vh-3.5rem)] bg-slate-100 px-6 py-10">
      <div className="mx-auto max-w-4xl space-y-6">
        <h1 className="text-3xl font-medium tracking-tight text-neutral-900">What are you planning to build?</h1>

        <div className="rounded-2xl border border-neutral-200 bg-white p-3">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={4}
            maxLength={20000}
            aria-label="Your plan"
            placeholder="Example: 200 ESP32 boards by 15 March, 200 enclosures by 1 April, 500 LiPo batteries by May."
            className="w-full resize-y bg-transparent p-2 text-sm text-neutral-900 outline-none"
          />
          <div className="flex justify-end">
            <button
              onClick={() => create.mutate(text)}
              disabled={!text.trim() || create.isPending}
              className="rounded-lg bg-[#EA580C] px-4 py-2 text-xs font-medium text-white disabled:opacity-40"
            >
              {create.isPending ? "Building your schedule…" : "Build schedule"}
            </button>
          </div>
        </div>

        {error && <p role="alert" className="text-sm text-red-600">{error.message}</p>}

        {!!plans.data?.length && (
          <select value={planId} onChange={(e) => setPlanId(e.target.value)} aria-label="Saved plans" className={`${field} max-w-full`}>
            <option value="">Open a saved plan</option>
            {plans.data.map((p) => (
              <option key={p.id} value={p.id}>{p.title} ({p.status})</option>
            ))}
          </select>
        )}

        {detail.isLoading && <p className="text-sm text-neutral-500">Loading plan…</p>}

        {[...months].map(([month, rows]) => (
          <section key={month}>
            <h2 className="mb-2 text-sm font-semibold text-neutral-900">{month}</h2>
            <ul className="divide-y divide-neutral-200 rounded-xl border border-neutral-200 bg-white">
              {rows.map((i) => {
                const late = !!i.orderBy && i.orderBy < today();
                const flag = flagFor(i.orderBy);
                const request = `We need ${i.quantity} units of ${i.item} by ${i.needBy}.`;
                return (
                  <li key={i.id} className="flex flex-wrap items-center gap-4 p-4">
                    <div className="w-20">
                      <p className={`text-lg font-semibold ${late ? "text-red-600" : "text-neutral-900"}`}>
                        {i.orderBy ? format(i.orderBy, { day: "numeric", month: "short" }) : "—"}
                      </p>
                      <p className="text-[11px] text-neutral-500">Order by</p>
                    </div>

                    <div className="min-w-[180px] flex-1">
                      <p className="text-sm font-medium text-neutral-900">
                        {i.item}
                        {flag && (
                          <span className={`ml-2 rounded-full px-2 py-0.5 text-[10px] font-medium ${flag.cls}`}>
                            {flag.label}
                          </span>
                        )}
                      </p>
                      <p className="text-[11px] text-neutral-500">
                        {i.leadTimeDays} {i.leadTimeDays === 1 ? "day" : "days"} lead time
                        {i.leadTimeAssumed ? " (estimate, no supplier match)" : ""}
                        {i.indicativeTotal && `, about ${formatMoney(Number(i.indicativeTotal), "INR")}`}
                      </p>
                    </div>

                    <label className="text-[11px] text-neutral-500">
                      Quantity
                      <input
                        key={`q-${i.quantity}`}
                        type="number"
                        min={1}
                        defaultValue={i.quantity ?? ""}
                        onBlur={(e) => {
                          const n = Number(e.target.value);
                          if (e.target.value && n !== i.quantity) edit.mutate({ id: i.id, quantity: n });
                        }}
                        className={`${field} block w-24`}
                      />
                    </label>
                    <label className="text-[11px] text-neutral-500">
                      Need by
                      <input
                        key={`d-${i.needBy}`}
                        type="date"
                        min={today()}
                        defaultValue={i.needBy ?? ""}
                        onBlur={(e) => {
                          const v = e.target.value;
                          if (v && v !== i.needBy) edit.mutate({ id: i.id, needBy: v });
                        }}
                        className={`${field} block`}
                      />
                    </label>
                    {i.quantity && i.needBy && (
                      <Link
                        href={`/procurement/new?prefill=${encodeURIComponent(request)}`}
                        className="rounded-lg border border-[#EA580C] px-3 py-1.5 text-[11px] font-medium text-[#EA580C]"
                      >
                        Start request
                      </Link>
                    )}
                    <button
                      onClick={() => window.confirm(`Remove ${i.item} from this plan?`) && remove.mutate(i.id)}
                      className="text-[11px] font-medium text-neutral-500 hover:text-red-600"
                    >
                      Remove
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}

        {items.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-neutral-500">
              {incomplete > 0
                ? `Add a quantity and need-by date to ${incomplete} item${incomplete === 1 ? "" : "s"} to approve.`
                : "Approve to get an email 3 days before each order-by date. Nothing is sent to suppliers."}
            </p>
            <button
              onClick={() => approve.mutate()}
              disabled={approved || incomplete > 0 || approve.isPending}
              className="rounded-lg bg-[#EA580C] px-4 py-2 text-xs font-medium text-white disabled:opacity-40"
            >
              {approved ? "Plan approved" : "Approve plan"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}