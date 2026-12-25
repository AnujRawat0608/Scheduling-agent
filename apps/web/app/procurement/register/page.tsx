"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { DM_Sans, Outfit } from "next/font/google";
import {
  ArrowRight,
  Briefcase,
  ChevronDown,
  CircleAlert,
  CircleCheck,
  Eye,
  EyeOff,
  LoaderCircle,
  Lock,
  Mail,
  MapPin,
  Route,
  Scale,
  Search,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react";
import { registerProcurer } from "../../../lib/procurerAuthApi";
import {
  COUNTRY_OPTIONS,
  getCountryConfig,
  guessCountryFromTimezone,
} from "../../../lib/countryConfig";

const bodyFont = DM_Sans({ subsets: ["latin"] });
const headingFont = Outfit({ subsets: ["latin"] });

// This page is always light, including the strip behind the dock.
const PAGE_BG_CSS = "html, html.dark, body, html.dark body { background: #f8fafc !important; }";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const LINK_CLASS =
  "font-medium text-[#F54900] transition-colors hover:text-orange-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600";

const BUTTON_CLASS =
  "inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-[#F54900] px-6 text-sm font-medium text-white shadow-sm transition-colors hover:bg-orange-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600 disabled:cursor-not-allowed disabled:opacity-60";

function inputClass(hasError?: boolean, extra = "") {
  const tone = hasError
    ? "border-rose-400 focus:border-rose-500 focus:ring-rose-500/20"
    : "border-slate-300 focus:border-orange-600 focus:ring-orange-600/20";
  return `h-11 w-full rounded-lg border bg-white px-3.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:ring-2 ${tone} ${extra}`;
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

/* ---------------------------- UI pieces ---------------------------- */

function Shell({ children }: { children: ReactNode }) {
  return (
    <main className={`${bodyFont.className} -mb-28 flex min-h-screen flex-col bg-slate-50 text-slate-900`}>
      <style>{PAGE_BG_CSS}</style>

      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-6 py-5">
          <Link
            href="/"
            className={`${headingFont.className} flex items-center gap-2 text-lg font-bold tracking-[0.25em]`}
          >
            <span className="h-2.5 w-2.5 rounded-[3px] bg-[#F54900]" aria-hidden="true" />
            METTIS
          </Link>
          <p className="text-sm text-slate-600">
            Already have an account?{" "}
            <Link href="/procurement/login" className={LINK_CLASS}>
              Sign in
            </Link>
          </p>
        </div>
      </header>

      <div className="mx-auto w-full max-w-6xl flex-1 px-6 py-10 lg:py-16">{children}</div>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-8 text-sm text-slate-500">
          <p>© {new Date().getFullYear()} Metis. All rights reserved.</p>
          <Link href="/support" className="font-medium text-slate-600 hover:text-slate-900">
            Support
          </Link>
        </div>
      </footer>
    </main>
  );
}

function Aside() {
  return (
    <aside className="rounded-xl border border-slate-200/70 bg-slate-100/70 p-6 sm:p-10 lg:sticky lg:top-8 lg:col-span-5 lg:self-start">
      <p className="inline-flex items-center gap-2 rounded-full border border-orange-100 bg-orange-50 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-orange-800">
        <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
        Secure procurement portal
      </p>
      <h2 className={`${headingFont.className} mt-6 text-2xl font-semibold leading-snug tracking-tight`}>
        Buy from a better supply chain.
      </h2>
      <p className="mt-3 text-sm leading-relaxed text-slate-600">
        One account gives you supplier search, side-by-side quote comparison, and route risk checks
        on every order.
      </p>
      <ul className="mt-8 space-y-6">
        {PANEL_POINTS.map(({ icon: Icon, title, body }) => (
          <li key={title} className="flex items-start gap-4">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-[#F54900]">
              <Icon className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <p className="text-sm font-semibold">{title}</p>
              <p className="mt-1 text-sm leading-relaxed text-slate-600">{body}</p>
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-10 border-t border-slate-200 pt-6 text-xs text-slate-500">
        Secure registration · Free to join
      </p>
    </aside>
  );
}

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
  children: ReactNode;
  span2?: boolean;
  error?: string;
  hint?: string;
}) {
  return (
    <label className={`block ${span2 ? "sm:col-span-2" : ""}`}>
      <span className="block text-sm font-medium text-slate-800">
        {label}
        {optional && <span className="ml-1 font-normal text-slate-500">(optional)</span>}
      </span>
      <span className="mt-1.5 block">{children}</span>
      {error ? (
        <span className="mt-1.5 block text-sm text-rose-700">{error}</span>
      ) : hint ? (
        <span className="mt-1.5 block text-xs text-slate-500">{hint}</span>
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
  icon: LucideIcon;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-xl border border-slate-200/90 bg-white p-5 shadow-sm sm:p-7">
      <div className="flex items-start gap-3.5">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-orange-100 bg-orange-50 text-[#F54900]">
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-orange-700">{step}</p>
          <h2 className={`${headingFont.className} mt-0.5 text-base font-semibold`}>{title}</h2>
          <p className="mt-0.5 text-sm text-slate-600">{description}</p>
        </div>
      </div>
      <div className="mt-6">{children}</div>
    </section>
  );
}

function Select({ empty, children, ...props }: React.SelectHTMLAttributes<HTMLSelectElement> & { empty: boolean }) {
  const invalid = props["aria-invalid"] === true;
  return (
    <span className="relative block">
      <select
        {...props}
        className={inputClass(invalid, `cursor-pointer appearance-none pr-10 ${empty ? "!text-slate-400" : ""}`)}
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
      />
    </span>
  );
}

/* ------------------------------ Page ------------------------------ */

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

  // Business (required). The buyer's country is the delivery destination for route risk checks.
  const [companyName, setCompanyName] = useState("");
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

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (isSubmitting) return;
    setFormError(null);

    const errors: FieldErrors = {};
    const taxId = cfg.normalizeTax(gstNumber);
    const postal = pincode.trim();
    const phoneTrimmed = phone.trim();

    if (!email.trim()) errors.email = "Please add your work email.";
    else if (!EMAIL_PATTERN.test(email.trim())) errors.email = "Please enter a valid email address.";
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
      <Shell>
        <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12 lg:gap-10">
          <section
            role="status"
            className="flex flex-col items-center justify-center rounded-xl border border-slate-200/90 bg-white p-8 text-center shadow-sm sm:p-12 lg:col-span-7"
          >
            <span className="flex h-12 w-12 items-center justify-center rounded-full border border-emerald-200 bg-emerald-50 text-emerald-600">
              <CircleCheck className="h-6 w-6" aria-hidden="true" />
            </span>
            <h1 className={`${headingFont.className} mt-5 text-2xl font-semibold tracking-tight sm:text-3xl`}>
              You&apos;re all set
            </h1>
            <p className="mt-3 max-w-md text-sm leading-relaxed text-slate-600">
              Your account is ready. Describe what you need to buy and Metis will find suppliers,
              compare their quotes and check the route risk for you.
            </p>
            <Link href="/procurement/new" className={`${BUTTON_CLASS} mt-7`}>
              Start your first request
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </section>
          <Aside />
        </div>
      </Shell>
    );
  }

  return (
    <Shell>
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12 lg:gap-10">
        <div className="lg:col-span-7">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">Registration</p>
          <h1 className={`${headingFont.className} mt-3 text-3xl font-semibold tracking-tight sm:text-4xl`}>
            Buy smarter with the right connections.
          </h1>
          <p className="mt-3 max-w-lg text-base leading-relaxed text-slate-700">
            Four quick details and you can send your first sourcing request. It takes about a minute.
          </p>

          <form onSubmit={handleSubmit} noValidate className="mt-8 space-y-5">
            <StepCard
              step="Step one"
              icon={Lock}
              title="Create your account"
              description="Your login details keep your procurement profile secure."
            >
              <div className="grid grid-cols-1 gap-5">
                <Field label="Work email" error={fieldErrors.email}>
                  <span className="relative block">
                    <Mail
                      aria-hidden="true"
                      className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                    />
                    <input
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
                  </span>
                </Field>
                <Field label="Password" error={fieldErrors.password} hint="Use at least 8 characters.">
                  <span className="relative block">
                    <input
                      type={showPassword ? "text" : "password"}
                      maxLength={72}
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        clearError("password");
                      }}
                      placeholder="At least 8 characters"
                      aria-invalid={!!fieldErrors.password}
                      className={inputClass(!!fieldErrors.password, "!pr-11")}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((s) => !s)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      aria-pressed={showPassword}
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1.5 text-slate-400 hover:text-slate-700"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </span>
                </Field>
              </div>
            </StepCard>

            <StepCard
              step="Step two"
              icon={Briefcase}
              title="Tell us about your business"
              description="Suppliers see this so they know who they're quoting."
            >
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                <Field label="Business name" span2 error={fieldErrors.companyName}>
                  <input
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
                  <Select
                    empty={!country}
                    autoComplete="country-name"
                    value={country}
                    onChange={(e) => handleCountryChange(e.target.value)}
                    aria-invalid={!!fieldErrors.country}
                  >
                    <option value="">Select country</option>
                    {COUNTRY_OPTIONS.map((c) => (
                      <option key={c} value={c} className="text-slate-900">
                        {c}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Contact person" error={fieldErrors.contactName}>
                  <input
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
            <section className="rounded-xl border border-slate-200/90 bg-white shadow-sm">
              <button
                type="button"
                onClick={() => setShowMore((v) => !v)}
                aria-expanded={showMore}
                className="flex w-full items-center justify-between gap-3 rounded-xl p-5 text-left transition-colors hover:bg-slate-50 sm:px-7"
              >
                <span>
                  <span className={`${headingFont.className} block text-base font-semibold`}>
                    Billing &amp; delivery details{" "}
                    <span className={`${bodyFont.className} text-sm font-normal text-slate-500`}>
                      (optional)
                    </span>
                  </span>
                  <span className="mt-0.5 block text-sm text-slate-600">
                    Phone, {cfg.taxLabel}, address. Skip this if you&apos;re just getting started.
                  </span>
                </span>
                <ChevronDown
                  aria-hidden="true"
                  className={`h-4 w-4 shrink-0 text-slate-500 transition-transform ${showMore ? "rotate-180" : ""}`}
                />
              </button>

              {showMore && (
                <div className="grid grid-cols-1 gap-5 border-t border-slate-200 p-5 sm:grid-cols-2 sm:px-7 sm:pb-7">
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
                        cfg.phoneCode ? `${cfg.phoneCode} ${cfg.phonePlaceholder}` : cfg.phonePlaceholder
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
                      className={inputClass(!!fieldErrors.tax, "font-mono")}
                    />
                  </Field>
                  <Field label="Address" optional span2>
                    <span className="relative block">
                      <MapPin
                        aria-hidden="true"
                        className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                      />
                      <input
                        autoComplete="street-address"
                        maxLength={300}
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        placeholder="Street address"
                        className={inputClass(false, "!pl-10")}
                      />
                    </span>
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
                      <Select
                        empty={!state}
                        autoComplete="address-level1"
                        value={state}
                        onChange={(e) => setState(e.target.value)}
                      >
                        <option value="">{cfg.statePlaceholder}</option>
                        {cfg.states.map((s) => (
                          <option key={s} value={s} className="text-slate-900">
                            {s}
                          </option>
                        ))}
                      </Select>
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
                className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
              >
                <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{formError}</span>
              </div>
            )}

            <div className="flex flex-col-reverse gap-4 pt-1 sm:flex-row sm:items-center sm:justify-between">
              <p className="flex items-center gap-1.5 text-xs text-slate-500">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Your details are stored securely.
              </p>
              <button type="submit" disabled={isSubmitting} className={`${BUTTON_CLASS} w-full sm:w-auto`}>
                {isSubmitting ? (
                  <>
                    <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Creating account…
                  </>
                ) : (
                  <>
                    Create procurer account
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </>
                )}
              </button>
            </div>
            <p className="text-center text-xs text-slate-500 sm:text-left">
              By continuing, you agree to the Metis{" "}
              <Link href="/terms" className="hover:underline">
                terms
              </Link>{" "}
              and{" "}
              <Link href="/privacy" className="hover:underline">
                privacy policy
              </Link>
              .
            </p>
          </form>
        </div>

        <Aside />
      </div>
    </Shell>
  );
}