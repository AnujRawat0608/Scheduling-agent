"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { hasProcurerToken, startGuestSession } from "../../lib/procurerAuthApi";

export default function TryPage() {
  const router = useRouter();
  const started = useRef(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (hasProcurerToken()) {
      router.replace("/procurement/new");
      return;
    }
    startGuestSession()
      .then(() => router.replace("/procurement/new"))
      .catch((e) => setError((e as Error).message));
  }, [router]);

  return (
    <main className="grid min-h-screen place-items-center bg-black text-sm text-white/60">
      {error ? <p className="text-red-400">{error}</p> : <p>Setting up your trial…</p>}
    </main>
  );
}