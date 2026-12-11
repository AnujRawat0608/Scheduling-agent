"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  Lock,
  Mail,
  Eye,
  EyeOff,
  ShieldCheck,
  ArrowRight,
  ClipboardList,
  FileText,
  Truck,
} from "lucide-react";
import { loginProcurer } from "../../../lib/procurerAuthApi";
import { PortalFooter } from "../../../components/PortalFooter";

// Paints the page, and the strip behind the dock, the same charcoal as the home page.
// Only applies while this page is mounted.
const PAGE_BG_CSS = "html, html.dark, body, html.dark body { background: #0e0e0f !important; }";

// This page is always dark, so the palette is hardcoded (no light/dark pairs).
const inputClass =
  "w-full rounded-lg border border-white/15 bg-white/[0.04] py-2.5 pl-10 pr-3.5 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-[#EA580C] focus:ring-1 focus:ring-[#EA580C]";

const PANEL_POINTS = [
  {
    icon: ClipboardList,
    title: "Your open requests",
    body: "See what Metis is sourcing for you right now.",
  },
  {
    icon: FileText,
    title: "Quotes waiting for review",
    body: "Compare supplier replies and approve a plan.",
  },
  {
    icon: Truck,
    title: "Orders in progress",
    body: "Follow each order and get an email when it ships.",
  },
];

const PANEL_REQUESTS = [
  { name: "200 × M4 stainless bolts", status: "Awaiting approval", tone: "warn" },
  { name: "Hydraulic seals, 50 units", status: "3 quotes in", tone: "good" },
  { name: "PCB connectors, 1,000 units", status: "Shipped", tone: "muted" },
] as const;

const STATUS_TONES = {
  good: "border-[#EA580C]/30 bg-[#EA580C]/15 text-[#fb923c]",
  warn: "border-amber-500/30 bg-amber-500/10 text-amber-300",
  muted: "border-white/15 bg-white/5 text-white/60",
};

function HeroPanel() {
  return (
    <div className="sticky top-8 hidden self-start overflow-hidden rounded-2xl border border-white/10 bg-[#161618] p-8 text-white lg:block">
      <p className="text-xs font-medium tracking-wide text-white/50">Welcome back</p>
      <h2 className="mt-2 text-2xl font-semibold leading-snug">Pick up where you left off.</h2>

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

      {/* Example only: labelled so nobody mistakes it for real data */}
      <div aria-hidden="true" className="mt-8 rounded-xl border border-white/10 bg-white/[0.03] p-4">
        <p className="mb-3 text-[11px] text-white/45">Example · your requests</p>
        <div className="space-y-2">
          {PANEL_REQUESTS.map((r) => (
            <div
              key={r.name}
              className="flex items-center justify-between gap-3 border-b border-white/5 pb-2 text-[13px] text-white/70 last:border-0 last:pb-0"
            >
              <span>{r.name}</span>
              <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] ${STATUS_TONES[r.tone]}`}>
                {r.status}
              </span>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-6 flex items-center gap-1.5 border-t border-white/10 pt-4 text-xs text-white/50">
        <ShieldCheck size={13} />
        Secure procurement portal
      </div>
    </div>
  );
}

export default function ProcurerLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setIsSubmitting(true);
    try {
      await loginProcurer(email, password);
      router.push("/procurement/new");
    } catch (err) {
      setFormError((err as Error).message);
      setIsSubmitting(false);
    }
  }

  return (
    // Flex column: the content area grows (flex-1) so the footer sits at the bottom of the screen.
    // min-h leaves room for the layout's pb-28 (7rem) for the dock.
    <main className="-mb-28 flex min-h-screen flex-col bg-[#0e0e0f] text-white">
      <style>{PAGE_BG_CSS}</style>

      {/* Top bar */}
      <header className="border-b border-white/10">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <p className="text-lg font-bold tracking-[0.3em] text-white">METIS</p>
          <p className="text-sm text-white/55">
            New here?{" "}
            <Link href="/procurement/register" className="font-medium text-[#EA580C] hover:underline">
              Register as a procurer
            </Link>
          </p>
        </div>
      </header>

      <div className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">
        <div className="grid grid-cols-1 items-start gap-12 lg:grid-cols-2">
          {/* Left: form */}
          <div className="space-y-8">
            <div>
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#EA580C]/10 text-[#EA580C]">
                <Lock size={18} />
              </span>
              <p className="mt-4 text-xs font-medium tracking-wide text-[#EA580C]">
                Procurer access
              </p>
              <h1 className="mt-2 text-3xl font-semibold leading-tight text-white">
                Welcome back.
              </h1>
              <p className="mt-2 text-sm text-white/55">
                Sign in to send quotes, track orders, and manage your supplier relationships.
              </p>
            </div>

            <form
              onSubmit={handleSubmit}
              className="space-y-5 rounded-2xl border border-white/10 p-6"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-white">Sign in to your account</h2>
                  <p className="mt-0.5 text-xs text-white/55">
                    Use the email linked to your procurement profile.
                  </p>
                </div>
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.06] text-white/40">
                  <ShieldCheck size={15} />
                </span>
              </div>

              <label className="block space-y-1.5">
                <span className="text-xs font-medium tracking-wide text-white/55">Work email</span>
                <div className="relative">
                  <Mail
                    size={15}
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-white/40"
                  />
                  <input
                    required
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="procurement@yourcompany.com"
                    className={inputClass}
                  />
                </div>
              </label>

              <label className="block space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium tracking-wide text-white/55">Password</span>
                  <Link
                    href="/procurement/forgot-password"
                    className="text-xs text-[#EA580C] hover:underline"
                  >
                    Forgot password?
                  </Link>
                </div>
                <div className="relative">
                  <Lock
                    size={15}
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-white/40"
                  />
                  <input
                    required
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className={`${inputClass} !pr-10`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-white/40 transition hover:text-white/70"
                  >
                    {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </label>

              {formError && (
                <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
                  {formError}
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmitting}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#EA580C] px-4 py-2.5 text-sm font-medium text-white transition hover:bg-[#EA580C]/90 disabled:opacity-50"
              >
                {isSubmitting ? "Signing in…" : "Sign in"}
                {!isSubmitting && <ArrowRight size={15} />}
              </button>

              <p className="flex items-center justify-center gap-1.5 text-xs text-white/40">
                <ShieldCheck size={13} />
                Your account is protected with secure login.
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