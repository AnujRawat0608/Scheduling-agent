"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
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
const FORM_URL =
  "https://docs.google.com/forms/d/e/1FAIpQLSc5UMY-st6XSTdxu31UR7opwgOsyNTLii7h2q0B_aPzZ29bXA/viewform";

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
      { id: "features", label: "What Mettis tracks" },
      { id: "planning", label: "Planning ahead" },
    ],
  },
  {
    group: "You define",
    items: [{ id: "ask", num: "01", label: "The request" }],
  },
  {
    group: "Mettis does",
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
      { id: "interest", label: "Tell us your needs" },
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
      ? "mettis-primary bg-white text-black hover:opacity-85"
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
      className={`mettis-primary inline-block rounded-sm bg-white ${pad} text-[13px] font-medium uppercase tracking-[0.08em] text-black transition-opacity hover:opacity-85 ${focusRing}`}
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
    body: "Mettis searches registered suppliers and the public web, then builds one comparison across price, lead time, minimum order quantity and your deadline. Offers found on the web are marked unverified and link to the supplier's own site.",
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
    body: "Mettis ranks plans on total cost, with price, tax and shipping converted to your currency, and on lead time against your date. It explains its pick and shows alternatives, including a split across suppliers when no single one covers everything.",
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
    body: "Pick the supplier's region and your destination. Mettis shows disruption on the lane from public news, so a blocked strait doesn't surprise you after you've ordered. Coverage is growing and currently focuses on key sea chokepoints.",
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
    body: "Review the plan and approve it. Mettis then sends RFQs to the chosen suppliers, who reply from their own portal. You can also order straight from catalog suppliers.",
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

/* ---------- what Mettis tracks ----------
   Keep each status honest: change "In development" to "Live" only when it works for real users. */

type FeatureStatus = "Live" | "In development" | "Planned";

const FEATURES: { title: string; body: string; status: FeatureStatus }[] = [
  {
    title: "Total landed cost",
    body: "See the unit price plus shipping, tax and duty, with quantity price breaks, so you compare what you will actually pay.",
    status: "In development",
  },
  {
    title: "Realistic delivery windows",
    body: "A delivery range covering production, dispatch, transit and customs, instead of one optimistic date.",
    status: "In development",
  },
  {
    title: "Supplier verification",
    body: "Each supplier shows what has been checked, such as registration, certificates of conformance and traceability documents. Unverified web offers are marked.",
    status: "In development",
  },
  {
    title: "RFQ responsiveness",
    body: "See how quickly each supplier replies to quotes, so slow responders are visible before you depend on them.",
    status: "In development",
  },
  {
    title: "Shortage and delay alerts",
    body: "Early warning on part shortages and supplier delays, so they are flagged before they become emergencies.",
    status: "Planned",
  },
  {
    title: "Nearby suppliers",
    body: "Best-fit suppliers close to you, ranked by capability first and distance second, to cut shipping time, cost and customs friction.",
    status: "Planned",
  },
  {
    title: "Demand forecasting",
    body: "Use your sales history to see when products sell, and which components you will need to build them.",
    status: "Planned",
  },
];

const STATUS_TONE: Record<FeatureStatus, Tone> = {
  Live: "good",
  "In development": "warn",
  Planned: "muted",
};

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
        html, html.dark, body, html.dark body { background: #0e0e0f !important; } html body aside.mettis-outline.mettis-outline { background: #0e0e0f !important; }
        @media (prefers-reduced-motion: no-preference) { html { scroll-behavior: smooth; } } html body .mettis-primary.mettis-primary { background-color: #ffffff !important; color: #000000 !important; }
      `}</style>

      {/* TOP BAR: logo left, one primary action right */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#0e0e0f]/90 backdrop-blur">
        <div className="flex h-16 items-center justify-between px-6 lg:px-6">
          <div className="flex items-center gap-8">
            <Link
              href="/"
              aria-label="Mettis home"
              className={`flex items-center gap-3 rounded ${focusRing}`}
            >
              <Image src="/metis-icon.png" alt="" width={32} height={32} priority />
              <span className="text-[14px] font-semibold tracking-[0.3em]" style={mono}>
                METTIS
              </span>
            </Link>
            <nav aria-label="Main" className="hidden items-center gap-6 text-[14px] text-white/60 md:flex">
              <a href="#ask" className={`rounded transition-colors hover:text-white ${focusRing}`}>
                How it works
              </a>
              <a
                href="#features"
                className={`rounded transition-colors hover:text-white ${focusRing}`}
              >
                What Mettis tracks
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
        <aside className="mettis-outline lg:pl-6 sticky top-16 hidden h-[calc(100vh-4rem)] w-[260px] shrink-0 self-start overflow-y-auto py-10 pr-6 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:block !bg-transparent">
          <Sidebar active={active} />
        </aside>

        <main className="min-w-0 max-w-[1100px] flex-1 lg:pl-10">
          {/* HERO */}
          <section className="pb-20 pt-14 md:pt-24">
            <Eyebrow>For teams that source physical parts</Eyebrow>
            <h1 className="mb-8 max-w-[900px] text-[40px] font-light leading-[1.1] tracking-[-0.02em] md:text-[64px]">
              Sourcing for physical parts, ready for your approval.
            </h1>
            <p className="mb-6 max-w-[900px] text-[20px] font-light leading-[1.6] text-white/60 md:text-[24px]">
              Describe the part, the quantity and the date. Mettis searches registered suppliers and the
              public web, compares them on price, lead time and your deadline, and checks the
              shipping route for disruption. Nothing goes out until you approve.
            </p>
            <p
              className="mb-10 max-w-[900px] text-[13px] leading-[1.8] text-white/50"
              style={mono}
            >
              Landed cost · Delivery windows · Supplier verification · RFQ speed · Shortage alerts ·
              Nearby suppliers
            </p>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
              <BookCallButton>Book a walkthrough</BookCallButton>
              <TextLink href={TRY_LIVE_HREF}>Or try it free, no login</TextLink>
              <TextLink href="#interest">Or tell us what you source</TextLink>
            </div>
            <p className="mt-4 text-[13px] text-white/45">
              20 minutes with the founder. A few free pilot spots are open.
            </p>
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
            <H2>Mettis does the legwork and leaves the decision to you.</H2>
            <Body>
              You describe the part once. Mettis finds suppliers, builds one comparison, checks the
              route, and stops for your approval before any RFQ is sent.
            </Body>
          </Section>

          {/* WHAT METTIS TRACKS */}
          <Section id="features">
            <Eyebrow>What Mettis tracks</Eyebrow>
            <H2>Not just the unit price. The full picture of what you will pay and when it arrives.</H2>
            <div className="mb-10">
              <Body>
                Mettis is being built around the questions procurement teams actually ask. Each
                capability is labelled with where it stands today.
              </Body>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {FEATURES.map((f) => (
                <div
                  key={f.title}
                  className="rounded-md border border-white/10 bg-white/[0.03] p-5"
                >
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <h3 className="text-[16px] font-medium text-white">{f.title}</h3>
                    <Pill tone={STATUS_TONE[f.status]}>{f.status}</Pill>
                  </div>
                  <p className="text-[14px] leading-[1.6] text-white/60">{f.body}</p>
                </div>
              ))}
            </div>
          </Section>

          {/* PLANNING AHEAD */}
          <Section id="planning">
            <Eyebrow>Planning ahead</Eyebrow>
            <H2>Know when to order, not just where.</H2>
            <div className="mb-4">
              <Body>
                Tell Mettis what you are planning to build and when you need each part. It lays out a
                schedule with an order-by date for every item, based on supplier lead time, or a
                clearly marked estimate when there is no supplier match. Adjust it, then approve the
                plan.
              </Body>
            </div>
            <div className="mb-8">
              <Pill tone="warn">In development</Pill>
            </div>
            <Card label="Example · order schedule">
              <div className="space-y-2 text-sm text-white/70">
                {[
                  { by: "Order by 20 Feb", item: "200 ESP32 boards", need: "needed 15 Mar" },
                  { by: "Order by 8 Mar", item: "200 enclosures", need: "needed 1 Apr" },
                  { by: "Order by 2 Apr", item: "500 LiPo batteries", need: "needed 1 May" },
                ].map((r) => (
                  <div
                    key={r.item}
                    className="flex flex-wrap items-center justify-between gap-2 border-b border-white/5 pb-2 last:border-0 last:pb-0"
                  >
                    <span className="text-[#7aa4ff]">{r.by}</span>
                    <span>{r.item}</span>
                    <span className="text-[11px] text-white/50">{r.need}</span>
                  </div>
                ))}
              </div>
            </Card>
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
          </Section>

          {/* INTEREST FORM */}
          <Section id="interest">
            <Eyebrow>Know more</Eyebrow>
            <H2>Tell us what you source. We will build around it.</H2>
            <div className="mb-8">
              <Body>
                Share the parts you struggle to source and the features you wish you had. It takes
                about two minutes, and I will get in touch to schedule a call.
              </Body>
            </div>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
              <a
                href={FORM_URL}
                target="_blank"
                rel="noopener noreferrer"
                className={`mettis-primary inline-block rounded-sm px-5 py-3 text-[13px] font-medium uppercase tracking-[0.08em] ${focusRing}`}
                style={{ ...mono, backgroundColor: "#ffffff", color: "#000000" }}
              >
                Fill the form (2 minutes)
              </a>
            </div>
            <p className="mt-4 text-[13px] text-white/45">Opens in a new tab.</p>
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
                  <li>
                    <a href="#features" className={`rounded hover:text-white ${focusRing}`}>
                      What Mettis tracks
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
            <div className="mt-12 text-[13px] text-white/45">© 2026 Mettis</div>
          </footer>
        </main>
      </div>
    </div>
  );
}