"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import Link from "next/link";
import { Maximize2, X } from "lucide-react";
import { Inter, IBM_Plex_Mono } from "next/font/google";
import { getCalApi } from "@calcom/embed-react";

// Edit these to change where the buttons go.
const CONTACT_EMAIL = "iamanuj681@gmail.com"; // swap for hello@<your-domain> when you have one
const TRY_LIVE_HREF = "/try"; // asks whether the visitor is a buyer or a supplier
const SUPPLIER_REGISTER_HREF = "/suppliers/register";
const SUPPLIER_LOGIN_HREF = "/suppliers/login";
const CAL_LINK = "https://cal.com/anuj-rawat-vfzyzd/30min";
const LINKEDIN_HREF = "https://www.linkedin.com/company/metiiss/";
const X_HREF = "https://x.com/AnujRawat296334";

const inter = Inter({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600"],
  variable: "--font-body",
});

const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-mono",
});

const focusRing =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7aa4ff]";

const mono = { fontFamily: "var(--font-mono)" } as const;

/* ---------- outline (drives the left sidebar and the section ids) ---------- */

type NavItem = { id: string; label: string; num?: string };
type NavGroup = { group: string; items: NavItem[] };

const NAV: NavGroup[] = [
  {
    group: "Overview",
    items: [
      { id: "problem", label: "The problem" },
      { id: "approach", label: "The approach" },
    ],
  },
  {
    group: "You define",
    items: [{ id: "ask", num: "01", label: "The request" }],
  },
  {
    group: "Metis does",
    items: [
      { id: "sourcing", num: "02", label: "Sourcing" },
      { id: "compare", num: "03", label: "Compare" },
      { id: "route", num: "04", label: "Route risk" },
    ],
  },
  {
    group: "You decide",
    items: [
      { id: "approve", num: "05", label: "Approve" },
      { id: "status", num: "06", label: "Status" },
    ],
  },
  {
    group: "More",
    items: [
      { id: "suppliers", label: "For suppliers" },
      { id: "pilot", label: "Free pilot" },
    ],
  },
];

const ALL_IDS = NAV.flatMap((g) => g.items.map((i) => i.id));

function useActiveSection(ids: string[]) {
  const [active, setActive] = useState(ids[0]);
  useEffect(() => {
    const els = ids
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => el !== null);
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) setActive(e.target.id);
        });
      },
      { rootMargin: "-20% 0px -70% 0px" }
    );
    els.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [ids]);
  return active;
}

/* ---------- small building blocks ---------- */

/** Primary = white, high contrast, used once per section. Secondary = outline. */
function Cta({
  href,
  variant = "primary",
  children,
}: {
  href: string;
  variant?: "primary" | "secondary";
  children: React.ReactNode;
}) {
  const base = `inline-block rounded-sm px-5 py-3 text-[13px] font-medium uppercase tracking-[0.08em] transition-colors ${focusRing}`;
  const styles =
    variant === "primary"
      ? "metis-primary bg-white text-black hover:opacity-85"
      : "border border-white/25 text-white hover:bg-white/10";
  return (
    <Link
      href={href}
      className={`${base} ${styles}`}
      style={variant === "primary" ? { ...mono, backgroundColor: "#ffffff", color: "#000000" } : mono}
    >
      {children}
    </Link>
  );
}

/** Opens the Cal.com booking popup. Cal is initialised once in Home via getCalApi. */
function BookCallButton({
  children,
  size = "md",
}: {
  children: React.ReactNode;
  size?: "sm" | "md";
}) {
  const pad = size === "sm" ? "px-4 py-2.5" : "px-5 py-3";
  return (
    <button
      type="button"
      data-cal-link={CAL_LINK}
      data-cal-config='{"layout":"month_view"}'
      className={`metis-primary inline-block rounded-sm bg-white ${pad} text-[13px] font-medium uppercase tracking-[0.08em] text-black transition-opacity hover:opacity-85 ${focusRing}`}
      style={{ ...mono, backgroundColor: "#ffffff", color: "#000000", border: 0 }}
    >
      {children}
    </button>
  );
}

function TextLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className={`rounded text-white/70 underline decoration-white/30 underline-offset-4 transition-colors hover:text-white ${focusRing}`}
    >
      {children}
    </Link>
  );
}

function Eyebrow({ num, children }: { num?: string; children: React.ReactNode }) {
  return (
    <div
      className="mb-4 text-[12px] uppercase tracking-[0.12em] text-white/50"
      style={mono}
    >
      {num && <span className="mr-3 text-[#7aa4ff]">{num}</span>}
      {children}
    </div>
  );
}

function H2({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="mb-4 max-w-[620px] text-[30px] font-light leading-[1.2] tracking-[-0.01em] md:text-[44px]">
      {children}
    </h2>
  );
}

function Body({ children }: { children: React.ReactNode }) {
  return <p className="max-w-[640px] text-[18px] leading-[1.7] text-white/60">{children}</p>;
}

function Section({
  id,
  children,
}: {
  id: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-24 border-t border-white/10 py-20">
      {children}
    </section>
  );
}

type Tone = "good" | "warn" | "muted";

function Pill({ tone = "muted", children }: { tone?: Tone; children: React.ReactNode }) {
  const tones: Record<Tone, string> = {
    good: "border-[#3d6bff]/30 bg-[#3d6bff]/15 text-[#7aa4ff]",
    warn: "border-amber-500/30 bg-amber-500/10 text-amber-300",
    muted: "border-white/15 bg-white/5 text-white/60",
  };
  return (
    <span className={`inline-block rounded-full border px-2.5 py-1 text-[11px] ${tones[tone]}`}>
      {children}
    </span>
  );
}

/** Every mock-up is labelled so nobody mistakes it for a real result. */
function Card({ label = "Example", children }: { label?: string; children: React.ReactNode }) {
  return (
    <div
      aria-hidden="true"
      className="max-w-[520px] rounded-md border border-white/10 bg-white/[0.03] p-5"
    >
      <div className="mb-3 text-[11px] uppercase tracking-[0.1em] text-white/45" style={mono}>
        {label}
      </div>
      {children}
    </div>
  );
}

/**
 * A real screen recording. File lives in apps/web/public/demos/
 * Has an "enlarge" button: the video grows to about 1100px wide (90% of the screen on small
 * screens) over a dimmed page. It is drawn through a portal to document.body so that
 * position: fixed is never affected by a transformed ancestor.
 */
function Demo({
  src,
  label = "Real recording",
  priority = false,
}: {
  src: string; // e.g. "/demos/hero.webm"
  label?: string;
  priority?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [startAt, setStartAt] = useState(0);
  const inlineRef = useRef<HTMLVideoElement>(null);

  const open = () => {
    setStartAt(inlineRef.current?.currentTime ?? 0); // continue from the same moment
    inlineRef.current?.pause();
    setExpanded(true);
  };

  const close = () => {
    setExpanded(false);
    inlineRef.current?.play().catch(() => {});
  };

  // Esc closes, and the page behind doesn't scroll while open
  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [expanded]);

  return (
    <>
      <figure className="group relative overflow-hidden rounded-md border border-white/10 bg-white/[0.03]">
        <video
          ref={inlineRef}
          className="block h-auto w-full motion-reduce:hidden"
          autoPlay
          muted
          loop
          playsInline
          preload={priority ? "auto" : "metadata"}
          aria-label="Screen recording of Metis sourcing a part"
        >
          <source src={src} type="video/webm" />
        </video>

        <button
          type="button"
          onClick={open}
          aria-label="Enlarge video"
          className={`absolute right-3 top-3 grid h-9 w-9 place-items-center rounded-md bg-black/60 text-white opacity-100 backdrop-blur transition hover:bg-black/80 focus-visible:opacity-100 motion-reduce:hidden lg:opacity-0 lg:group-hover:opacity-100 ${focusRing}`}
        >
          <Maximize2 size={18} aria-hidden />
        </button>

        <figcaption
          className="border-t border-white/10 px-4 py-2 text-[11px] uppercase tracking-[0.1em] text-white/50"
          style={mono}
        >
          {label}
        </figcaption>
      </figure>

      {expanded &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Enlarged demo video"
            onClick={close}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm md:p-8"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative w-[min(1100px,90vw)] overflow-hidden rounded-md border border-white/10 bg-black shadow-[0_30px_80px_-10px_rgba(0,0,0,0.8)]"
            >
              <video
                className="block max-h-[85vh] w-full"
                autoPlay
                muted
                loop
                playsInline
                controls
                onLoadedMetadata={(e) => {
                  e.currentTarget.currentTime = startAt;
                }}
              >
                <source src={src} type="video/webm" />
              </video>

              <button
                type="button"
                onClick={close}
                aria-label="Close video"
                autoFocus
                className={`absolute right-3 top-3 grid h-9 w-9 place-items-center rounded-md bg-black/60 text-white backdrop-blur transition hover:bg-black/80 ${focusRing}`}
              >
                <X size={18} aria-hidden />
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}

/** A real screenshot. File lives in apps/web/public/demos/ */
function Shot({
  src,
  alt,
  width,
  height,
  label = "Real screenshot",
}: {
  src: string;
  alt: string;
  width: number;
  height: number;
  label?: string;
}) {
  return (
    <figure className="overflow-hidden rounded-md border border-white/10 bg-white/[0.03]">
      <Image src={src} alt={alt} width={width} height={height} className="block h-auto w-full" />
      <figcaption
        className="border-t border-white/10 px-4 py-2 text-[11px] uppercase tracking-[0.1em] text-white/50"
        style={mono}
      >
        {label}
      </figcaption>
    </figure>
  );
}

/* ---------- sidebar ---------- */

function Sidebar({ active }: { active: string }) {
  return (
    <nav aria-label="Page outline" className="space-y-6">
      {NAV.map((group) => (
        <div key={group.group}>
          <div
            className="mb-3 text-[11px] uppercase tracking-[0.14em] text-white/40"
            style={mono}
          >
            {group.group}
          </div>
          <ul className="border-l border-white/10">
            {group.items.map((item) => {
              const isActive = active === item.id;
              return (
                <li key={item.id}>
                  <a
                    href={`#${item.id}`}
                    aria-current={isActive ? "true" : undefined}
                    className={`-ml-px flex items-baseline gap-3 border-l-2 py-1 pl-4 text-[14px] transition-colors ${focusRing} ${
                      isActive
                        ? "border-white text-white"
                        : "border-transparent text-white/50 hover:text-white/80"
                    }`}
                  >
                    {item.num && (
                      <span className="w-5 text-[11px] text-white/40" style={mono}>
                        {item.num}
                      </span>
                    )}
                    {item.label}
                  </a>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

/* ---------- page content ---------- */

type Step = {
  id: string;
  num: string;
  label: string;
  title: string;
  body: string;
  mock: React.ReactNode;
};

const STEPS: Step[] = [
  {
    id: "ask",
    num: "01",
    label: "The request",
    title: "Say what you need, once.",
    body: "Describe the part in plain language, with the quantity and the date it has to land. That's the whole request. No forms, no procurement portal.",
    mock: (
      <Card label="Example · new request">
        <div className="mb-4 text-sm text-white/80">
          &ldquo;200 units, M4 stainless bolts, need by the 18th.&rdquo;
        </div>
        <Pill tone="good">Received — sourcing started</Pill>
      </Card>
    ),
  },
  {
    id: "sourcing",
    num: "02",
    label: "Sourcing",
    title: "Suppliers found and compared for you.",
    body: "Metis searches registered suppliers and the public web, then builds one comparison across price, lead time, minimum order quantity and your deadline. Offers found on the web are marked unverified and link to the supplier's own site.",
    mock: (
      <Card label="Example · supplier comparison">
        <div className="space-y-2">
          {[
            { name: "Supplier A", tag: "Verified", tone: "good" as Tone, detail: "$50.00 · 2 days" },
            { name: "Supplier B", tag: "Verified", tone: "good" as Tone, detail: "$54.20 · 5 days" },
            {
              name: "Supplier C",
              tag: "Web, unverified",
              tone: "warn" as Tone,
              detail: "$47.90 · lead time assumed",
            },
          ].map((r) => (
            <div
              key={r.name}
              className="flex items-center justify-between gap-3 border-b border-white/5 pb-2 text-sm text-white/70 last:border-0 last:pb-0"
            >
              <span className="flex flex-wrap items-center gap-2">
                {r.name}
                <Pill tone={r.tone}>{r.tag}</Pill>
              </span>
              <span className="text-[11px] text-white/50">{r.detail}</span>
            </div>
          ))}
        </div>
      </Card>
    ),
  },
  {
    id: "compare",
    num: "03",
    label: "Compare",
    title: "One plan, not nine quotes.",
    body: "Metis ranks plans on total cost, with price, tax and shipping converted to your currency, and on lead time against your date. It explains its pick and shows alternatives, including a split across suppliers when no single one covers everything.",
    mock: (
      <Card label="Example · recommended plan">
        <div className="mb-3 flex items-center justify-between text-sm">
          <span className="font-medium text-white">Single supplier</span>
          <span className="rounded-full bg-[#3d6bff] px-2.5 py-1 text-[11px] font-medium text-white">
            Recommended
          </span>
        </div>
        <div className="space-y-1 text-[13px] text-white/60">
          <div>Cheapest · fastest · arrives 12d before deadline</div>
          <div>2 alternative plans available</div>
        </div>
      </Card>
    ),
  },
  {
    id: "route",
    num: "04",
    label: "Route risk",
    title: "Know the route before you commit.",
    body: "Pick the supplier's region and your destination. Metis shows disruption on the lane from public news, so a blocked strait doesn't surprise you after you've ordered. Coverage is growing and currently focuses on key sea chokepoints.",
    mock: (
      <Card label="Example · lane check">
        <div className="mb-3 flex items-center justify-between text-sm">
          <span className="font-medium text-white">Sea freight</span>
          <Pill tone="warn">Elevated</Pill>
        </div>
        <div className="mb-3 flex flex-wrap gap-2">
          <Pill tone="warn">Bab-el-Mandeb Strait</Pill>
          <Pill tone="good">Suez Canal</Pill>
        </div>
        <div className="text-[13px] text-white/60">
          Air: no tracked chokepoints, so no data. Road: not viable.
        </div>
      </Card>
    ),
  },
  {
    id: "approve",
    num: "05",
    label: "Approve",
    title: "Nothing goes out until you approve.",
    body: "Review the plan and approve it. Metis then sends RFQs to the chosen suppliers, who reply from their own portal. You can also order straight from catalog suppliers.",
    mock: (
      <Card label="Example · approval">
        <div className="flex items-center justify-between">
          <div className="text-sm text-white/70">Plan total: $1,240</div>
          <span className="rounded-full bg-[#3d6bff] px-3 py-1.5 text-[11px] font-medium text-white">
            Approve this plan
          </span>
        </div>
      </Card>
    ),
  },
  {
    id: "status",
    num: "06",
    label: "Status",
    title: "See where each order stands.",
    body: "Follow every request and RFQ in one place, and get an email when a supplier ships your order.",
    mock: (
      <Card label="Example · order status">
        <div className="space-y-2 text-[13px] text-white/60">
          <div><span className="text-[#7aa4ff]">✓</span> RFQ sent</div>
          <div><span className="text-[#7aa4ff]">✓</span> Quote received</div>
          <div><span className="text-[#7aa4ff]">✓</span> Order confirmed</div>
          <div className="text-white/40">Shipped: you get an email</div>
        </div>
      </Card>
    ),
  },
];

export default function Home() {
  // Initialise the Cal.com popup once; every BookCallButton on the page picks it up.
  useEffect(() => {
    (async () => {
      const cal = await getCalApi();
      cal("ui", { theme: "dark", layout: "month_view" });
    })();
  }, []);

  const active = useActiveSection(ALL_IDS);

  return (
    <div
      className={`${inter.variable} ${plexMono.variable} min-h-screen text-white`}
      style={{ fontFamily: "var(--font-body)", background: "#0e0e0f" }}
    >
      {/* The layout reserves space at the bottom for the floating dock. That space shows the
          body background, which is white, so paint it black while this page is mounted. */}
      <style>{`
        html, html.dark, body, html.dark body { background: #0e0e0f !important; } html body aside.metis-outline.metis-outline { background: #0e0e0f !important; }
        @media (prefers-reduced-motion: no-preference) { html { scroll-behavior: smooth; } } html body .metis-primary.metis-primary { background-color: #ffffff !important; color: #000000 !important; }
      `}</style>

      {/* TOP BAR: logo left, one primary action right */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#0e0e0f]/90 backdrop-blur">
        <div className="flex h-16 items-center justify-between px-6 lg:px-6">
          <div className="flex items-center gap-8">
            <Link
              href="/"
              aria-label="Metis home"
              className={`flex items-center gap-3 rounded ${focusRing}`}
            >
              <Image src="/metis-icon.png" alt="" width={32} height={32} priority />
              <span className="text-[14px] font-semibold tracking-[0.3em]" style={mono}>
                METIS
              </span>
            </Link>
            <nav aria-label="Main" className="hidden items-center gap-6 text-[14px] text-white/60 md:flex">
              <a href="#ask" className={`rounded transition-colors hover:text-white ${focusRing}`}>
                How it works
              </a>
              <a
                href="#suppliers"
                className={`rounded transition-colors hover:text-white ${focusRing}`}
              >
                For suppliers
              </a>
              <a href="#pilot" className={`rounded transition-colors hover:text-white ${focusRing}`}>
                Pilot
              </a>
            </nav>
          </div>
          <div className="flex items-center gap-5">
            <Link
              href={TRY_LIVE_HREF}
              className={`hidden rounded text-[14px] text-white/60 transition-colors hover:text-white sm:inline ${focusRing}`}
            >
              Try free, no login
            </Link>
            <BookCallButton size="sm">Book a walkthrough</BookCallButton>
          </div>
        </div>
      </header>

      <div className="flex px-6 lg:pl-0 lg:pr-6">
        {/* LEFT OUTLINE (desktop only) */}
        <aside className="metis-outline lg:pl-6 sticky top-16 hidden h-[calc(100vh-4rem)] w-[260px] shrink-0 self-start overflow-y-auto py-10 pr-6 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:block !bg-transparent">
          <Sidebar active={active} />
        </aside>

        <main className="min-w-0 max-w-[1100px] flex-1 lg:pl-10">
          {/* HERO */}
          <section className="pb-20 pt-14 md:pt-24">
            <Eyebrow>For teams that source physical parts</Eyebrow>
            <h1 className="mb-8 max-w-[900px] text-[40px] font-light leading-[1.1] tracking-[-0.02em] md:text-[64px]">
              Sourcing for physical parts, ready for your approval.
            </h1>
            <p className="mb-10 max-w-[900px] text-[20px] font-light leading-[1.6] text-white/60 md:text-[24px]">
              Describe the part, the quantity and the date. Metis searches registered suppliers and the
              public web, compares them on price, lead time and your deadline, and checks the
              shipping route for disruption. Nothing goes out until you approve.
            </p>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
              <BookCallButton>Book a walkthrough</BookCallButton>
              <TextLink href={TRY_LIVE_HREF}>Or try it free, no login</TextLink>
            </div>
            <p className="mt-4 text-[13px] text-white/45">
              20 minutes with the founder. A few free pilot spots are open.
            </p>

            {/* Hero demo video: apps/web/public/demos/hero.webm */}
            <div className="mt-14 max-w-[960px]">
              <Demo src="/demos/hero.webm" priority />
            </div>
          </section>

          {/* OVERVIEW */}
          <Section id="problem">
            <Eyebrow>The problem</Eyebrow>
            <H2>Procurement teams spend more time chasing quotes than choosing between them.</H2>
            <Body>
              I&apos;ve worked on Oracle procurement and supply chain systems, and the real work
              still happens in email and spreadsheets.
            </Body>
          </Section>

          <Section id="approach">
            <Eyebrow>The approach</Eyebrow>
            <H2>Metis does the legwork and leaves the decision to you.</H2>
            <Body>
              You describe the part once. Metis finds suppliers, builds one comparison, checks the
              route, and stops for your approval before any RFQ is sent.
            </Body>
          </Section>

          {/* NUMBERED STORY: a real sequence, so the numbers stay */}
          {STEPS.map((step) => (
            <Section key={step.id} id={step.id}>
              <Eyebrow num={step.num}>{step.label}</Eyebrow>
              <H2>{step.title}</H2>
              <div className="mb-8">
                <Body>{step.body}</Body>
              </div>
              {step.mock}
            </Section>
          ))}

          {/* FOR SUPPLIERS */}
          <Section id="suppliers">
            <Eyebrow>For suppliers</Eyebrow>
            <H2>Showcase your products to buyers.</H2>
            <Body>
              Register your business and list your products with price, minimum order quantity and
              lead time. Buyers searching for your parts will find them. When a buyer sends an RFQ,
              you get an email and reply with your quote from your dashboard. Listing is free
              during the pilot.
            </Body>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Cta href={SUPPLIER_REGISTER_HREF}>Register as a supplier</Cta>
              <Cta href={SUPPLIER_LOGIN_HREF} variant="secondary">
                Supplier log in
              </Cta>
            </div>

            {/* Supplier dashboard screenshot: apps/web/public/demos/supplier-dashboard.png */}
            <div className="mt-12">
              <Shot
                src="/demos/supplier-dashboard.png"
                alt="Metis supplier dashboard showing open RFQs, quote activity and profile health"
                width={1898}
                height={660}
                label="Real screenshot · supplier dashboard"
              />
            </div>
          </Section>

          {/* PILOT */}
          <Section id="pilot">
            <Eyebrow>Free pilot</Eyebrow>
            <H2>Free for 4 to 6 weeks, for a small number of teams.</H2>
            <Body>
              I&apos;ll run your first 3 real sourcing requests with you. In return, I ask for a
              short weekly call about what worked and what didn&apos;t.
            </Body>
            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-4">
              <BookCallButton>Book a walkthrough</BookCallButton>
              <TextLink href={TRY_LIVE_HREF}>Or try it free, no login</TextLink>
            </div>
          </Section>

          {/* FOOTER */}
          <footer className="border-t border-white/10 py-12">
            <div className="grid grid-cols-2 gap-10 text-[14px] sm:grid-cols-4">
              <div>
                <div
                  className="mb-3 text-[11px] uppercase tracking-[0.14em] text-white/40"
                  style={mono}
                >
                  Product
                </div>
                <ul className="space-y-2 text-white/60">
                  <li>
                    <Link href={TRY_LIVE_HREF} className={`rounded hover:text-white ${focusRing}`}>
                      Try free
                    </Link>
                  </li>
                  <li>
                    <a href="#ask" className={`rounded hover:text-white ${focusRing}`}>
                      How it works
                    </a>
                  </li>
                </ul>
              </div>
              <div>
                <div
                  className="mb-3 text-[11px] uppercase tracking-[0.14em] text-white/40"
                  style={mono}
                >
                  Suppliers
                </div>
                <ul className="space-y-2 text-white/60">
                  <li>
                    <Link
                      href={SUPPLIER_REGISTER_HREF}
                      className={`rounded hover:text-white ${focusRing}`}
                    >
                      Register
                    </Link>
                  </li>
                  <li>
                    <Link
                      href={SUPPLIER_LOGIN_HREF}
                      className={`rounded hover:text-white ${focusRing}`}
                    >
                      Log in
                    </Link>
                  </li>
                </ul>
              </div>
              <div>
                <div
                  className="mb-3 text-[11px] uppercase tracking-[0.14em] text-white/40"
                  style={mono}
                >
                  Contact
                </div>
                <a
                  href={`mailto:${CONTACT_EMAIL}`}
                  className={`break-all rounded text-white/60 underline-offset-4 hover:text-white hover:underline ${focusRing}`}
                >
                  {CONTACT_EMAIL}
                </a>
              </div>
              <div>
                <div
                  className="mb-3 text-[11px] uppercase tracking-[0.14em] text-white/40"
                  style={mono}
                >
                  Social
                </div>
                <ul className="space-y-2 text-white/60">
                  <li>
                    <a
                      href={LINKEDIN_HREF}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`rounded hover:text-white ${focusRing}`}
                    >
                      LinkedIn
                    </a>
                  </li>
                  <li>
                    <a
                      href={X_HREF}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`rounded hover:text-white ${focusRing}`}
                    >
                      X
                    </a>
                  </li>
                </ul>
              </div>
            </div>
            <div className="mt-12 text-[13px] text-white/45">© 2026 Metis</div>
          </footer>
        </main>
      </div>
    </div>
  );
}