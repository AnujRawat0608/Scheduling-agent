"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronRight, Minus } from "lucide-react";
import type { ProcurementSnapshot, RiskAssessment } from "../lib/procurementApi";

type AgentState = ProcurementSnapshot["state"];

function stageIndex(status?: string): number {
  if (!status || status === "extracting") return 0;
  if (status === "sourcing") return 1;
  if (status === "comparing") return 2;
  return 3; // finished: awaiting_approval, needs_info, rfq_sent, done...
}

function plural(n: number, word: string) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

interface Step {
  /** The stage at which this step appears (0 = reading, 1 = sourcing, 2 = comparing, 3 = finished). */
  stage: number;
  activeLabel: string;
  doneLabel: string;
  detail?: string;
  /** Shown with a neutral dash instead of a green tick (step was skipped or had no data). */
  muted?: boolean;
}

/** What the route-risk check did, taken from the risk fields already on the task. */
function riskStep(state?: AgentState): Step | null {
  const check = state?.riskCheckStatus;
  if (!check) return null;

  if (check === "skipped") {
    return {
      stage: 3,
      muted: true,
      activeLabel: "",
      doneLabel: "Route risk check was off",
      detail: "Turn on “Use supply chain risk analysis” to flag risky shipping routes.",
    };
  }
  if (check === "unavailable") {
    return {
      stage: 3,
      muted: true,
      activeLabel: "",
      doneLabel: "Route risk data was unavailable",
      detail: "The request continued without it.",
    };
  }

  const risks = Object.values(state?.riskAssessment ?? {}) as RiskAssessment[];
  const red = risks.filter((r) => r.overall_status === "red").length;
  const yellow = risks.filter((r) => r.overall_status === "yellow").length;
  const green = risks.filter((r) => r.overall_status === "green").length;
  const parts = [
    red > 0 && `${red} critical`,
    yellow > 0 && `${yellow} elevated`,
    green > 0 && `${green} clear`,
  ].filter(Boolean);

  return {
    stage: 3,
    activeLabel: "",
    doneLabel: "Checked shipping route risk",
    detail:
      risks.length > 0
        ? `${plural(risks.length, "supplier region")}: ${parts.join(" · ")}`
        : "No route data for these suppliers",
  };
}

// Details come from data already on the task snapshot, so nothing is invented.
function buildSteps(status?: string, state?: AgentState): Step[] {
  const items = state?.request?.lineItems ?? [];
  const lineQuotes = state?.lineItemQuotes ?? [];
  const matchedItems = lineQuotes.filter((l) => l.hasMatch).length;
  const supplierCount = new Set(lineQuotes.flatMap((l) => l.topQuotes.map((q) => q.supplierName))).size;
  const planCount = (state?.recommendedPlan ? 1 : 0) + (state?.alternativePlans?.length ?? 0);

  const itemNames =
    items
      .slice(0, 3)
      .map((i) => i.item)
      .join(", ") + (items.length > 3 ? ` +${items.length - 3} more` : "");

  const finalLabel =
    status === "needs_info"
      ? "Needs more information from you"
      : status === "rfq_sent" || status === "done"
        ? "Completed"
        : "Ready for your review";

  const steps: Step[] = [
    {
      stage: 0,
      activeLabel: "Reading your request and extracting items…",
      doneLabel: "Understood your request",
      detail: items.length > 0 ? `${plural(items.length, "item")}: ${itemNames}` : undefined,
    },
    {
      stage: 1,
      activeLabel: "Searching for suppliers…",
      doneLabel: "Searched for suppliers",
      detail:
        lineQuotes.length > 0
          ? `${plural(supplierCount, "supplier")} matched for ${matchedItems} of ${plural(lineQuotes.length, "item")}`
          : undefined,
    },
    {
      stage: 2,
      activeLabel: "Comparing price, lead time and deadline…",
      doneLabel: "Compared quotes",
      detail: planCount > 0 ? `${plural(planCount, "fulfilment plan")} built` : undefined,
    },
  ];

  const risk = riskStep(state);
  if (risk) steps.push(risk);

  steps.push({ stage: 3, activeLabel: finalLabel, doneLabel: finalLabel });
  return steps;
}

/** One-line recap shown next to the "Thought for Ns" label when collapsed. */
function headline(state?: AgentState): string {
  const items = state?.request?.lineItems ?? [];
  const lineQuotes = state?.lineItemQuotes ?? [];
  const supplierCount = new Set(lineQuotes.flatMap((l) => l.topQuotes.map((q) => q.supplierName))).size;
  const planCount = (state?.recommendedPlan ? 1 : 0) + (state?.alternativePlans?.length ?? 0);
  return [
    items.length > 0 && plural(items.length, "item"),
    supplierCount > 0 && `${plural(supplierCount, "supplier")} compared`,
    planCount > 0 && plural(planCount, "plan"),
  ]
    .filter(Boolean)
    .join(" · ");
}

export function AgentActivity({ status, state }: { status?: string; state?: AgentState }) {
  // Hooks first, before any early return.
  const [open, setOpen] = useState(false);
  const startedAt = useRef<number | null>(null);
  const [seconds, setSeconds] = useState<number | null>(null);

  const current = stageIndex(status);
  const finished = current >= 3;

  // Time how long the agent was visibly working in this session.
  useEffect(() => {
    if (!finished && startedAt.current === null) startedAt.current = Date.now();
    if (finished && startedAt.current !== null && seconds === null) {
      setSeconds(Math.max(1, Math.round((Date.now() - startedAt.current) / 1000)));
    }
  }, [finished, seconds]);

  // The page already shows its own failure message.
  if (status === "failed") return null;

  const steps = buildSteps(status, state);

  // WORKING: one shimmering line showing the current step, nothing else.
  if (!finished) {
    const step = steps.find((s) => s.stage === current);
    return (
      <>
        <style>{`
          .agent-shimmer {
            background: linear-gradient(90deg, rgba(115,115,115,.45) 25%, rgba(115,115,115,1) 50%, rgba(115,115,115,.45) 75%);
            background-size: 200% 100%;
            -webkit-background-clip: text;
            background-clip: text;
            color: transparent;
            animation: agent-shimmer 1.6s linear infinite;
          }
          @keyframes agent-shimmer { to { background-position: -200% 0; } }
        `}</style>
        <p className="agent-shimmer text-sm font-medium" aria-live="polite">
          {step?.activeLabel ?? "Working on your request…"}
        </p>
      </>
    );
  }

  // FINISHED: a tiny collapsed line. The steps are only shown if the buyer opens it.
  const recap = headline(state);
  return (
    <div className="text-xs text-neutral-500">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex items-center gap-1 font-medium transition hover:text-neutral-800"
      >
        <ChevronRight size={14} className={`transition-transform ${open ? "rotate-90" : ""}`} aria-hidden />
        {seconds ? `Thought for ${seconds}s` : "Thought process"}
        {recap && <span className="font-normal text-neutral-400">· {recap}</span>}
      </button>

      {open && (
        <ol className="mt-3 space-y-2.5 border-l border-neutral-200 pl-4">
          {steps.map((step, i) => {
            if (step.stage > current) return null;
            return (
              <li key={i} className="flex items-start gap-2.5">
                <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center">
                  {step.muted ? (
                    <span className="flex h-4 w-4 items-center justify-center rounded-full bg-neutral-200 text-neutral-500">
                      <Minus size={10} strokeWidth={3} />
                    </span>
                  ) : (
                    <span className="flex h-4 w-4 items-center justify-center rounded-full bg-green-500 text-white">
                      <Check size={10} strokeWidth={3} />
                    </span>
                  )}
                </span>
                <div className="min-w-0">
                  <p className={`text-xs ${step.muted ? "text-neutral-500" : "text-neutral-600"}`}>
                    {step.doneLabel}
                  </p>
                  {step.detail && <p className="mt-0.5 text-[11px] text-neutral-400">{step.detail}</p>}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}