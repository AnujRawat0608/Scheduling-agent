"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { DM_Sans, Outfit } from "next/font/google";
import { CircleAlert, Eye, EyeOff, Layers, LoaderCircle, ShieldCheck, Zap } from "lucide-react";
import { loginProcurer } from "../../../lib/procurerAuthApi";

const bodyFont = DM_Sans({ subsets: ["latin"] });
const headingFont = Outfit({ subsets: ["latin"] });

// This page is always light, including the strip behind the dock.
const PAGE_BG_CSS = "html, html.dark, body, html.dark body { background: #f8fafc !important; }";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const INPUT_CLASS =
  "h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-orange-600 focus:ring-2 focus:ring-orange-600/20";

const LINK_CLASS =
  "font-medium text-[#F54900] transition-colors hover:text-orange-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600";

const POINTS = [
  {
    icon: Layers,
    title: "Compare quotes side by side",
    body: "Supplier pricing, lead times, and compliance in a single table.",
  },
  {
    icon: Zap,
    title: "Move from request to order",
    body: "Approve a plan and the order goes out without leaving the portal.",
  },
  {
    icon: ShieldCheck,
    title: "Keep a clear audit trail",
    body: "Every request, quote, and approval stays on record.",
  },
];

function AuthAside() {
  return (
    <aside className="rounded-xl border border-slate-200/70 bg-slate-100/70 p-6 sm:p-10 lg:col-span-5">
      <p className="inline-flex items-center gap-2 rounded-full border border-orange-100 bg-orange-50 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-orange-800">
        <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
        Secure procurement portal
      </p>
      <h2 className={`${headingFont.className} mt-6 text-2xl font-semibold leading-snug tracking-tight text-slate-900`}>
        Everything you source, in one place.
      </h2>
      <p className="mt-3 text-sm leading-relaxed text-slate-600">
        Mettis finds suppliers, compares their quotes, and waits for your approval — so purchases
        stay on schedule and on record.
      </p>

      <ul className="mt-8 space-y-6">
        {POINTS.map(({ icon: Icon, title, body }) => (
          <li key={title} className="flex items-start gap-4">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-[#F54900]">
              <Icon className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <p className="text-sm font-semibold text-slate-900">{title}</p>
              <p className="mt-1 text-sm leading-relaxed text-slate-600">{body}</p>
            </div>
          </li>
        ))}
      </ul>

      <p className="mt-10 border-t border-slate-200 pt-6 text-xs leading-relaxed text-slate-500">
        Sessions are encrypted in transit and expire automatically. Access is limited to registered
        procurers.
      </p>
    </aside>
  );
}

export default function ProcurerLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (isSubmitting) return;
    setFormError(null);

    const errors: { email?: string; password?: string } = {};
    if (!email.trim()) errors.email = "Enter your work email.";
    else if (!EMAIL_PATTERN.test(email.trim())) errors.email = "Enter a valid email address.";
    if (!password) errors.password = "Enter your password.";
    setFieldErrors(errors);
    if (errors.email || errors.password) return;

    setIsSubmitting(true);
    try {
      await loginProcurer(email.trim(), password);
      router.push("/procurement/new");
    } catch (err) {
      setFormError((err as Error).message);
      setIsSubmitting(false);
    }
  }

  return (
    <main className={`${bodyFont.className} -mb-28 flex min-h-screen flex-col bg-slate-50 text-slate-900`}>
      <style>{PAGE_BG_CSS}</style>

      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-6 py-5">
          <p className={`${headingFont.className} flex items-center gap-2 text-lg font-bold tracking-[0.25em]`}>
            <span className="h-2.5 w-2.5 rounded-[3px] bg-[#F54900]" aria-hidden="true" />
            METTIS
          </p>
          <p className="text-sm text-slate-600">
            New to Mettis?{" "}
            <Link href="/procurement/register" className={LINK_CLASS}>
              Register as a procurer
            </Link>
          </p>
        </div>
      </header>

      <div className="mx-auto w-full max-w-6xl flex-1 px-6 py-10 lg:py-16">
        <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12 lg:gap-10">
          <section
            aria-labelledby="signin-heading"
            className="rounded-xl border border-slate-200/90 bg-white p-6 shadow-sm sm:p-10 lg:col-span-7"
          >
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">
              Procurer access
            </p>
            <h1
              id="signin-heading"
              className={`${headingFont.className} mt-3 text-3xl font-semibold tracking-tight text-slate-900 sm:text-4xl`}
            >
              Sign in to Mettis
            </h1>
            <p className="mt-3 max-w-lg text-base leading-relaxed text-slate-700">
              Raise sourcing requests, review supplier quotes, and follow orders through approval
              and delivery.
            </p>

            <form onSubmit={handleSubmit} noValidate className="mt-8">
              {formError && (
                <div
                  role="alert"
                  className="mb-6 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
                >
                  <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{formError}</span>
                </div>
              )}

              <div>
                <label htmlFor="login-email" className="block text-sm font-medium text-slate-800">
                  Work email
                </label>
                <input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  autoFocus
                  placeholder="name@company.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  aria-invalid={Boolean(fieldErrors.email)}
                  aria-describedby={fieldErrors.email ? "login-email-error" : undefined}
                  className={`${INPUT_CLASS} mt-1.5`}
                />
                {fieldErrors.email && (
                  <p id="login-email-error" className="mt-1.5 text-sm text-rose-700">
                    {fieldErrors.email}
                  </p>
                )}
              </div>

              <div className="mt-5">
                <div className="flex items-center justify-between gap-4">
                  <label htmlFor="login-password" className="block text-sm font-medium text-slate-800">
                    Password
                  </label>
                  <Link href="/procurement/forgot-password" className={`${LINK_CLASS} text-sm`}>
                    Forgot password?
                  </Link>
                </div>
                <div className="relative mt-1.5">
                  <input
                    id="login-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    placeholder="Enter your password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    aria-invalid={Boolean(fieldErrors.password)}
                    aria-describedby={fieldErrors.password ? "login-password-error" : undefined}
                    className={`${INPUT_CLASS} pr-11`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    aria-pressed={showPassword}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1.5 text-slate-400 transition-colors hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
                {fieldErrors.password && (
                  <p id="login-password-error" className="mt-1.5 text-sm text-rose-700">
                    {fieldErrors.password}
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="mt-8 inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#F54900] text-sm font-medium text-white shadow-sm transition-colors hover:bg-orange-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSubmitting && <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />}
                {isSubmitting ? "Signing in…" : "Sign in"}
              </button>
            </form>
          </section>

          <AuthAside />
        </div>
      </div>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-8 text-sm text-slate-500">
          <p>© {new Date().getFullYear()} Mettis. All rights reserved.</p>
          <Link href="/support" className="font-medium text-slate-600 hover:text-slate-900">
            Support
          </Link>
        </div>
      </footer>
    </main>
  );
}