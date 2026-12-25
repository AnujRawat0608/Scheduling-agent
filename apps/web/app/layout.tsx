"use client";

import "./globals.css";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Providers } from "./providers";
import { SidebarProvider, SidebarMenuButton, AppShell } from "./Sidebar";
import { headerVisible } from "./navConfig";
import { ProcurerUserMenu } from "../components/ProcurerUserMenu";
import { ThemeToggle } from "../components/ThemeToggle";
import { Analytics } from "@vercel/analytics/next";

// Sections that belong to buyers. Only these get the buyer's profile menu.
const BUYER_SECTIONS = ["/procurement", "/catalog"];

// Runs before the page paints, so there is no white flash when dark mode is on.
// Dark is the default. It only stays light if the user picked light with the toggle.
const THEME_SCRIPT = `try{if(localStorage.getItem("theme")!=="light")document.documentElement.classList.add("dark")}catch(e){document.documentElement.classList.add("dark")}`;

// Dark-mode styles for the supplier dashboard (app/suppliers/dashboard/page.tsx).
// Neutral greys instead of Tailwind's blue-tinted slate, and readable text.
// Scoped to .supplier-dash so nothing else in the app changes.
// String.raw keeps the backslashes in selectors like .hover\:bg-slate-50:hover intact.
const SUPPLIER_DASH_DARK_CSS = String.raw`
.dark .supplier-dash { color-scheme: dark; }

/* page + surfaces */
.dark .supplier-dash.bg-slate-50,
.dark .supplier-dash .bg-slate-50,
.dark .supplier-dash .bg-slate-50\/70,
.dark .supplier-dash .bg-slate-50\/60 { background-color: #0a0a0a; }
.dark .supplier-dash .focus\:bg-white:focus { background-color: #171717; }
.dark .supplier-dash .bg-white { background-color: #141414; }
.dark .supplier-dash .bg-white\/95 { background-color: rgb(20 20 20 / 0.95); }
.dark .supplier-dash .bg-slate-100 { background-color: #262626; }
.dark .supplier-dash .bg-slate-200,
.dark .supplier-dash .bg-slate-200\/70 { background-color: #303030; }
.dark .supplier-dash .bg-slate-900 { background-color: #262626; }
.dark .supplier-dash .bg-slate-950 { background-color: #1f1f1f; border-color: #333; }
.dark .supplier-dash .hover\:bg-slate-800:hover { background-color: #2a2a2a; }

/* hover states */
.dark .supplier-dash .hover\:bg-slate-50:hover,
.dark .supplier-dash .hover\:bg-slate-50\/70:hover,
.dark .supplier-dash .hover\:bg-slate-100:hover { background-color: #232323; }
.dark .supplier-dash .hover\:border-slate-300:hover { border-color: #525252; }
.dark .supplier-dash .hover\:text-slate-900:hover { color: #fafafa; }

/* text */
.dark .supplier-dash,
.dark .supplier-dash .text-slate-950,
.dark .supplier-dash .text-slate-900,
.dark .supplier-dash .text-slate-800 { color: #fafafa; }
.dark .supplier-dash .text-slate-700 { color: #e5e5e5; }
.dark .supplier-dash .text-slate-600 { color: #d4d4d4; }
.dark .supplier-dash .text-slate-500 { color: #a3a3a3; }
.dark .supplier-dash .text-slate-400 { color: #8a8a8a; }
.dark .supplier-dash .text-slate-300 { color: #5c5c5c; }
.dark .supplier-dash .placeholder\:text-slate-400::placeholder { color: #737373; }
.dark .supplier-dash .text-white { color: #fff; }

/* borders / dividers */
.dark .supplier-dash .border-slate-100,
.dark .supplier-dash .border-slate-200,
.dark .supplier-dash .border-slate-200\/80,
.dark .supplier-dash .divide-slate-100 > * + * { border-color: #262626; }
.dark .supplier-dash .border-slate-300 { border-color: #404040; }
.dark .supplier-dash .w-px.bg-slate-200 { background-color: #333; }

/* tinted chips / icon tiles */
.dark .supplier-dash .bg-emerald-50 { background-color: rgb(16 185 129 / 0.12); }
.dark .supplier-dash .text-emerald-700,
.dark .supplier-dash .text-emerald-600 { color: #34d399; }
.dark .supplier-dash .border-emerald-200 { border-color: rgb(16 185 129 / 0.3); }
.dark .supplier-dash .bg-rose-50 { background-color: rgb(244 63 94 / 0.12); }
.dark .supplier-dash .text-rose-600 { color: #fb7185; }
.dark .supplier-dash .bg-blue-50,
.dark .supplier-dash .bg-blue-50\/50,
.dark .supplier-dash .bg-blue-50\/70,
.dark .supplier-dash .hover\:bg-blue-50\/50:hover { background-color: rgb(59 130 246 / 0.12); }
.dark .supplier-dash .bg-blue-100 { background-color: rgb(59 130 246 / 0.2); }
.dark .supplier-dash .border-blue-100 { border-color: rgb(59 130 246 / 0.25); }
.dark .supplier-dash .text-blue-600,
.dark .supplier-dash .text-blue-700 { color: #93c5fd; }
.dark .supplier-dash .bg-amber-50,
.dark .supplier-dash .bg-amber-50\/40 { background-color: rgb(245 158 11 / 0.12); }
.dark .supplier-dash .text-amber-600 { color: #fbbf24; }
.dark .supplier-dash .border-amber-300 { border-color: rgb(245 158 11 / 0.4); }
.dark .supplier-dash .bg-emerald-50\/40 { background-color: rgb(16 185 129 / 0.1); }
.dark .supplier-dash .border-emerald-300 { border-color: rgb(16 185 129 / 0.4); }
.dark .supplier-dash .bg-red-50,
.dark .supplier-dash .bg-red-50\/50 { background-color: rgb(239 68 68 / 0.12); }
.dark .supplier-dash .text-red-700,
.dark .supplier-dash .text-red-600 { color: #f87171; }
.dark .supplier-dash .border-red-200,
.dark .supplier-dash .border-red-300 { border-color: rgb(239 68 68 / 0.35); }

/* status pills in the open orders table */
.dark .supplier-dash .text-rose-700 { color: #fb7185; }
.dark .supplier-dash .text-amber-700 { color: #fbbf24; }
.dark .supplier-dash .border-rose-200 { border-color: rgb(244 63 94 / 0.35); }
.dark .supplier-dash .border-blue-200 { border-color: rgb(59 130 246 / 0.35); }
.dark .supplier-dash .border-amber-200 { border-color: rgb(245 158 11 / 0.35); }

/* timeline dot ring should match the card */
.dark .supplier-dash .border-white { border-color: #141414; }

/* shadows */
.dark .supplier-dash .shadow-lg,
.dark .supplier-dash .shadow-md { box-shadow: 0 8px 24px rgb(0 0 0 / 0.5); }
`;

function AppHeader() {
  const pathname = usePathname();

  // Which pages get the bar is set in navConfig.ts
  if (!headerVisible(pathname)) return null;

  const isBuyerPage = BUYER_SECTIONS.some((p) => pathname === p || pathname.startsWith(p + "/"));

  return (
    <header className="sticky top-0 z-40 border-b border-neutral-200 bg-white/90 backdrop-blur">
      {/* h-14 is fixed on purpose: the sidebar starts right below it (top-14 in Sidebar.tsx). */}
      <div className="flex h-14 items-center justify-between px-6">
        <div className="flex items-center gap-3">
          {/* Small screens only: opens the sidebar drawer */}
          <SidebarMenuButton />
         <Link
            href={isBuyerPage ? "/procurement/new" : "/supply-chain"}
            className="flex items-center gap-2 text-lg font-bold tracking-[0.25em] text-neutral-900"
          >
            <span className="h-2.5 w-2.5 rounded-[3px] bg-[#F54900]" aria-hidden="true" />
            METTIS
          </Link>
        </div>

        <div className="flex items-center gap-4">
          {/* The supplier dashboard draws its own account controls (including a theme toggle)
              in its own header, so skip it here to avoid two stacked on top of each other. */}
          {!pathname.startsWith("/suppliers/dashboard") && <ThemeToggle />}
          {/* Supplier pages get their own menu later; no buyer profile on them. */}
          {isBuyerPage && (
            <>
              {/* These open in a new tab so the buyer's current request stays where it is.
                  Hidden on very small screens to keep the bar from overflowing. */}
              <Link
                href="/procurement/route-risk"
                target="_blank"
                className="hidden rounded-lg border border-neutral-200 bg-white px-3 py-1.5 text-xs font-medium text-neutral-700 transition hover:border-neutral-300 sm:inline-block"
              >
                Route risk
              </Link>
              <Link
                href="/procurement/risk-news"
                target="_blank"
                className="hidden rounded-lg border border-neutral-200 bg-white px-3 py-1.5 text-xs font-medium text-neutral-700 transition hover:border-neutral-300 sm:inline-block"
              >
                Risk news
              </Link>
              <Link
                href="/procurement"
                className="rounded-lg border border-neutral-200 bg-white px-3 py-1.5 text-xs font-medium text-neutral-700 transition hover:border-neutral-300"
              >
                My orders &amp; quotes
              </Link>
              <ProcurerUserMenu />
            </>
          )}
        </div>
      </div>
    </header>
  );
}

// On the home page ("/") skip the app sidebar and render the page directly.
// Every other route still gets the normal AppShell (sidebar + <main>).
function ShellSwitch({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  if (pathname === "/") return <>{children}</>;

  return <AppShell>{children}</AppShell>;
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
  <html lang="en" suppressHydrationWarning>
  <head>
    <meta
      name="google-site-verification"
      content="55EGkkT8lg8lZE_lq_PrqoeUw03p1h0PUj8JWFtjM58"
    />

    <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
    <style dangerouslySetInnerHTML={{ __html: SUPPLIER_DASH_DARK_CSS }} />
  </head>
      <body>
        <Providers>
          <SidebarProvider>
            <AppHeader />
            <ShellSwitch>{children}</ShellSwitch>
          </SidebarProvider>
        </Providers>
        <Analytics />
      </body>
    </html>
  );
}