// Put this file at apps/web/components/ProximityBadge.tsx
//
// Shows how close a supplier is to the buyer's delivery location.
// Renders nothing when the backend sent no proximity (for example, a supplier with no location).

import type { Proximity } from "../lib/procurementApi";

const STYLES: Record<Proximity, { text: string; cls: string }> = {
  same_city: { text: "Same city", cls: "bg-green-100 text-green-700" },
  same_state: { text: "Same state", cls: "bg-green-100 text-green-700" },
  same_country: { text: "Same country", cls: "bg-neutral-100 text-neutral-600" },
  international: { text: "International", cls: "bg-neutral-100 text-neutral-600" },
};

export function ProximityBadge({ proximity }: { proximity?: Proximity | null }) {
  if (!proximity) return null;
  const s = STYLES[proximity];
  return (
    <span className={`inline-flex rounded-full px-1.5 py-0.5 text-[10px] font-medium ${s.cls}`}>
      {s.text}
    </span>
  );
}