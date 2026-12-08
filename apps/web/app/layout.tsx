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
            className="text-lg font-bold tracking-[0.2em] text-neutral-900"
          >
            METIS
          </Link>
        </div>

        <div className="flex items-center gap-4">
          {/* The supplier dashboard draws its own account controls (including a theme toggle)
              over the right end of this bar, so skip it here to avoid two stacked on top of each other. */}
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

// NEW: on the home page ("/") skip the app sidebar and render the page directly.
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
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <Providers>
          <SidebarProvider>
            <AppHeader />
            {/* CHANGED: was <AppShell>{children}</AppShell> */}
            <ShellSwitch>{children}</ShellSwitch>
          </SidebarProvider>
        </Providers>
        <Analytics />
      </body>
    </html>
  );
}