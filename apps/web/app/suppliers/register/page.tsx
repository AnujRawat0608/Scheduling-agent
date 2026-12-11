"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { COUNTRIES } from "../../../lib/countries";
import Link from "next/link";
import {
  Building2,
  Lock,
  CheckCircle2,
  Mail,
  MapPin,
  ShieldCheck,
  ArrowRight,
  Eye,
  EyeOff,
  AlertCircle,
} from "lucide-react";
import { registerSupplier } from "../../../lib/supplierAuthApi";

/* ------------------------------------------------------------------ */
/* Country-specific configuration (India + US first, generic fallback) */
/* ------------------------------------------------------------------ */

const INDIA_STATES = [
  "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh", "Goa", "Gujarat",
  "Haryana", "Himachal Pradesh", "Jharkhand", "Karnataka", "Kerala", "Madhya Pradesh",
  "Maharashtra", "Manipur", "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Punjab", "Rajasthan",
  "Sikkim", "Tamil Nadu", "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal",
  "Andaman and Nicobar Islands", "Chandigarh", "Dadra and Nagar Haveli and Daman and Diu",
  "Delhi", "Jammu and Kashmir", "Ladakh", "Lakshadweep", "Puducherry",
];

const US_STATES = [
  "Alabama", "Alaska", "Arizona", "Arkansas", "California", "Colorado", "Connecticut", "Delaware",
  "District of Columbia", "Florida", "Georgia", "Hawaii", "Idaho", "Illinois", "Indiana", "Iowa",
  "Kansas", "Kentucky", "Louisiana", "Maine", "Maryland", "Massachusetts", "Michigan", "Minnesota",
  "Mississippi", "Missouri", "Montana", "Nebraska", "Nevada", "New Hampshire", "New Jersey",
  "New Mexico", "New York", "North Carolina", "North Dakota", "Ohio", "Oklahoma", "Oregon",
  "Pennsylvania", "Rhode Island", "South Carolina", "South Dakota", "Tennessee", "Texas", "Utah",
  "Vermont", "Virginia", "Washington", "West Virginia", "Wisconsin", "Wyoming",
];

// GSTIN: 15 chars, last char is a checksum over the first 14.
const GST_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
function isValidGstin(value: string): boolean {
  if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(value)) return false;
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const product = GST_CHARS.indexOf(value[i]) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  const check = GST_CHARS[(36 - (sum % 36)) % 36];
  return check === value[14];
}

function isValidEin(value: string): boolean {
  return /^\d{2}-?\d{7}$/.test(value);
}

interface CountryConfig {
  taxLabel: string;
  taxPlaceholder: string;
  taxHint?: string;
  taxError?: string;
  validateTax?: (v: string) => boolean;
  normalizeTax: (v: string) => string;
  postalLabel: string;
  postalPlaceholder: string;
  postalError?: string;
  validatePostal?: (v: string) => boolean;
  stateLabel: string;
  statePlaceholder: string;
  states?: string[];
  phoneCode?: string;
  phonePlaceholder: string;
}

const COUNTRY_CONFIG: Record<string, CountryConfig> = {
  India: {
    taxLabel: "GSTIN",
    taxPlaceholder: "e.g. 27AAPFU0939F1ZV",
    taxHint: "Adding your GSTIN helps us verify you faster.",
    taxError: "That doesn't look like a valid 15-character GSTIN.",
    validateTax: isValidGstin,
    normalizeTax: (v) => v.trim().toUpperCase(),
    postalLabel: "PIN code",
    postalPlaceholder: "e.g. 411018",
    postalError: "PIN code must be 6 digits.",
    validatePostal: (v) => /^\d{6}$/.test(v),
    stateLabel: "State",
    statePlaceholder: "Select state",
    states: INDIA_STATES,
    phoneCode: "+91",
    phonePlaceholder: "98765 43210",
  },
  "United States": {
    taxLabel: "EIN",
    taxPlaceholder: "e.g. 12-3456789",
    taxHint: "Adding your EIN helps us verify you faster.",
    taxError: "EIN should look like 12-3456789.",
    validateTax: isValidEin,
    normalizeTax: (v) => v.trim(),
    postalLabel: "ZIP code",
    postalPlaceholder: "e.g. 94105",
    postalError: "ZIP code must be 5 digits (or ZIP+4).",
    validatePostal: (v) => /^\d{5}(-\d{4})?$/.test(v),
    stateLabel: "State",
    statePlaceholder: "Select state",
    states: US_STATES,
    phoneCode: "+1",
    phonePlaceholder: "415 555 0132",
  },
};

const DEFAULT_CONFIG: CountryConfig = {
  taxLabel: "Tax / VAT / registration number",
  taxPlaceholder: "Business registration or tax ID",
  normalizeTax: (v) => v.trim(),
  postalLabel: "Postal code",
  postalPlaceholder: "Postal code",
  stateLabel: "State / Province",
  statePlaceholder: "State or province",
  phonePlaceholder: "Include country code",
};

// India and the US first, then everyone else.
const PINNED_COUNTRIES = ["India", "United States"];
const COUNTRY_OPTIONS = [
  ...PINNED_COUNTRIES,
  ...COUNTRIES.filter((c) => !PINNED_COUNTRIES.includes(c)),
];

const US_TIMEZONES = [
  "America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles",
  "America/Phoenix", "America/Anchorage", "America/Detroit", "America/Boise",
  "America/Indiana/Indianapolis", "America/Kentucky/Louisville", "Pacific/Honolulu",
];

function guessCountryFromTimezone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
    if (tz === "Asia/Calcutta" || tz === "Asia/Kolkata") return "India";
    if (US_TIMEZONES.includes(tz)) return "United States";
  } catch {
    // ignore
  }
  return "";
}

/* ------------------------------------------------------------------ */
/* UI pieces                                                           */
/* ------------------------------------------------------------------ */

const baseInput =
  "w-full rounded-lg border bg-white px-3.5 py-2.5 text-sm text-neutral-900 outline-none transition placeholder:text-neutral-400 focus:ring-1";

function inputClass(hasError?: boolean, extra = "") {
  const tone = hasError
    ? "border-red-400 focus:border-red-500 focus:ring-red-500"
    : "border-neutral-200 focus:border-[#3d6bff] focus:ring-[#3d6bff]";
  return `${baseInput} ${tone} ${extra}`.trim();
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
  children: React.ReactNode;
  span2?: boolean;
  error?: string;
  hint?: string;
}) {
  return (
    <label className={`block space-y-1.5 ${span2 ? "sm:col-span-2" : ""}`}>
      <span className="block text-xs font-medium tracking-wide text-neutral-500">
        {label}
        {optional && <span className="ml-1 font-normal text-neutral-400">(optional)</span>}
      </span>
      {children}
      {error ? (
        <span className="block text-xs text-red-600">{error}</span>
      ) : hint ? (
        <span className="block text-xs text-neutral-400">{hint}</span>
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
    <section className="space-y-5 rounded-2xl border border-neutral-200 bg-white p-5 sm:p-6">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#3d6bff]/10 text-[#3d6bff]">
          <Icon size={16} />
        </span>
        <div>
          <p className="text-xs font-medium tracking-wide text-[#3d6bff]">{step}</p>
          <h2 className="text-sm font-semibold text-neutral-900">{title}</h2>
          <p className="mt-0.5 text-xs text-neutral-500">{description}</p>
        </div>
      </div>
      {children}
    </section>
  );
}

function HeroPanel() {
  // Only mount the video on large screens and when motion is allowed,
  // so phones don't download the mp4.
  const [showVideo, setShowVideo] = useState(false);

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 1024px)");
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setShowVideo(desktop.matches && !reduced.matches);
    update();
    desktop.addEventListener("change", update);
    reduced.addEventListener("change", update);
    return () => {
      desktop.removeEventListener("change", update);
      reduced.removeEventListener("change", update);
    };
  }, []);

  return (
    <div className="sticky top-8 hidden h-[calc(100vh-4rem)] max-h-[820px] flex-col justify-end overflow-hidden rounded-2xl bg-gradient-to-b from-[#e8edff] to-[#c7d4ff] lg:flex">
      {showVideo && (
        <video
          src="/Supplier-Hero.mp4"
          autoPlay
          loop
          muted
          playsInline
          preload="metadata"
          aria-hidden="true"
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}
      <div className="relative m-6 rounded-xl bg-neutral-900/90 p-6 text-white backdrop-blur">
        <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#3d6bff]">
          <Building2 size={16} />
        </span>
        <p className="mt-4 text-xs font-medium tracking-wide text-white/60">
          Build with confidence
        </p>
        <h2 className="mt-1 text-xl font-semibold leading-snug">
          Your products belong in a better supply chain.
        </h2>
        <p className="mt-2 text-sm text-white/70">
          Join a network of trusted suppliers and put your business in front of the
          right buyers.
        </p>
        <div className="mt-4 flex items-center gap-1.5 border-t border-white/10 pt-3 text-xs text-white/60">
          <ShieldCheck size={13} />
          Verified suppliers get priority with buyers · Free to join
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

type FieldErrors = Partial<
  Record<
    | "email"
    | "password"
    | "businessName"
    | "country"
    | "contactName"
    | "tax"
    | "pincode"
    | "phone"
    | "address"
    | "city"
    | "state",
    string
  >
>;

export default function SupplierRegisterPage() {
  const router = useRouter();

  // Account
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  // Business details
  const [businessName, setBusinessName] = useState("");
  const [contactName, setContactName] = useState("");
  const [country, setCountry] = useState("");
  const [phone, setPhone] = useState("");
  // Any business registration or tax ID (GSTIN, EIN, VAT, ...).
  // Sent to the API as `gstNumber`, which is the existing field name.
  const [gstNumber, setGstNumber] = useState("");
  // Supplier ticks this if they don't have a tax ID yet; they stay unverified until they do.
  const [noTaxId, setNoTaxId] = useState(false);
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [pincode, setPincode] = useState("");

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);

  const errorRef = useRef<HTMLDivElement>(null);
  const cfg = COUNTRY_CONFIG[country] ?? DEFAULT_CONFIG;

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
    requestAnimationFrame(() => {
      document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    const errors: FieldErrors = {};
    const taxId = noTaxId ? "" : cfg.normalizeTax(gstNumber);
    const postal = pincode.trim();

    if (password.length < 8) errors.password = "Password must be at least 8 characters.";
    if (!country) errors.country = "Please select your country.";
    if (!contactName.trim()) errors.contactName = "Please add a contact person.";
    const phoneDigits = phone.replace(/\D/g, "");
    if (phoneDigits.length < 7 || phoneDigits.length > 15) {
      errors.phone = "Please enter a valid phone number.";
    }
    if (!address.trim()) errors.address = "Please add your street address.";
    if (!city.trim()) errors.city = "Please add your city.";
    if (!state.trim()) errors.state = `Please select your ${cfg.stateLabel.toLowerCase()}.`;

    if (!noTaxId) {
      if (!taxId) errors.tax = `Please enter your ${cfg.taxLabel}, or tick the box below.`;
      else if (cfg.validateTax && !cfg.validateTax(taxId)) errors.tax = cfg.taxError;
    }

    if (!postal) errors.pincode = `Please enter your ${cfg.postalLabel.toLowerCase()}.`;
    else if (cfg.validatePostal && !cfg.validatePostal(postal)) errors.pincode = cfg.postalError;

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setFormError("Please fix the highlighted fields.");
      focusFirstInvalid();
      return;
    }
    setFieldErrors({});

    // Prefix the dial code if the user typed a local number.
    const trimmedPhone = phone.trim();
    const normalizedPhone =
      trimmedPhone && cfg.phoneCode && !trimmedPhone.startsWith("+")
        ? `${cfg.phoneCode} ${trimmedPhone}`
        : trimmedPhone;

    setIsSubmitting(true);
    try {
      await registerSupplier({
        email: email.trim(),
        password,
        businessName: businessName.trim(),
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
      // Surface "email already registered" style errors next to the email field.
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
      <main className="mx-auto max-w-6xl px-6 py-16">
        <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-2">
          <div className="space-y-4 rounded-2xl border border-green-200 bg-green-50 p-8 text-center">
            <CheckCircle2 size={32} className="mx-auto text-green-600" />
            <h1 className="text-lg font-semibold text-neutral-900">Account created</h1>
            <p className="text-sm text-neutral-600">
              Your profile is now <span className="font-medium">pending verification</span>. Our
              team reviews new suppliers, and the Verified badge appears on your profile once
              approved. In the meantime you can start adding your products.
            </p>
            <Link
              href="/supply-chain"
              className="inline-flex items-center gap-2 rounded-lg bg-[#3d6bff] px-5 py-2.5 text-sm font-medium text-white transition hover:bg-[#3d6bff]/90"
            >
              Continue to add products
              <ArrowRight size={15} />
            </Link>
          </div>
          <HeroPanel />
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-white">
      {/* Top bar */}
      <header className="border-b border-neutral-100">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <p className="text-lg font-bold tracking-[0.2em] text-neutral-900">METIS</p>

          <p className="text-sm text-neutral-500">
            Already have an account?{" "}
            <Link href="/suppliers/login" className="font-medium text-[#3d6bff] hover:underline">
              Sign in
            </Link>
          </p>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-6 py-10 sm:py-12">
        <div className="grid grid-cols-1 items-start gap-12 lg:grid-cols-2">
          {/* Left: form */}
          <div className="space-y-8">
            <div>
              <p className="text-xs font-medium tracking-wide text-[#3d6bff]">Registration</p>
              <h1 className="mt-2 text-3xl font-semibold leading-tight text-neutral-900">
                Grow your business with the right connections.
              </h1>
              <p className="mt-2 text-sm text-neutral-500">
                Create your supplier profile with one short form. It only takes a couple of
                minutes, and our team verifies every supplier.
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-5" noValidate={false}>
              <StepCard
                step="Step one"
                icon={Lock}
                title="Create your account"
                description="Your login details keep your supplier profile secure."
              >
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label="Work email" span2 error={fieldErrors.email}>
                    <div className="relative">
                      <Mail
                        size={15}
                        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400"
                      />
                      <input
                        required
                        type="email"
                        autoComplete="email"
                        value={email}
                        onChange={(e) => {
                          setEmail(e.target.value);
                          clearError("email");
                        }}
                        placeholder="sales@yourcompany.com"
                        aria-invalid={!!fieldErrors.email}
                        className={inputClass(!!fieldErrors.email, "pl-10")}
                      />
                    </div>
                  </Field>
                  <Field label="Password" span2 error={fieldErrors.password}>
                    <div className="relative">
                      <input
                        required
                        type={showPassword ? "text" : "password"}
                        minLength={8}
                        autoComplete="new-password"
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          clearError("password");
                        }}
                        placeholder="At least 8 characters"
                        aria-invalid={!!fieldErrors.password}
                        className={inputClass(!!fieldErrors.password, "pr-10")}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((s) => !s)}
                        aria-label={showPassword ? "Hide password" : "Show password"}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-600"
                      >
                        {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                  </Field>
                </div>
              </StepCard>

              <StepCard
                step="Step two"
                icon={Building2}
                title="Tell us about your business"
                description="This information helps buyers find and trust you."
              >
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label="Business name" span2 error={fieldErrors.businessName}>
                    <input
                      required
                      autoComplete="organization"
                      value={businessName}
                      onChange={(e) => setBusinessName(e.target.value)}
                      placeholder="Acme Components Pvt. Ltd."
                      className={inputClass()}
                    />
                  </Field>
                  <Field label="Country" error={fieldErrors.country}>
                    <select
                      required
                      autoComplete="country-name"
                      value={country}
                      onChange={(e) => handleCountryChange(e.target.value)}
                      aria-invalid={!!fieldErrors.country}
                      className={inputClass(
                        !!fieldErrors.country,
                        `cursor-pointer ${country ? "" : "text-neutral-400"}`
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
                  <Field label="Phone" error={fieldErrors.phone}>
                    <input
                      required
                      type="tel"
                      autoComplete="tel"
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
                  <div className="space-y-2">
                    <Field
                      label={cfg.taxLabel}
                      error={fieldErrors.tax}
                      hint={
                        noTaxId
                          ? "No problem. We'll ask for another business document during verification."
                          : cfg.taxHint
                      }
                    >
                      <input
                        required={!noTaxId}
                        disabled={noTaxId}
                        value={noTaxId ? "" : gstNumber}
                        onChange={(e) => {
                          setGstNumber(e.target.value);
                          clearError("tax");
                        }}
                        placeholder={cfg.taxPlaceholder}
                        autoCapitalize="characters"
                        aria-invalid={!!fieldErrors.tax}
                        className={inputClass(!!fieldErrors.tax, "disabled:bg-neutral-50 disabled:text-neutral-400")}
                      />
                    </Field>
                    <label className="flex cursor-pointer items-center gap-2 text-xs text-neutral-500">
                      <input
                        type="checkbox"
                        checked={noTaxId}
                        onChange={(e) => {
                          setNoTaxId(e.target.checked);
                          clearError("tax");
                        }}
                        className="h-3.5 w-3.5 rounded border-neutral-300 accent-[#3d6bff]"
                      />
                      I don&apos;t have a {cfg.taxLabel} yet
                    </label>
                  </div>
                  <Field label="Address" span2 error={fieldErrors.address}>
                    <div className="relative">
                      <MapPin
                        size={15}
                        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400"
                      />
                      <input
                        required
                        autoComplete="street-address"
                        value={address}
                        onChange={(e) => {
                          setAddress(e.target.value);
                          clearError("address");
                        }}
                        placeholder="Street address"
                        aria-invalid={!!fieldErrors.address}
                        className={inputClass(!!fieldErrors.address, "pl-10")}
                      />
                    </div>
                  </Field>
                  <Field label="City" error={fieldErrors.city}>
                    <input
                      required
                      autoComplete="address-level2"
                      value={city}
                      onChange={(e) => {
                        setCity(e.target.value);
                        clearError("city");
                      }}
                      placeholder="City"
                      aria-invalid={!!fieldErrors.city}
                      className={inputClass(!!fieldErrors.city)}
                    />
                  </Field>
                  <Field label={cfg.stateLabel} error={fieldErrors.state}>
                    {cfg.states ? (
                      <select
                        required
                        autoComplete="address-level1"
                        value={state}
                        onChange={(e) => {
                          setState(e.target.value);
                          clearError("state");
                        }}
                        aria-invalid={!!fieldErrors.state}
                        className={inputClass(
                          !!fieldErrors.state,
                          `cursor-pointer ${state ? "" : "text-neutral-400"}`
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
                        required
                        autoComplete="address-level1"
                        value={state}
                        onChange={(e) => {
                          setState(e.target.value);
                          clearError("state");
                        }}
                        placeholder={cfg.statePlaceholder}
                        aria-invalid={!!fieldErrors.state}
                        className={inputClass(!!fieldErrors.state)}
                      />
                    )}
                  </Field>
                  <Field label={cfg.postalLabel} error={fieldErrors.pincode}>
                    <input
                      required
                      autoComplete="postal-code"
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
              </StepCard>

              {formError && (
                <div
                  ref={errorRef}
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
                >
                  <AlertCircle size={16} className="mt-0.5 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
                <p className="flex items-center gap-1.5 text-xs text-neutral-500">
                  <ShieldCheck size={13} />
                  Your data is stored securely.
                </p>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#3d6bff] px-5 py-2.5 text-sm font-medium text-white transition hover:bg-[#3d6bff]/90 disabled:opacity-50 sm:w-auto"
                >
                  {isSubmitting ? "Creating account…" : "Create supplier account"}
                  {!isSubmitting && <ArrowRight size={15} />}
                </button>
              </div>
              <p className="text-center text-xs text-neutral-400">
                By continuing, you agree to our{" "}
                <Link href="/terms" className="underline hover:text-neutral-600">
                  supplier terms
                </Link>{" "}
                and{" "}
                <Link href="/privacy" className="underline hover:text-neutral-600">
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
    </main>
  );
}