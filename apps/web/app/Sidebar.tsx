"use client";

import { createContext, useContext, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Calendar,
  Truck,
  ShoppingBag,
  Mail,
  Route,
  Boxes,
  Send,
  Receipt,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  type LucideIcon,
  ClipboardList,
} from "lucide-react";
import { headerVisible, sidebarVisible } from "./navConfig";
import { useMailLink } from "../lib/useMailLink";
import { UnreadBadge } from "../components/UnreadBadge";

type NavItem = {
  id: string;
  label: string;
  Icon: LucideIcon;
  href: string;
  isActive: (pathname: string) => boolean;
};

// Same destinations and order as the old dock.
const ITEMS: NavItem[] = [
  { id: "about", label: "About", Icon: Calendar, href: "/", isActive: (p) => p === "/" },
  {
    id: "procurement",
    label: "Procurement",
    Icon: Truck,
    href: "/procurement/new",
    isActive: (p) => p.startsWith("/procurement"),
  },

  {
  id: "planning",
  label: "Plan",
  Icon: ClipboardList,
  href: "/planning",
  isActive: (p) => p.startsWith("/planning"),
},
  {
    id: "catalog",
    label: "Catalog",
    Icon: ShoppingBag,
    href: "/catalog",
    isActive: (p) => p.startsWith("/catalog"),
  },
  {
    id: "supply-chain",
    label: "Supply Chain",
    Icon: Boxes,
    href: "/supply-chain",
    isActive: (p) => p.startsWith("/supply-chain"),
  },
  { id: "mail", label: "Mail", Icon: Mail, href: "/mail", isActive: (p) => p.startsWith("/mail") },
  {
    id: "sendQuote",
    label: "Send RFQ",
    Icon: Send,
    href: "/sendquote",
    isActive: (p) => p.startsWith("/sendquote"),
  },
  {
    id: "routing",
    label: "Risk Analysis",
    Icon: Route,
    href: "/routing",
    isActive: (p) => p.startsWith("/routing"),
  },
  {
    id: "billing",
    label: "Billing",
    Icon: Receipt,
    href: "/billing",
    isActive: (p) => p.startsWith("/billing"),
  },
];

const STORAGE_KEY = "sidebar-collapsed";

type SidebarState = {
  /** Desktop only: icon-only rail. */
  collapsed: boolean;
  toggleCollapsed: () => void;
  /** Mobile only: drawer open. */
  mobileOpen: boolean;
  setMobileOpen: (open: boolean) => void;
};

const SidebarContext = createContext<SidebarState | null>(null);

function useSidebar(): SidebarState {
  const ctx = useContext(SidebarContext);
  if (!ctx) throw new Error("Sidebar components must be used inside <SidebarProvider>");
  return ctx;
}

export function SidebarProvider({ children }: { children: React.ReactNode }) {
  // Start expanded so the server and first client render match, then apply the saved choice.
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      // First visit: start collapsed on small laptops so the wide table keeps its room.
      setCollapsed(saved !== null ? saved === "1" : window.innerWidth < 1280);
    } catch {
      setCollapsed(window.innerWidth < 1280);
    }
  }, []);

  function toggleCollapsed() {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
    } catch {
      /* storage unavailable: the choice just won't be remembered */
    }
  }

  return (
    <SidebarContext.Provider value={{ collapsed, toggleCollapsed, mobileOpen, setMobileOpen }}>
      {children}
    </SidebarContext.Provider>
  );
}

/** Hamburger shown in the header on small screens. Renders nothing where there is no sidebar. */
export function SidebarMenuButton() {
  const pathname = usePathname() ?? "";
  const { mobileOpen, setMobileOpen } = useSidebar();
  if (!sidebarVisible(pathname)) return null;

  return (
    <button
      onClick={() => setMobileOpen(!mobileOpen)}
      aria-label={mobileOpen ? "Close menu" : "Open menu"}
      aria-expanded={mobileOpen}
      className="flex h-9 w-9 items-center justify-center rounded-lg border border-neutral-200 text-neutral-700 transition hover:border-neutral-300 md:hidden"
    >
      <Menu size={18} />
    </button>
  );
}

/** The sidebar plus the page content next to it. Replaces the old <main> and <Dock />. */
export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? "";
  const { collapsed, toggleCollapsed, mobileOpen, setMobileOpen } = useSidebar();
  const mail = useMailLink();

  // Swap the fixed Mail item for BMail or SMail, or remove it when logged out.
  const items = ITEMS.flatMap((item) => {
    if (item.id !== "mail") return [item];
    if (!mail) return [];
    return [
      {
        ...item,
        label: mail.label,
        href: mail.href,
        isActive: (p: string) => p.startsWith(mail.href),
      },
    ];
  });

  // Close the drawer after navigating.
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname, setMobileOpen]);

  if (!sidebarVisible(pathname)) return <main>{children}</main>;

  // The METIS bar is 3.5rem tall (h-14 in layout.tsx). Pages without it use the full height.
  const hasHeader = headerVisible(pathname);
  const top = hasHeader ? "top-14" : "top-0";

  return (
    <>
      {/* Pages without the METIS bar have no hamburger, so give small screens their own. */}
      {!hasHeader && (
        <button
          onClick={() => setMobileOpen(!mobileOpen)}
          aria-label={mobileOpen ? "Close menu" : "Open menu"}
          className="fixed left-3 top-3 z-30 flex h-9 w-9 items-center justify-center rounded-lg border border-neutral-200 bg-white/90 text-neutral-700 backdrop-blur md:hidden"
        >
          <Menu size={18} />
        </button>
      )}

      {/* Dim the page behind the drawer on small screens */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-20 bg-black/40 md:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden
        />
      )}

      <aside
        aria-label="Main navigation"
        className={`fixed bottom-0 left-0 ${top} z-30 flex w-56 flex-col border-r border-neutral-200 bg-white/95 backdrop-blur transition-all duration-200 ${
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        } md:translate-x-0 ${collapsed ? "md:w-16" : "md:w-56"}`}
      >
        <nav className="flex-1 space-y-1 overflow-y-auto p-2">
          {items.map(({ id, label, Icon, href, isActive }) => {
            const active = isActive(pathname);
            return (
              <Link
                key={id}
                href={href}
                title={collapsed ? label : undefined}
                aria-current={active ? "page" : undefined}
                className={`relative flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors ${
                  active
                    ? "bg-[#3d6bff]/10 text-[#3d6bff]"
                    : "text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900"
                } ${collapsed ? "md:justify-center md:px-0" : ""}`}
              >
                <Icon size={18} strokeWidth={2} className="shrink-0" />
                <span className={collapsed ? "md:hidden" : ""}>{label}</span>
                {id === "mail" && <UnreadBadge href={href} />}
              </Link>
            );
          })}
        </nav>

        {/* Collapse control: desktop only (the drawer on mobile is closed from the backdrop) */}
        <div className="hidden border-t border-neutral-200 p-2 md:block">
          <button
            onClick={toggleCollapsed}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : undefined}
            className={`flex h-10 w-full items-center gap-3 rounded-lg px-3 text-sm font-medium text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900 ${
              collapsed ? "justify-center px-0" : ""
            }`}
          >
            {collapsed ? (
              <PanelLeftOpen size={18} className="shrink-0" />
            ) : (
              <>
                <PanelLeftClose size={18} className="shrink-0" />
                <span>Collapse</span>
              </>
            )}
          </button>
        </div>
      </aside>

      {/* --sw is the sidebar's width. Pages use it to size full-width elements (like the wide table). */}
      <main
        className={`transition-[padding] duration-200 [--sw:0px] ${
          collapsed ? "md:pl-16 md:[--sw:4rem]" : "md:pl-56 md:[--sw:14rem]"
        }`}
      >
        {children}
      </main>
    </>
  );
}