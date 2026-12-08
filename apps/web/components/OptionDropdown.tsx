"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";

export type Opt = { value: string; label: string; hint?: string };

export function OptionDropdown({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: Opt[];
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // Close on outside click or Esc
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const current = options.find((o) => o.value === value);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="flex items-center gap-1.5 rounded-full border border-neutral-200 px-3 py-1.5 text-xs font-medium text-neutral-700 transition hover:border-neutral-400 dark:border-white/15 dark:text-white/80 dark:hover:border-white/40"
      >
        <span className="text-neutral-500 dark:text-white/50">{label}:</span>
        {current?.label}
        <ChevronDown size={14} aria-hidden />
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute left-0 top-full z-50 mt-2 min-w-[220px] rounded-xl border border-neutral-200 bg-white p-1 shadow-lg dark:border-white/15 dark:bg-neutral-950"
        >
          {options.map((o) => (
            <button
              key={o.value}
              type="button"
              role="option"
              aria-selected={o.value === value}
              onClick={() => {
                onChange(o.value);
                setOpen(false);
              }}
              className="flex w-full items-start justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs hover:bg-neutral-100 dark:hover:bg-white/10"
            >
              <span>
                <span className="block font-medium">{o.label}</span>
                {o.hint && (
                  <span className="block text-[11px] text-neutral-500 dark:text-white/50">
                    {o.hint}
                  </span>
                )}
              </span>
              {o.value === value && <Check size={14} aria-hidden />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}