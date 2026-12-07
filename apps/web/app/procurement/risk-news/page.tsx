"use client";

import { RiskNewsFeed } from "../../../components/RiskNews";

// No sign-in redirect here, for the same reason as the route-risk page.
export default function RiskNewsPage() {
  return (
    <div className="min-h-[calc(100vh-12rem)] w-full bg-slate-100 px-6 pb-16 pt-8">
      <div className="mx-auto w-full max-w-6xl">
        {/* No `collapsible` here: on its own page the list should just be open. */}
        <RiskNewsFeed title="Latest supply chain risk news" limit={20} />
      </div>
    </div>
  );
}