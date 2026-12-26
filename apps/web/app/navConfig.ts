// Shared by layout.tsx (the METIS bar) and Sidebar.tsx.
// Kept in its own file because a Next.js layout may only export the layout itself.

// Pages that get the METIS bar. To add a new page, add its path here.
export const SHOW_ON = ["/procurement", "/planning", "/catalog", "/supply-chain", "/suppliers"];

// Pages inside those sections that must NOT get the bar (they have their own header).
export const HIDE_ON = [
  "/procurement/login",
  "/procurement/register",
  "/procurement/forgot-password",
  "/planning/login",
  "/planning/register",
  "/planning/forgot-password",
  "/suppliers/login",
  "/suppliers/register",
  "/suppliers/forgot-password",
];

// Pages that must NOT get the sidebar. Sign-in pages are hidden by default.
// To hide it on the marketing homepage too, add "/" here and change the check
// in sidebarVisible() to compare "/" with === (startsWith("/") would match every page).
export const SIDEBAR_HIDE_ON = [...HIDE_ON];

export function headerVisible(pathname: string): boolean {
  return (
    SHOW_ON.some((p) => pathname === p || pathname.startsWith(p + "/")) &&
    !HIDE_ON.some((p) => pathname.startsWith(p))
  );
}

export function sidebarVisible(pathname: string): boolean {
  return !SIDEBAR_HIDE_ON.some((p) => pathname.startsWith(p));
}