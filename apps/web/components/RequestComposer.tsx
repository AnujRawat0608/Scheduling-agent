"use client";

// Put this file at apps/web/components/RequestComposer.tsx
//
// The request box for /procurement/new, redesigned to feel like Claude's:
//  - one calm input in the middle of the page, with a short greeting
//  - attachments and extra tools live behind a "+" menu
//  - Prioritise / Search / Supplier from / risk analysis live behind one "Options" popover
//  - anything changed from the default shows as a small chip, so nothing is hidden by accident
//
// It holds no business logic. page.tsx keeps all the state and passes it in.
//
// Changes in this version:
//  - Both popovers ("+" menu and Options) open ABOVE the input, so they are never cut off.
//  - The Options popover has a max height and scrolls inside itself on short screens.
//  - Picking a Prioritise or Search option closes the popover.
//    (Countries and the risk checkbox stay open because they are multi-step.)

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowUp,
  Calculator,
  ChevronDown,
  Paperclip,
  Plus,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { COUNTRIES } from "../lib/countries";

type Priority = "balanced" | "cheapest" | "fastest";
type SearchScope = "registered" | "both" | "web";

export type ComposerExample = { label: string; text: string; scope: SearchScope };

type Props = {
  /** true once a request has been sent: hides the greeting and examples */
  compact: boolean;

  text: string;
  onTextChange: (v: string) => void;
  onSubmit: () => void;
  canSubmit: boolean;
  isSending: boolean;

  attachedFile: { name: string; items?: number } | null;
  onAttachClick: () => void;
  onRemoveFile: () => void;
  fileError: string | null;

  priority: Priority;
  onPriorityChange: (p: Priority) => void;
  scope: SearchScope;
  onScopeChange: (s: SearchScope) => void;
  usedScopes: string[];
  scopeUsed: boolean;
  allUsed: boolean;

  countries: string[];
  onCountriesChange: (c: string[]) => void;

  useRiskAnalysis: boolean;
  onRiskChange: (v: boolean) => void;
  isLoadingBuyer: boolean;
  buyerCountry: string;
  needsCountry: boolean;
  onSaveCountry: (country: string) => void;
  savingCountry: boolean;
  saveCountryError: string | null;

  sendError: string | null;
  hasDatePlaceholder: boolean;

  examples: ComposerExample[];
  onPickExample: (e: ComposerExample) => void;
};

const PRIORITIES: { value: Priority; label: string }[] = [
  { value: "balanced", label: "Balanced" },
  { value: "cheapest", label: "Cheapest" },
  { value: "fastest", label: "Fastest" },
];

const SCOPES: { value: SearchScope; label: string; hint: string }[] = [
  { value: "registered", label: "Registered suppliers", hint: "Verified, with quotes" },
  { value: "both", label: "Registered + web", hint: "Web results are unverified" },
  { value: "web", label: "Web only", hint: "Product name works best" },
];

const focusRing =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EA580C]";

function Segment({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${focusRing} ${
        active
          ? "border-[#EA580C] bg-[#EA580C]/10 text-[#EA580C]"
          : "border-neutral-200 text-neutral-700 hover:border-neutral-300"
      }`}
    >
      {children}
    </button>
  );
}

function OptionLabel({ children }: { children: React.ReactNode }) {
  return <p className="mb-2 text-[11px] font-medium text-neutral-500">{children}</p>;
}

/** Supplier country filter, shown inline inside the Options popover. Nothing selected = worldwide. */
function CountryPicker({
  value,
  onChange,
}: {
  value: string[];
  onChange: (v: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const toggle = (c: string) =>
    onChange(value.includes(c) ? value.filter((x) => x !== c) : [...value, c]);

  const q = query.trim().toLowerCase();
  const options = q
    ? COUNTRIES.filter((c) => c.toLowerCase().includes(q))
    : [...value, ...COUNTRIES.filter((c) => !value.includes(c))]; // selected ones first

  const label =
    value.length === 0 ? "Worldwide" : value.length <= 2 ? value.join(", ") : `${value.length} countries`;

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={`flex h-9 w-full items-center justify-between rounded-lg border border-neutral-200 px-3 text-left text-xs font-medium text-neutral-900 transition hover:border-neutral-300 ${focusRing}`}
      >
        <span className="truncate">{label}</span>
        <ChevronDown
          size={14}
          className={`shrink-0 text-neutral-400 transition-transform ${open ? "rotate-180" : ""}`}
          aria-hidden
        />
      </button>

      {open && (
        <div className="mt-2 rounded-lg border border-neutral-200 p-2">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search countries…"
            aria-label="Search countries"
            className="mb-2 h-8 w-full rounded-md border border-neutral-200 bg-transparent px-2 text-xs text-neutral-900 outline-none focus:border-[#EA580C]"
          />
          <ul className="max-h-40 overflow-y-auto">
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
            <span className="text-neutral-400">
              {value.length === 0 ? "Worldwide" : `${value.length} selected`}
            </span>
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

export function RequestComposer(p: Props) {
  const [menuOpen, setMenuOpen] = useState(false); // the "+" menu
  const [optionsOpen, setOptionsOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  // Where the popovers open (above or below the input) and how tall they may be.
  const [place, setPlace] = useState<{ up: boolean; maxH: number }>({ up: true, maxH: 420 });
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Close either popover on outside click or Esc.
  useEffect(() => {
    if (!menuOpen && !optionsOpen) return;
    const closeAll = () => {
      setMenuOpen(false);
      setOptionsOpen(false);
    };
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) closeAll();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeAll();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen, optionsOpen]);

  // Pick whichever side of the input has more room, and cap the popover to that room.
  const measure = () => {
    const el = wrapRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const HEADER = 80; // sticky top bar
    const above = r.top - HEADER - 12;
    const below = window.innerHeight - r.bottom - 12;
    const up = above >= below;
    setPlace({ up, maxH: Math.max(220, Math.floor(up ? above : below)) });
  };

  // The input grows with the text, up to about 240px.
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [p.text]);

  // Small chips for anything changed from the defaults, so a hidden setting is never a surprise.
  const chips: string[] = [];
  if (p.priority !== "balanced") chips.push(p.priority === "cheapest" ? "Cheapest" : "Fastest");
  if (p.scope !== "registered") chips.push(p.scope === "both" ? "Registered + web" : "Web only");
  if (p.countries.length > 0) {
    chips.push(p.countries.length <= 2 ? p.countries.join(", ") : `${p.countries.length} countries`);
  }
  if (p.useRiskAnalysis) chips.push("Risk analysis");

  // One-line notices under the box.
  const notes: { text: string; tone: "info" | "warn" | "error" }[] = [];
  if (p.sendError) notes.push({ text: p.sendError, tone: "error" });
  if (p.fileError) notes.push({ text: p.fileError, tone: "error" });
  if (p.hasDatePlaceholder) {
    notes.push({ text: "Replace [Date] with the date you need the items by.", tone: "warn" });
  }
  if (p.scopeUsed && !p.allUsed && !p.isSending) {
    notes.push({
      text: "You've used this search type. Pick another one, or sign up for unlimited searches.",
      tone: "warn",
    });
  }
  if (p.scope !== "registered") {
    notes.push({
      text: "Web results are unverified and slower to load. Confirm prices with the supplier.",
      tone: "info",
    });
  }
  if (p.countries.length > 0) {
    notes.push({ text: "Suppliers whose country can't be confirmed are hidden.", tone: "info" });
  }

  const placeholder = p.allUsed
    ? "Sign up to run another search"
    : p.attachedFile
      ? "Add any instructions for this BOM…"
      : "Describe the part, the quantity and the date it has to land…";

  return (
    <div className={`mx-auto w-full ${p.compact ? "max-w-[820px]" : "max-w-[720px] pt-[8vh]"}`}>
      {!p.compact && (
        <div className="mb-8 text-center">
          <h1 className="text-3xl font-medium tracking-tight text-neutral-900 md:text-[34px]">
            What do you need to source today?
          </h1>
          <p className="mt-2 text-sm text-neutral-500">
            Metis finds suppliers, compares them, and waits for your approval.
          </p>
        </div>
      )}

      <div ref={wrapRef} className="relative">
        <div className="rounded-3xl border border-neutral-200 bg-white p-3 shadow-sm transition focus-within:border-neutral-300">
          {p.attachedFile && (
            <div className="mb-2 flex items-center justify-between rounded-xl bg-neutral-50 px-3 py-2">
              <span className="flex min-w-0 items-center gap-2 text-xs text-neutral-700">
                <Paperclip size={13} className="shrink-0" />
                <span className="truncate">{p.attachedFile.name}</span>
                {p.attachedFile.items ? (
                  <span className="shrink-0 text-neutral-400">
                    · {p.attachedFile.items} {p.attachedFile.items === 1 ? "item" : "items"}
                  </span>
                ) : null}
              </span>
              <button
                type="button"
                onClick={p.onRemoveFile}
                aria-label="Remove file"
                className={`rounded text-neutral-400 hover:text-neutral-700 ${focusRing}`}
              >
                <X size={14} />
              </button>
            </div>
          )}

          <textarea
            ref={textareaRef}
            value={p.text}
            onChange={(e) => p.onTextChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                p.onSubmit();
              }
            }}
            disabled={p.allUsed}
            rows={p.compact ? 1 : 2}
            aria-label="Procurement request"
            placeholder={placeholder}
            className="block w-full resize-none bg-transparent px-2 py-1.5 text-[15px] leading-relaxed text-neutral-900 outline-none placeholder:text-neutral-400"
          />

          <div className="mt-2 flex items-center justify-between gap-3">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              {/* "+" menu: attach a file and other tools */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    measure();
                    setMenuOpen((o) => !o);
                    setOptionsOpen(false);
                  }}
                  aria-label="Add a file or open a tool"
                  aria-expanded={menuOpen}
                  className={`flex h-8 w-8 items-center justify-center rounded-full border border-neutral-200 text-neutral-600 transition hover:border-neutral-300 hover:text-neutral-900 ${focusRing}`}
                >
                  <Plus size={16} />
                </button>
                {menuOpen && (
                  <div
                    className={`absolute left-0 z-30 w-64 overflow-y-auto rounded-xl border border-neutral-200 bg-white p-1 shadow-lg ${
                      place.up ? "bottom-full mb-2" : "top-full mt-2"
                    }`}
                    style={{ maxHeight: place.maxH }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        p.onAttachClick();
                      }}
                      className="flex w-full items-start gap-3 rounded-lg px-3 py-2 text-left hover:bg-neutral-50"
                    >
                      <Paperclip size={15} className="mt-0.5 shrink-0 text-neutral-500" />
                      <span>
                        <span className="block text-xs font-medium text-neutral-900">Attach a BOM file</span>
                        <span className="block text-[11px] text-neutral-500">.xlsx, .csv or .txt</span>
                      </span>
                    </button>
                    <Link
                      href="/tariff"
                      className="flex items-start gap-3 rounded-lg px-3 py-2 hover:bg-neutral-50"
                    >
                      <Calculator size={15} className="mt-0.5 shrink-0 text-neutral-500" />
                      <span>
                        <span className="block text-xs font-medium text-neutral-900">Tariff estimator</span>
                        <span className="block text-[11px] text-neutral-500">Estimate duties before you order</span>
                      </span>
                    </Link>
                    <div
                      aria-disabled="true"
                      className="flex cursor-not-allowed items-start gap-3 rounded-lg px-3 py-2 opacity-50"
                    >
                      <span className="mt-0.5 h-[15px] w-[15px] shrink-0" aria-hidden />
                      <span>
                        <span className="block text-xs font-medium text-neutral-900">From your PLM</span>
                        <span className="block text-[11px] text-neutral-500">Not connected yet</span>
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* Options button */}
              <button
                type="button"
                onClick={() => {
                  measure();
                  setOptionsOpen((o) => !o);
                  setMenuOpen(false);
                }}
                aria-expanded={optionsOpen}
                className={`flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition ${focusRing} ${
                  optionsOpen
                    ? "border-neutral-300 text-neutral-900"
                    : "border-neutral-200 text-neutral-600 hover:border-neutral-300 hover:text-neutral-900"
                }`}
              >
                <SlidersHorizontal size={13} />
                Options
              </button>

              {chips.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => {
                    measure();
                    setOptionsOpen(true);
                    setMenuOpen(false);
                  }}
                  className={`h-8 rounded-full bg-[#EA580C]/10 px-3 text-xs font-medium text-[#EA580C] transition hover:bg-[#EA580C]/20 ${focusRing}`}
                >
                  {c}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={p.onSubmit}
              disabled={p.isSending || !p.canSubmit}
              aria-label="Send"
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#EA580C] text-white transition hover:bg-[#EA580C]/90 disabled:opacity-40 ${focusRing}`}
            >
              <ArrowUp size={17} />
            </button>
          </div>
        </div>

        {/* Options popover: wide and compact, opens on the side with more room, scrolls if still too tall */}
        {optionsOpen && (
          <div
            role="dialog"
            aria-label="Request options"
            style={{ maxHeight: place.maxH }}
            className={`absolute left-0 z-30 w-[min(560px,100%)] space-y-4 overflow-y-auto rounded-2xl border border-neutral-200 bg-white p-4 shadow-lg ${
              place.up ? "bottom-full mb-2" : "top-full mt-2"
            }`}
          >
            <div>
              <OptionLabel>Prioritise</OptionLabel>
              <div className="flex flex-wrap gap-2">
                {PRIORITIES.map((o) => (
                  <Segment
                    key={o.value}
                    active={p.priority === o.value}
                    onClick={() => {
                      p.onPriorityChange(o.value);
                      setOptionsOpen(false);
                    }}
                  >
                    {o.label}
                  </Segment>
                ))}
              </div>
            </div>

            <div>
              <OptionLabel>Search</OptionLabel>
              <div className="flex flex-wrap gap-2">
                {SCOPES.map((o) => (
                  <Segment
                    key={o.value}
                    active={p.scope === o.value}
                    onClick={() => {
                      p.onScopeChange(o.value);
                      setOptionsOpen(false);
                    }}
                  >
                    {o.label}
                    {p.usedScopes.includes(o.value) && (
                      <span className="ml-1.5 font-normal text-neutral-400">· used</span>
                    )}
                  </Segment>
                ))}
              </div>
              <p className="mt-2 text-[11px] text-neutral-500">
                {SCOPES.find((o) => o.value === p.scope)?.hint}
              </p>
            </div>

            <div>
              <OptionLabel>Supplier from</OptionLabel>
              <CountryPicker value={p.countries} onChange={p.onCountriesChange} />
            </div>

            <div className="border-t border-neutral-100 pt-3">
              <label className="flex cursor-pointer items-center gap-2.5 text-xs font-medium text-neutral-800">
                <input
                  type="checkbox"
                  checked={p.useRiskAnalysis}
                  onChange={(e) => p.onRiskChange(e.target.checked)}
                  className="h-4 w-4 cursor-pointer accent-[#EA580C]"
                />
                Use supply chain risk analysis (beta)
              </label>

              {p.useRiskAnalysis && (
                <div className="mt-3 space-y-2 text-[11px] text-neutral-500">
                  {p.isLoadingBuyer && <p>Loading your profile…</p>}

                  {p.buyerCountry && (
                    <p>
                      Delivering to <span className="font-medium text-neutral-900">{p.buyerCountry}</span>{" "}
                      (from your profile)
                    </p>
                  )}

                  {/* Only for buyers who registered before country was collected. */}
                  {p.needsCountry && (
                    <div className="space-y-1.5">
                      <select
                        value=""
                        onChange={(e) => e.target.value && p.onSaveCountry(e.target.value)}
                        aria-label="Your country"
                        className="h-8 w-full rounded-lg border border-neutral-200 bg-transparent px-2 text-xs text-neutral-900 outline-none focus:border-[#EA580C]"
                      >
                        <option value="">Select your country</option>
                        {COUNTRIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                      <p className="text-amber-700">
                        {p.savingCountry
                          ? "Saving your country…"
                          : "Add your country to use route risk analysis. It is saved to your profile and used as the delivery destination."}
                      </p>
                    </div>
                  )}
                  {p.saveCountryError && <p className="text-red-600">{p.saveCountryError}</p>}

                  <p className="text-neutral-400">
                    Based on public news and manually assessed ratings while live data feeds are being
                    connected. May be incomplete. Shipments within the same country are not analysed.
                  </p>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {notes.length > 0 && (
        <ul className="mt-3 space-y-1 px-2">
          {notes.map((n) => (
            <li
              key={n.text}
              className={`text-[11px] ${
                n.tone === "error" ? "text-red-600" : n.tone === "warn" ? "text-amber-700" : "text-neutral-500"
              }`}
            >
              {n.text}
            </li>
          ))}
        </ul>
      )}

      {/* Example prompts: only before the first request */}
      {!p.compact && p.examples.length > 0 && !p.allUsed && (
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          {p.examples.map((ex) => (
            <button
              key={ex.label}
              type="button"
              onClick={() => p.onPickExample(ex)}
              className={`rounded-full border border-neutral-200 px-3.5 py-1.5 text-xs text-neutral-600 transition hover:border-neutral-300 hover:text-neutral-900 ${focusRing}`}
            >
              {ex.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}