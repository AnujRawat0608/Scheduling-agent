"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  Briefcase,
  Lock,
  CheckCircle2,
  Mail,
  MapPin,
  ShieldCheck,
  ArrowRight,
  Search,
  Scale,
  Route,
} from "lucide-react";
import { COUNTRIES } from "../../../lib/countries";
import { registerProcurer } from "../../../lib/procurerAuthApi";

// Paints the page, and the strip behind the dock, the same charcoal as the home page.
// Only applies while this page is mounted.
const PAGE_BG_CSS = "html, html.dark, body, html.dark body { background: #0e0e0f !important; }";

// In dark mode the inputs sit on a faint lift instead of the old navy fill.
const inputClass =
  "w-full rounded-lg border border-neutral-200 bg-white px-3.5 py-2.5 text-sm text-neutral-900 outline-none transition placeholder:text-neutral-400 focus:border-[#EA580C] focus:ring-1 focus:ring-[#EA580C] dark:!border-white/15 dark:!bg-white/[0.04] dark:!text-white";

const inputWithIconClass = `${inputClass} pl-10`;

function Field({
  label,
  optional,
  children,
  span2,
}: {
  label: string;
  optional?: boolean;
  children: React.ReactNode;
  span2?: boolean;
}) {
  return (
    <label className={`space-y-1.5 ${span2 ? "col-span-2" : ""}`}>
      <span className="text-xs font-medium tracking-wide text-neutral-500">
        {label}
        {optional && <span className="ml-1 font-normal text-neutral-400">(optional)</span>}
      </span>
      {children}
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
    <section className="space-y-5 rounded-2xl border border-neutral-200 bg-white p-6 dark:!border-white/10 dark:!bg-transparent">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#EA580C]/10 text-[#EA580C]">
          <Icon size={16} />
        </span>
        <div>
          <p className="text-xs font-medium tracking-wide text-[#EA580C]">{step}</p>
          <h2 className="text-sm font-semibold text-neutral-900">{title}</h2>
          <p className="mt-0.5 text-xs text-neutral-500">{description}</p>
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

export default function ProcurerRegisterPage() {
  const router = useRouter();

  // Account
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  // Company details
  const [companyName, setCompanyName] = useState("");
  const [contactName, setContactName] = useState("");
  // The buyer's country is the delivery destination for route risk checks.
  const [country, setCountry] = useState("");
  const [phone, setPhone] = useState("");
  const [gstNumber, setGstNumber] = useState("");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [pincode, setPincode] = useState("");

  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (password.length < 8) {
      setFormError("Password must be at least 8 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setFormError("Passwords don't match.");
      return;
    }
    if (!country) {
      setFormError("Please select your country.");
      return;
    }

    setIsSubmitting(true);
    try {
      await registerProcurer({
        email,
        password,
        companyName,
        country,
        contactName: contactName || undefined,
        phone: phone || undefined,
        gstNumber: gstNumber || undefined,
        address: address || undefined,
        city: city || undefined,
        state: state || undefined,
        pincode: pincode || undefined,
      });

      setIsSuccess(true);
      setTimeout(() => {
        router.push("/procurement/new");
      }, 1500);
    } catch (err) {
      setFormError((err as Error).message);
      setIsSubmitting(false);
    }
  }

  if (isSuccess) {
    return (
      <main className="mx-auto max-w-6xl px-6 py-16">
        <style>{PAGE_BG_CSS}</style>
        <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-2">
          <div className="space-y-3 rounded-2xl border border-green-200 bg-green-50 p-8 text-center">
            <CheckCircle2 size={32} className="mx-auto text-green-600" />
            <h1 className="text-lg font-semibold text-neutral-900">Account created</h1>
            <p className="text-sm text-neutral-600">
              Taking you to procurement to start requesting quotes…
            </p>
          </div>
          <HeroPanel />
        </div>
      </main>
    );
  }

  return (
    // min-h leaves room for the layout's pb-28 (7rem), so the page is exactly one screen tall
    // when the content is short, instead of always scrolling.
    <main className="min-h-[calc(100vh-7rem)] bg-white dark:!bg-[#0e0e0f]">
      <style>{PAGE_BG_CSS}</style>

      {/* Top bar */}
      <header className="border-b border-neutral-100 dark:!border-white/10">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Link
            href="/"
            className="text-sm font-bold uppercase tracking-[0.3em] text-neutral-900"
          >
            Metis
          </Link>
          <p className="text-sm text-neutral-500">
            Already have an account?{" "}
            <Link href="/procurement/login" className="font-medium text-[#EA580C] hover:underline">
              Sign in
            </Link>
          </p>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-6 py-12">
        <div className="grid grid-cols-1 items-start gap-12 lg:grid-cols-2">
          {/* Left: form */}
          <div className="space-y-8">
            <div>
              <p className="text-xs font-medium tracking-wide text-[#EA580C]">Registration</p>
              <h1 className="mt-2 text-3xl font-semibold leading-tight text-neutral-900">
                Buy smarter with the right connections.
              </h1>
              <p className="mt-2 text-sm text-neutral-500">
                Create your procurement profile in a few simple steps. It only takes a couple of
                minutes.
              </p>

              <div className="mt-6 flex items-center gap-3">
                <div className="flex flex-1 gap-1.5">
                  <div className="h-1.5 flex-1 rounded-full bg-[#EA580C]" />
                  <div className="h-1.5 flex-1 rounded-full bg-neutral-200 dark:!bg-white/15" />
                  <div className="h-1.5 flex-1 rounded-full bg-neutral-200 dark:!bg-white/15" />
                </div>
                <span className="text-xs text-neutral-400">1 of 3</span>
              </div>
            </div>

            <form onSubmit={handleSubmit} className="space-y-5">
              <StepCard
                step="Step one"
                icon={Lock}
                title="Create your account"
                description="Your login details keep your procurement profile secure."
              >
                <div className="grid grid-cols-2 gap-4">
                  <Field label="Work email" span2>
                    <div className="relative">
                      <Mail
                        size={15}
                        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400"
                      />
                      <input
                        required
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="procurement@yourcompany.com"
                        className={inputWithIconClass}
                      />
                    </div>
                  </Field>
                  <Field label="Password">
                    <input
                      required
                      type="password"
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="At least 8 characters"
                      className={inputClass}
                    />
                  </Field>
                  <Field label="Confirm password">
                    <input
                      required
                      type="password"
                      minLength={8}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Repeat password"
                      className={inputClass}
                    />
                  </Field>
                </div>
              </StepCard>

              <StepCard
                step="Step two"
                icon={Briefcase}
                title="Tell us about your business"
                description="This information helps suppliers know who they're quoting."
              >
                <div className="grid grid-cols-2 gap-4">
                  <Field label="Business name" span2>
                    <input
                      required
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      placeholder="Acme Components Co., Ltd"
                      className={inputClass}
                    />
                  </Field>
                  <Field label="Country">
                    <select
                      required
                      autoComplete="off"
                      value={country}
                      onChange={(e) => setCountry(e.target.value)}
                      className={`${inputClass} cursor-pointer ${country ? "" : "text-neutral-400"}`}
                    >
                      <option value="">Select country</option>
                      {COUNTRIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Contact person" optional>
                    <input
                      value={contactName}
                      onChange={(e) => setContactName(e.target.value)}
                      placeholder="Full name"
                      className={inputClass}
                    />
                  </Field>
                  <Field label="Phone" optional>
                    <input
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="Include country code"
                      className={inputClass}
                    />
                  </Field>
                  <Field label="Tax / VAT / GST number" optional>
                    <input
                      value={gstNumber}
                      onChange={(e) => setGstNumber(e.target.value)}
                      placeholder="Business registration or tax ID"
                      className={inputClass}
                    />
                  </Field>
                  <Field label="Postal code" optional>
                    <input
                      value={pincode}
                      onChange={(e) => setPincode(e.target.value)}
                      placeholder="e.g. 518000"
                      className={inputClass}
                    />
                  </Field>
                  <Field label="Address" optional span2>
                    <div className="relative">
                      <MapPin
                        size={15}
                        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400"
                      />
                      <input
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        placeholder="Street address"
                        className={inputWithIconClass}
                      />
                    </div>
                  </Field>
                  <Field label="City" optional>
                    <input
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="City"
                      className={inputClass}
                    />
                  </Field>
                  <Field label="State / Province" optional>
                    <input
                      value={state}
                      onChange={(e) => setState(e.target.value)}
                      placeholder="e.g. Guangdong"
                      className={inputClass}
                    />
                  </Field>
                </div>
              </StepCard>

              {formError && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                  {formError}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
                <p className="flex items-center gap-1.5 text-xs text-neutral-500">
                  <ShieldCheck size={13} />
                  Your details are encrypted and protected.
                </p>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#EA580C] px-5 py-2.5 text-sm font-medium text-white transition hover:bg-[#EA580C]/90 disabled:opacity-50"
                >
                  {isSubmitting ? "Creating account…" : "Create procurer account"}
                  {!isSubmitting && <ArrowRight size={15} />}
                </button>
              </div>
              <p className="text-center text-xs text-neutral-400">
                By continuing, you agree to our procurement terms.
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