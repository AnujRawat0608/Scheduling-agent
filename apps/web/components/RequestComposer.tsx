"use client";

// Put this file at apps/web/components/RequestComposer.tsx
//
// The request box for /procurement/new.
//
// Changes in this version:
//  - The single "Options" popover is gone. Prioritise, Search, Supplier from and Risk analysis
//    are now four separate buttons in the bar, next to "+". Each opens only its own choices.
//  - Each button shows its current value (e.g. "Search: Registered suppliers"), so the old
//    "changed from default" chips are no longer needed and were removed.
//  - Only one dropdown is open at a time. Opening one closes the others.
//  - Dropdowns open above or below the input, whichever side has more room, and scroll if short.
//  - NEW: a "Nearby" button (Anywhere / My state / My city) sits between "Supplier from" and
//    "Risk analysis". It also lets the buyer save a delivery pincode, city and state.
//
// It holds no business logic. page.tsx keeps all the state and passes it in.
// The Nearby props are new (nearby, onNearbyChange, buyerCity, buyerState, buyerPincode,
// needsLocation, onSaveLocation, savingLocation, saveLocationError), so page.tsx must pass them.

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUp, Calculator, Check, ChevronDown, Paperclip, Plus, X, MapPin } from "lucide-react";
import { COUNTRIES } from "../lib/countries";

type Priority = "balanced" | "cheapest" | "fastest";
type SearchScope = "registered" | "both" | "web";

type NearbyScope = "anywhere" | "state" | "city";

type PanelName = "menu" | "priority" | "scope" | "countries" | "nearby" | "risk";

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

  nearby: NearbyScope;
  onNearbyChange: (n: NearbyScope) => void;
  buyerCity: string;
  buyerState: string;
  buyerPincode: string;
  needsLocation: boolean;
  onSaveLocation: (pincode: string) => void;
  savingLocation: boolean;
  saveLocationError: string | null;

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

const PRIORITIES: { value: Priority; label: string; hint: string }[] = [
  { value: "balanced", label: "Balanced", hint: "Weighs price and lead time" },
  { value: "cheapest", label: "Cheapest", hint: "Lowest total cost first" },
  { value: "fastest", label: "Fastest", hint: "Shortest lead time first" },
];

const SCOPES: { value: SearchScope; label: string; hint: string }[] = [
  { value: "registered", label: "Registered suppliers", hint: "Verified, with quotes" },
  { value: "both", label: "Registered + web", hint: "Web results are unverified" },
  { value: "web", label: "Web only", hint: "Product name works best" },
];

const NEARBY: { value: NearbyScope; label: string; hint: string }[] = [
  { value: "anywhere", label: "Anywhere", hint: "No distance filter" },
  { value: "state", label: "My state", hint: "Suppliers in your state, easier freight" },
  { value: "city", label: "My city", hint: "Same-city suppliers, fastest delivery" },
];

const focusRing =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EA580C]";

/** One button in the bar plus the dropdown it opens. */
function ChipMenu({
  label,
  value,
  highlighted = false,
  open,
  onToggle,
  placeUp,
  maxH,
  align = "left",
  widthClass = "w-72",
  children,
}: {
  label: string;
  value: string;
  /** orange text when the setting is changed from its default */
  highlighted?: boolean;
  open: boolean;
  onToggle: () => void;
  placeUp: boolean;
  maxH: number;
  align?: "left" | "right";
  widthClass?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="relative">
      <button
        type="button"
        onClick={onToggle}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={`flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition ${focusRing} ${
          open
            ? "border-neutral-300 text-neutral-900"
            : "border-neutral-200 text-neutral-600 hover:border-neutral-300 hover:text-neutral-900"
        }`}
      >
        <span className="text-neutral-400">{label}:</span>
        <span className={highlighted ? "text-[#EA580C]" : ""}>{value}</span>
        <ChevronDown
          size={13}
          className={`shrink-0 text-neutral-400 transition-transform ${open ? "rotate-180" : ""}`}
          aria-hidden
        />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={label}
          style={{ maxHeight: maxH }}
          className={`absolute z-30 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-xl border border-neutral-200 bg-white p-1.5 shadow-lg ${widthClass} ${
            align === "right" ? "right-0" : "left-0"
          } ${placeUp ? "bottom-full mb-2" : "top-full mt-2"}`}
        >
          {children}
        </div>
      )}
    </div>
  );
}

/** A single choice row inside a dropdown. */
function ChoiceRow({
  selected,
  onClick,
  label,
  hint,
  badge,
}: {
  selected: boolean;
  onClick: () => void;
  label: string;
  hint?: string;
  badge?: string;
}) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      onClick={onClick}
      className="flex w-full items-start justify-between gap-3 rounded-lg px-3 py-2 text-left hover:bg-neutral-50"
    >
      <span>
        <span className="block text-xs font-medium text-neutral-900">
          {label}
          {badge && <span className="ml-1.5 font-normal text-neutral-400">· {badge}</span>}
        </span>
        {hint && <span className="block text-[11px] text-neutral-500">{hint}</span>}
      </span>
      {selected && <Check size={14} className="mt-0.5 shrink-0 text-[#EA580C]" aria-hidden />}
    </button>
  );
}

/** Supplier country filter. Nothing selected = worldwide. Stays open so several countries can be ticked. */
function CountryPanel({
  value,
  onChange,
}: {
  value: string[];
  onChange: (v: string[]) => void;
}) {
  const [query, setQuery] = useState("");

  const toggle = (c: string) =>
    onChange(value.includes(c) ? value.filter((x) => x !== c) : [...value, c]);

  const q = query.trim().toLowerCase();
  const options = q
    ? COUNTRIES.filter((c) => c.toLowerCase().includes(q))
    : [...value, ...COUNTRIES.filter((c) => !value.includes(c))]; // selected ones first

  return (
    <div className="p-1.5">
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search countries…"
        aria-label="Search countries"
        autoFocus
        className="mb-2 h-8 w-full rounded-md border border-neutral-200 bg-transparent px-2 text-xs text-neutral-900 outline-none focus:border-[#EA580C]"
      />
      <ul className="max-h-48 overflow-y-auto">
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
  );
}

/** Nearby filter (Anywhere / My state / My city) plus the saved delivery location. */
function NearbyPanel(p: {
  value: NearbyScope;
  onChange: (n: NearbyScope) => void;
  city: string;
  state: string;
  pincode: string;
  needsLocation: boolean;
  saving: boolean;
  error: string | null;
  onSave: (pincode: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [pin, setPin] = useState(p.pincode);
  const [city, setCity] = useState(p.city);
  const [state, setState] = useState(p.state);

  // The buyer profile can load after this panel is created, so keep the fields in step with it
  // (but never overwrite what the buyer is typing).
  useEffect(() => {
    if (!editing) {
      setPin(p.pincode);
      setCity(p.city);
      setState(p.state);
    }
  }, [p.pincode, p.city, p.state, editing]);

  const hasLocation = !!(p.city && p.state);
  const showForm = editing || (p.value !== "anywhere" && !hasLocation);
  const valid = /^\d{6}$/.test(pin) && city.trim() && state.trim();

  return (
    <div>
      <div role="listbox" aria-label="Nearby">
        {NEARBY.map((o) => (
          <ChoiceRow
            key={o.value}
            selected={p.value === o.value}
            label={o.label}
            hint={o.hint}
            onClick={() => p.onChange(o.value)}
          />
        ))}
      </div>

      <div className="mt-1 border-t border-neutral-100 p-2.5 text-[11px] text-neutral-500">
        {hasLocation && !showForm ? (
          <p>
            Delivering to{" "}
            <span className="font-medium text-neutral-900">
              {p.city}, {p.state} {p.pincode}
            </span>{" "}
            <button type="button" onClick={() => setEditing(true)} className="font-medium text-[#EA580C] hover:underline">
              Change
            </button>
          </p>
        ) : (
          <div className="space-y-1.5">
            <input
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
              placeholder="Pincode"
              inputMode="numeric"
              aria-label="Delivery pincode"
              className="h-8 w-full rounded-lg border border-neutral-200 bg-transparent px-2 text-xs text-neutral-900 outline-none focus:border-[#EA580C]"
            />
            <div className="flex gap-1.5">
              <input
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="City"
                aria-label="Delivery city"
                className="h-8 w-1/2 rounded-lg border border-neutral-200 bg-transparent px-2 text-xs text-neutral-900 outline-none focus:border-[#EA580C]"
              />
              <input
                value={state}
                onChange={(e) => setState(e.target.value)}
                placeholder="State"
                aria-label="Delivery state"
                className="h-8 w-1/2 rounded-lg border border-neutral-200 bg-transparent px-2 text-xs text-neutral-900 outline-none focus:border-[#EA580C]"
              />
            </div>
            <button
              type="button"
              disabled={!valid || p.saving}
              onClick={() => {
                p.onSave(pin);
                setEditing(false);
              }}
              className="h-8 w-full rounded-lg bg-[#EA580C] text-xs font-medium text-white disabled:opacity-40"
            >
              {p.saving ? "Saving…" : "Save delivery location"}
            </button>
            {p.needsLocation && !p.saving && (
              <p className="text-amber-700">Add your delivery location to filter by distance.</p>
            )}
          </div>
        )}
        {p.error && <p className="mt-1 text-red-600">{p.error}</p>}
      </div>
    </div>
  );
}

export function RequestComposer(p: Props) {
  // Which dropdown is open (null = none). Only one at a time.
  const [openPanel, setOpenPanel] = useState<PanelName | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  // Where the dropdowns open (above or below the input) and how tall they may be.
  const [place, setPlace] = useState<{ up: boolean; maxH: number }>({ up: true, maxH: 420 });
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Close on outside click or Esc.
  useEffect(() => {
    if (!openPanel) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpenPanel(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenPanel(null);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [openPanel]);

  // Pick whichever side of the input has more room, and cap the dropdown to that room.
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

  const toggle = (name: PanelName) => {
    measure();
    setOpenPanel((cur) => (cur === name ? null : name));
  };

  // The input grows with the text, up to about 240px.
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [p.text]);

  // Text shown on each button.
  const priorityLabel = PRIORITIES.find((o) => o.value === p.priority)?.label ?? "Balanced";
  const scopeLabel = SCOPES.find((o) => o.value === p.scope)?.label ?? "Registered suppliers";
  const countriesLabel =
    p.countries.length === 0
      ? "Worldwide"
      : p.countries.length <= 2
        ? p.countries.join(", ")
        : `${p.countries.length} countries`;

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
  if (p.nearby !== "anywhere") {
    notes.push({
      text: "Nearby applies to registered suppliers. Web results can't be filtered by city.",
      tone: "info",
    });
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
            Mettis finds suppliers, compares them, and waits for your approval.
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
                  onClick={() => toggle("menu")}
                  aria-label="Add a file or open a tool"
                  aria-expanded={openPanel === "menu"}
                  className={`flex h-8 w-8 items-center justify-center rounded-full border border-neutral-200 text-neutral-600 transition hover:border-neutral-300 hover:text-neutral-900 ${focusRing}`}
                >
                  <Plus size={16} />
                </button>
                {openPanel === "menu" && (
                  <div
                    className={`absolute left-0 z-30 w-64 overflow-y-auto rounded-xl border border-neutral-200 bg-white p-1 shadow-lg ${
                      place.up ? "bottom-full mb-2" : "top-full mt-2"
                    }`}
                    style={{ maxHeight: place.maxH }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setOpenPanel(null);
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

              {/* Prioritise */}
              <ChipMenu
                label="Prioritise"
                value={priorityLabel}
                highlighted={p.priority !== "balanced"}
                open={openPanel === "priority"}
                onToggle={() => toggle("priority")}
                placeUp={place.up}
                maxH={place.maxH}
              >
                <div role="listbox" aria-label="Prioritise">
                  {PRIORITIES.map((o) => (
                    <ChoiceRow
                      key={o.value}
                      selected={p.priority === o.value}
                      label={o.label}
                      hint={o.hint}
                      onClick={() => {
                        p.onPriorityChange(o.value);
                        setOpenPanel(null);
                      }}
                    />
                  ))}
                </div>
              </ChipMenu>

              {/* Search: registered / registered + web / web only */}
              <ChipMenu
                label="Search"
                value={scopeLabel}
                highlighted={p.scope !== "registered"}
                open={openPanel === "scope"}
                onToggle={() => toggle("scope")}
                placeUp={place.up}
                maxH={place.maxH}
              >
                <div role="listbox" aria-label="Search">
                  {SCOPES.map((o) => (
                    <ChoiceRow
                      key={o.value}
                      selected={p.scope === o.value}
                      label={o.label}
                      hint={o.hint}
                      badge={p.usedScopes.includes(o.value) ? "used" : undefined}
                      onClick={() => {
                        p.onScopeChange(o.value);
                        setOpenPanel(null);
                      }}
                    />
                  ))}
                </div>
              </ChipMenu>

              {/* Supplier from: multi-select, stays open while ticking countries */}
              <ChipMenu
                label="Supplier from"
                value={countriesLabel}
                highlighted={p.countries.length > 0}
                open={openPanel === "countries"}
                onToggle={() => toggle("countries")}
                placeUp={place.up}
                maxH={place.maxH}
                align="right"
              >
                <CountryPanel value={p.countries} onChange={p.onCountriesChange} />
              </ChipMenu>

              {/* Nearby: Anywhere / My state / My city, plus the saved delivery location */}
              <ChipMenu
                label="Nearby"
                value={NEARBY.find((o) => o.value === p.nearby)?.label ?? "Anywhere"}
                highlighted={p.nearby !== "anywhere"}
                open={openPanel === "nearby"}
                onToggle={() => toggle("nearby")}
                placeUp={place.up}
                maxH={place.maxH}
                align="right"
                widthClass="w-80"
              >
                <NearbyPanel
                  value={p.nearby}
                  onChange={p.onNearbyChange}
                  city={p.buyerCity}
                  state={p.buyerState}
                  pincode={p.buyerPincode}
                  needsLocation={p.needsLocation}
                  saving={p.savingLocation}
                  error={p.saveLocationError}
                  onSave={p.onSaveLocation}
                />
              </ChipMenu>

              {/* Risk analysis: on/off, plus the delivery-country details */}
              <ChipMenu
                label="Risk analysis"
                value={p.useRiskAnalysis ? "On" : "Off"}
                highlighted={p.useRiskAnalysis}
                open={openPanel === "risk"}
                onToggle={() => toggle("risk")}
                placeUp={place.up}
                maxH={place.maxH}
                align="right"
                widthClass="w-80"
              >
                <div className="p-2.5">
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
              </ChipMenu>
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