"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronRight, Check, Minus } from "lucide-react";

const RUNNING_LABEL: Record<string, string> = {
  extracting: "Understanding your request",
  sourcing: "Searching suppliers",
  comparing: "Comparing quotes",
};

/* eslint-disable @typescript-eslint/no-explicit-any */
export function AgentThinking({ status, state }: { status?: string; state?: any }) {
  const [open, setOpen] = useState(false);
  const startedAt = useRef<number | null>(null);
  const [seconds, setSeconds] = useState<number | null>(null);

  const running = !!status && status in RUNNING_LABEL;

  // Time how long the agent was visibly working in this session.
  useEffect(() => {
    if (running && startedAt.current === null) startedAt.current = Date.now();
    if (!running && startedAt.current !== null && seconds === null) {
      setSeconds(Math.max(1, Math.round((Date.now() - startedAt.current) / 1000)));
    }
  }, [running, seconds]);

  if (!status || status === "failed") return null;

  // While working: one shimmering line, like a chat "thinking" state.
  if (running) {
    return (
      <p className="shimmer-text text-sm font-medium" aria-live="polite">
        {RUNNING_LABEL[status]}…
      </p>
    );
  }

  // Derive the steps from data the page already has.
  const quotes: any[] = state?.lineItemQuotes ?? [];
  const itemCount = quotes.length;
  const supplierCount = new Set(
    quotes.flatMap((l) => l.topQuotes ?? []).map((q: any) => q.supplierId ?? q.supplierName)
  ).size;
  const planCount = (state?.recommendedPlan ? 1 : 0) + (state?.alternativePlans?.length ?? 0);
  const riskOn = !!state?.riskCheckStatus;

  const steps = [
    { label: "Understood your request", detail: `${itemCount} item${itemCount === 1 ? "" : "s"}`, ok: true },
    { label: "Searched for suppliers", detail: `${supplierCount} supplier${supplierCount === 1 ? "" : "s"} found`, ok: true },
    { label: "Compared quotes", detail: `${planCount} fulfilment plan${planCount === 1 ? "" : "s"} built`, ok: true },
    {
      label: riskOn ? "Checked route risk" : "Route risk check was off",
      detail: riskOn ? undefined : 'Turn on "Use supply chain risk analysis" to flag risky routes.',
      ok: riskOn,
    },
  ];

  return (
    <div className="text-xs text-neutral-500">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex items-center gap-1 font-medium transition hover:text-neutral-800"
      >
        <ChevronRight size={14} className={`transition-transform ${open ? "rotate-90" : ""}`} aria-hidden />
        {seconds ? `Thought for ${seconds}s` : "Thought process"}
      </button>

      {open && (
        <ul className="mt-2 space-y-2 border-l border-neutral-200 pl-4">
          {steps.map((s) => (
            <li key={s.label} className="flex items-start gap-2">
              {s.ok ? (
                <Check size={12} className="mt-0.5 text-green-600" />
              ) : (
                <Minus size={12} className="mt-0.5 text-neutral-400" />
              )}
              <span>
                <span className="text-neutral-700">{s.label}</span>
                {s.detail && <span className="block text-[11px] text-neutral-400">{s.detail}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}