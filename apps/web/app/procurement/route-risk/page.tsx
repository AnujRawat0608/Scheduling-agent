"use client";

import { GlobalRiskOverview } from "../../../components/GlobalRiskOverview";

// No sign-in redirect here: this is general route-risk information, and the detail page
// (procurement/[id]) is open the same way. A redirect would also bounce anyone whose
// sign-in doesn't carry over into a new tab.
export default function RouteRiskPage() {
  return (
    <div className="min-h-[calc(100vh-12rem)] w-full bg-slate-100 px-6 pb-16 pt-8">
      <div className="mx-auto w-full max-w-6xl">
        <GlobalRiskOverview />
      </div>
    </div>
  );
}