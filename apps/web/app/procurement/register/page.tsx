"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Briefcase,
  Lock,
  CheckCircle2,
  Mail,
  MapPin,
  ShieldCheck,
  ArrowRight,
  Eye,
  EyeOff,
  AlertCircle,
  ChevronDown,
  Search,
  Scale,
  Route,
} from "lucide-react";
import { registerProcurer } from "../../../lib/procurerAuthApi";
import {
  COUNTRY_OPTIONS,
  getCountryConfig,
  guessCountryFromTimezone,
} from "../../../lib/countryConfig";
import { PortalFooter } from "../../../components/PortalFooter";

// Paints the page, and the strip behind the dock, the same charcoal as the home page.
// Only applies while this page is mounted.
const PAGE_BG_CSS = "html, html.dark, body, html.dark body { background: #0e0e0f !important; }";

/* ------------------------------------------------------------------ */
/* UI pieces (this page is always dark, so the palette is hardcoded)   */
/* ------------------------------------------------------------------ */

const baseInput =
  "w-full rounded-lg border bg-white/[0.04] px-3.5 py-2.5 text-sm text-white outline-none transition placeholder:text-white/35 focus:ring-1";

function inputClass(hasError?: boolean, extra = "") {
  const tone = hasError
    ? "border-red-400/70 focus:border-red-400 focus:ring-red-400"
    : "border-white/15 focus:border-[#EA580C] focus:ring-[#EA580C]";
  return `${baseInput} ${tone} ${extra}`.trim();
}

const SELECT_EXTRA = "cursor-pointer [&>option]:bg-[#161618] [&>option]:text-white";

function Field({
  label,
  optional,
  children,
  span2,
  error,
  hint,
}: {
  label: string;
  optional?: boolean;
  children: React.ReactNode;
  span2?: boolean;
  error?: string;
  hint?: string;
}) {
  return (
    <label className={`block space-y-1.5 ${span2 ? "sm:col-span-2" : ""}`}>
      <span className="block text-xs font-medium tracking-wide text-white/55">
        {label}
        {optional && <span className="ml-1 font-normal text-white/40">(optional)</span>}
      </span>
      {children}
      {error ? (
        <span className="block text-xs text-red-300">{error}</span>
      ) : hint ? (
        <span className="block text-xs text-white/40">{hint}</span>
      ) : null}
    </label>
  );
}

function StepCard({
  step,
  icon: Icon,
  title,
  description,
  children,
}: {
  step: string;
  icon: React.ElementType;
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-5 rounded-2xl border border-white/10 p-5 sm:p-6">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#EA580C]/10 text-[#EA580C]">
          <Icon size={16} />
        </span>
        <div>
          <p className="text-xs font-medium tracking-wide text-[#EA580C]">{step}</p>
          <h2 className="text-sm font-semibold text-white">{title}</h2>
          <p className="mt-0.5 text-xs text-white/55">{description}</p>
        </div>
      </div>
      {children}
    </section>
  );
}

const PANEL_POINTS = [
  {
    icon: Search,
    title: "Suppliers found for you",
    body: "Registered suppliers and the public web, searched from one request.",
  },
  {
    icon: Scale,
    title: "One comparison, not nine quotes",
    body: "Price, lead time and your deadline, side by side.",
  },
  {
    icon: Route,
    title: "Route risk checked",
    body: "See disruption on the shipping lane before you order.",
  },
];

const PANEL_OFFERS = [
  { name: "Supplier A", tag: "Verified", good: true, detail: "$50.00 · 2 days" },
  { name: "Supplier B", tag: "Verified", good: true, detail: "$54.20 · 5 days" },
  { name: "Supplier C", tag: "Web, unverified", good: false, detail: "$47.90 · lead time assumed" },
];

function HeroPanel() {
  return (
    <div className="sticky top-8 hidden self-start overflow-hidden rounded-2xl border border-white/10 bg-[#161618] p-8 text-white lg:block">
      <p className="text-xs font-medium tracking-wide text-white/50">Build with confidence</p>
      <h2 className="mt-2 text-2xl font-semibold leading-snug">Buy from a better supply chain.</h2>

      <ul className="mt-8 space-y-5">
        {PANEL_POINTS.map(({ icon: Icon, title, body }) => (
          <li key={title} className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#EA580C]/15 text-[#EA580C]">
              <Icon size={16} />
            </span>
            <div>
              <p className="text-sm font-medium">{title}</p>
              <p className="mt-0.5 text-[13px] leading-relaxed text-white/55">{body}</p>
            </div>
          </li>
        ))}
      </ul>

      {/* Example only: labelled so nobody mistakes it for a real result */}
      <div aria-hidden="true" className="mt-8 rounded-xl border border-white/10 bg-white/[0.03] p-4">
        <p className="mb-3 text-[11px] text-white/45">Example · supplier comparison</p>
        <div className="space-y-2">
          {PANEL_OFFERS.map((o) => (
            <div
              key={o.name}
              className="flex items-center justify-between gap-3 border-b border-white/5 pb-2 text-[13px] text-white/70 last:border-0 last:pb-0"
            >
              <span className="flex flex-wrap items-center gap-2">
                {o.name}
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10px] ${
                    o.good
                      ? "border-[#EA580C]/30 bg-[#EA580C]/15 text-[#fb923c]"
                      : "border-amber-500/30 bg-amber-500/10 text-amber-300"
                  }`}
                >
                  {o.tag}
                </span>
              </span>
              <span className="text-[11px] text-white/50">{o.detail}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-6 flex items-center gap-1.5 border-t border-white/10 pt-4 text-xs text-white/50">
        <ShieldCheck size={13} />
        Secure registration · Free to join
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

type FieldErrors = Partial<
  Record<
    "email" | "password" | "companyName" | "country" | "contactName" | "phone" | "tax" | "pincode",
    string
  >
>;

export default function ProcurerRegisterPage() {
  // Account
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  // Business (required)
  const [companyName, setCompanyName] = useState("");
  // The buyer's country is the delivery destination for route risk checks.
  const [country, setCountry] = useState("");
  const [contactName, setContactName] = useState("");

  // Billing & delivery (all optional)
  const [showMore, setShowMore] = useState(false);
  const [phone, setPhone] = useState("");
  const [gstNumber, setGstNumber] = useState("");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [pincode, setPincode] = useState("");

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);

  const errorRef = useRef<HTMLDivElement>(null);
  const cfg = getCountryConfig(country);

  // Pre-select the country from the browser timezone (India / US only).
  useEffect(() => {
    const guess = guessCountryFromTimezone();
    if (guess) setCountry((c) => c || guess);
  }, []);

  // Bring the error banner into view when it appears.
  useEffect(() => {
    if (formError) errorRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [formError]);

  function handleCountryChange(next: string) {
    setCountry(next);
    setState(""); // state lists differ per country
    setFieldErrors((e) => ({ ...e, country: undefined, tax: undefined, pincode: undefined }));
  }

  function clearError(key: keyof FieldErrors) {
    setFieldErrors((e) => (e[key] ? { ...e, [key]: undefined } : e));
  }

  function focusFirstInvalid() {
    // Wait a tick so the optional section has time to open before we look for the field.
    setTimeout(() => {
      document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    }, 50);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    const errors: FieldErrors = {};
    const taxId = cfg.normalizeTax(gstNumber);
    const postal = pincode.trim();
    const phoneTrimmed = phone.trim();

    if (password.length < 8) errors.password = "Password must be at least 8 characters.";
    if (!companyName.trim()) errors.companyName = "Please add your business name.";
    if (!country) errors.country = "Please select your country.";
    if (!contactName.trim()) errors.contactName = "Please add a contact person.";

    // Optional fields: only check the format when something was typed.
    if (phoneTrimmed) {
      const digits = phoneTrimmed.replace(/\D/g, "");
      if (digits.length < 7 || digits.length > 15) errors.phone = "Please enter a valid phone number.";
    }
    if (taxId && cfg.validateTax && !cfg.validateTax(taxId)) errors.tax = cfg.taxError;
    if (postal && cfg.validatePostal && !cfg.validatePostal(postal)) errors.pincode = cfg.postalError;

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setFormError("Please fix the highlighted fields.");
      if (errors.phone || errors.tax || errors.pincode) setShowMore(true);
      focusFirstInvalid();
      return;
    }
    setFieldErrors({});

    // Prefix the dial code if the user typed a local number.
    const normalizedPhone =
      phoneTrimmed && cfg.phoneCode && !phoneTrimmed.startsWith("+")
        ? `${cfg.phoneCode} ${phoneTrimmed}`
        : phoneTrimmed;

    setIsSubmitting(true);
    try {
      await registerProcurer({
        email: email.trim(),
        password,
        companyName: companyName.trim(),
        country,
        contactName: contactName.trim(),
        phone: normalizedPhone || undefined,
        gstNumber: taxId || undefined,
        address: address.trim() || undefined,
        city: city.trim() || undefined,
        state: state.trim() || undefined,
        pincode: postal || undefined,
      });
      setIsSuccess(true);
    } catch (err) {
      const message = (err as Error).message;
      // "An account with this email already exists" belongs next to the email field.
      if (/email/i.test(message) && /(already|exist|registered|taken|in use)/i.test(message)) {
        setFieldErrors({ email: message });
        setFormError("Please fix the highlighted fields.");
        focusFirstInvalid();
      } else {
        setFormError(message);
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  if (isSuccess) {
    return (
      <main className="-mb-28 flex min-h-screen flex-col bg-[#0e0e0f] text-white">
        <style>{PAGE_BG_CSS}</style>
        <div className="mx-auto flex w-full max-w-6xl flex-1 items-center px-6 py-16">
          <div className="grid w-full grid-cols-1 items-center gap-12 lg:grid-cols-2">
            <div className="space-y-4 rounded-2xl border border-green-500/30 bg-green-500/10 p-8 text-center">
              <CheckCircle2 size={32} className="mx-auto text-green-400" />
              <h1 className="text-lg font-semibold text-white">You&apos;re all set</h1>
              <p className="text-sm text-white/60">
                Your account is ready. Describe what you need to buy and Metis will find suppliers,
                compare their quotes and check the route risk for you.
              </p>
              <Link
                href="/procurement/new"
                className="inline-flex items-center gap-2 rounded-lg bg-[#EA580C] px-5 py-2.5 text-sm font-medium text-white transition hover:bg-[#EA580C]/90"
              >
                Start your first request
                <ArrowRight size={15} />
              </Link>
            </div>
            <HeroPanel />
          </div>
        </div>
        <PortalFooter />
      </main>
    );
  }

  return (
    // Flex column: the content area grows (flex-1) so the footer sits at the bottom of the screen.
    // -mb-28 cancels the layout's pb-28 so there is no dead space under the footer.
    <main className="-mb-28 flex min-h-screen flex-col bg-[#0e0e0f] text-white">
      <style>{PAGE_BG_CSS}</style>

      {/* Top bar */}
      <header className="border-b border-white/10">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Link href="/" className="text-sm font-bold uppercase tracking-[0.3em] text-white">
            Metis
          </Link>
          <p className="text-sm text-white/55">
            Already have an account?{" "}
            <Link href="/procurement/login" className="font-medium text-[#EA580C] hover:underline">
              Sign in
            </Link>
          </p>
        </div>
      </header>

      <div className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">
        <div className="grid grid-cols-1 items-start gap-12 lg:grid-cols-2">
          {/* Left: form */}
          <div className="space-y-8">
            <div>
              <p className="text-xs font-medium tracking-wide text-[#EA580C]">Registration</p>
              <h1 className="mt-2 text-3xl font-semibold leading-tight text-white">
                Buy smarter with the right connections.
              </h1>
              <p className="mt-2 text-sm text-white/55">
                Four quick details and you can send your first sourcing request. It takes about a
                minute.
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-5">
              <StepCard
                step="Step one"
                icon={Lock}
                title="Create your account"
                description="Your login details keep your procurement profile secure."
              >
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label="Work email" span2 error={fieldErrors.email}>
                    <div className="relative">
                      <Mail
                        size={15}
                        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-white/40"
                      />
                      <input
                        required
                        type="email"
                        autoComplete="email"
                        maxLength={254}
                        value={email}
                        onChange={(e) => {
                          setEmail(e.target.value);
                          clearError("email");
                        }}
                        placeholder="procurement@yourcompany.com"
                        aria-invalid={!!fieldErrors.email}
                        className={inputClass(!!fieldErrors.email, "!pl-10")}
                      />
                    </div>
                  </Field>
                  <Field label="Password" span2 error={fieldErrors.password}>
                    <div className="relative">
                      <input
                        required
                        type={showPassword ? "text" : "password"}
                        minLength={8}
                        maxLength={72}
                        autoComplete="new-password"
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          clearError("password");
                        }}
                        placeholder="At least 8 characters"
                        aria-invalid={!!fieldErrors.password}
                        className={inputClass(!!fieldErrors.password, "!pr-10")}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((s) => !s)}
                        aria-label={showPassword ? "Hide password" : "Show password"}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-white/40 transition hover:text-white/70"
                      >
                        {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                  </Field>
                </div>
              </StepCard>

              <StepCard
                step="Step two"
                icon={Briefcase}
                title="Tell us about your business"
                description="Suppliers see this so they know who they're quoting."
              >
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label="Business name" span2 error={fieldErrors.companyName}>
                    <input
                      required
                      autoComplete="organization"
                      maxLength={200}
                      value={companyName}
                      onChange={(e) => {
                        setCompanyName(e.target.value);
                        clearError("companyName");
                      }}
                      placeholder="Acme Components Co., Ltd"
                      aria-invalid={!!fieldErrors.companyName}
                      className={inputClass(!!fieldErrors.companyName)}
                    />
                  </Field>
                  <Field
                    label="Country"
                    error={fieldErrors.country}
                    hint="Where your orders are delivered. Used for route risk checks."
                  >
                    <select
                      required
                      autoComplete="country-name"
                      value={country}
                      onChange={(e) => handleCountryChange(e.target.value)}
                      aria-invalid={!!fieldErrors.country}
                      className={inputClass(
                        !!fieldErrors.country,
                        `${SELECT_EXTRA} ${country ? "" : "!text-white/35"}`
                      )}
                    >
                      <option value="">Select country</option>
                      {COUNTRY_OPTIONS.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Contact person" error={fieldErrors.contactName}>
                    <input
                      required
                      autoComplete="name"
                      maxLength={200}
                      value={contactName}
                      onChange={(e) => {
                        setContactName(e.target.value);
                        clearError("contactName");
                      }}
                      placeholder="Full name"
                      aria-invalid={!!fieldErrors.contactName}
                      className={inputClass(!!fieldErrors.contactName)}
                    />
                  </Field>
                </div>
              </StepCard>

              {/* Optional details. Collapsed so the form stays short. */}
              <section className="rounded-2xl border border-white/10">
                <button
                  type="button"
                  onClick={() => setShowMore((v) => !v)}
                  aria-expanded={showMore}
                  className="flex w-full items-center justify-between gap-3 p-5 text-left sm:px-6"
                >
                  <span>
                    <span className="block text-sm font-semibold text-white">
                      Billing &amp; delivery details{" "}
                      <span className="font-normal text-white/40">(optional)</span>
                    </span>
                    <span className="mt-0.5 block text-xs text-white/55">
                      Phone, {cfg.taxLabel}, address. Skip this if you&apos;re just getting started.
                    </span>
                  </span>
                  <ChevronDown
                    size={16}
                    className={`shrink-0 text-white/50 transition-transform ${showMore ? "rotate-180" : ""}`}
                  />
                </button>

                {showMore && (
                  <div className="grid grid-cols-1 gap-4 border-t border-white/10 p-5 sm:grid-cols-2 sm:px-6">
                    <Field label="Phone" optional error={fieldErrors.phone}>
                      <input
                        type="tel"
                        autoComplete="tel"
                        maxLength={40}
                        value={phone}
                        onChange={(e) => {
                          setPhone(e.target.value);
                          clearError("phone");
                        }}
                        placeholder={
                          cfg.phoneCode
                            ? `${cfg.phoneCode} ${cfg.phonePlaceholder}`
                            : cfg.phonePlaceholder
                        }
                        aria-invalid={!!fieldErrors.phone}
                        className={inputClass(!!fieldErrors.phone)}
                      />
                    </Field>
                    <Field label={cfg.taxLabel} optional error={fieldErrors.tax}>
                      <input
                        maxLength={40}
                        value={gstNumber}
                        onChange={(e) => {
                          setGstNumber(e.target.value);
                          clearError("tax");
                        }}
                        placeholder={cfg.taxPlaceholder}
                        autoCapitalize="characters"
                        aria-invalid={!!fieldErrors.tax}
                        className={inputClass(!!fieldErrors.tax)}
                      />
                    </Field>
                    <Field label="Address" optional span2>
                      <div className="relative">
                        <MapPin
                          size={15}
                          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-white/40"
                        />
                        <input
                          autoComplete="street-address"
                          maxLength={300}
                          value={address}
                          onChange={(e) => setAddress(e.target.value)}
                          placeholder="Street address"
                          className={inputClass(false, "!pl-10")}
                        />
                      </div>
                    </Field>
                    <Field label="City" optional>
                      <input
                        autoComplete="address-level2"
                        maxLength={100}
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        placeholder="City"
                        className={inputClass()}
                      />
                    </Field>
                    <Field label={cfg.stateLabel} optional>
                      {cfg.states ? (
                        <select
                          autoComplete="address-level1"
                          value={state}
                          onChange={(e) => setState(e.target.value)}
                          className={inputClass(
                            false,
                            `${SELECT_EXTRA} ${state ? "" : "!text-white/35"}`
                          )}
                        >
                          <option value="">{cfg.statePlaceholder}</option>
                          {cfg.states.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          autoComplete="address-level1"
                          maxLength={100}
                          value={state}
                          onChange={(e) => setState(e.target.value)}
                          placeholder={cfg.statePlaceholder}
                          className={inputClass()}
                        />
                      )}
                    </Field>
                    <Field label={cfg.postalLabel} optional error={fieldErrors.pincode}>
                      <input
                        autoComplete="postal-code"
                        maxLength={20}
                        value={pincode}
                        onChange={(e) => {
                          setPincode(e.target.value);
                          clearError("pincode");
                        }}
                        placeholder={cfg.postalPlaceholder}
                        aria-invalid={!!fieldErrors.pincode}
                        className={inputClass(!!fieldErrors.pincode)}
                      />
                    </Field>
                  </div>
                )}
              </section>

              {formError && (
                <div
                  ref={errorRef}
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300"
                >
                  <AlertCircle size={16} className="mt-0.5 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
                <p className="flex items-center gap-1.5 text-xs text-white/50">
                  <ShieldCheck size={13} />
                  Your details are stored securely.
                </p>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#EA580C] px-5 py-2.5 text-sm font-medium text-white transition hover:bg-[#EA580C]/90 disabled:opacity-50 sm:w-auto"
                >
                  {isSubmitting ? "Creating account…" : "Create procurer account"}
                  {!isSubmitting && <ArrowRight size={15} />}
                </button>
              </div>
              <p className="text-center text-xs text-white/40">
                By continuing, you agree to our{" "}
                <Link href="/terms" className="underline hover:text-white/70">
                  terms
                </Link>{" "}
                and{" "}
                <Link href="/privacy" className="underline hover:text-white/70">
                  privacy policy
                </Link>
                .
              </p>
            </form>
          </div>

          {/* Right: hero panel */}
          <HeroPanel />
        </div>
      </div>

      <PortalFooter />
    </main>
  );
}