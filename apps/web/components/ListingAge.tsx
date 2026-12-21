import Link from "next/link";
import { RefreshCw } from "lucide-react";
import { getFreshness } from "./PriceFreshness";

export function ListingAge({
  updatedAt,
  priceValidUntil,
  editHref,
}: {
  updatedAt?: string;
  priceValidUntil?: string | null;
  /** Where "Review price" goes: the product's edit page. Saving there refreshes the date. */
  editHref: string;
}) {
  const f = getFreshness({ respondedAt: updatedAt, productSpecs: { priceValidUntil } });
  if (!f) return null;

  if (f.tone === "ok") {
    return <div className="mt-0.5 text-[11px] text-neutral-400">{f.text}</div>;
  }

  const bad = f.tone === "bad";
  return (
    <Link
      href={editHref}
      title={`${f.title}. Open the product and click Save to confirm the price is still right.`}
      className={`mt-1 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition ${
        bad
          ? "border-red-200 bg-red-50 text-red-700 hover:bg-red-100"
          : "border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100"
      }`}
    >
      <RefreshCw size={10} aria-hidden />
      {f.text} · Review price
    </Link>
  );
}