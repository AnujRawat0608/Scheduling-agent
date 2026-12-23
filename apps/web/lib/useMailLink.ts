"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

export function useMailLink() {
  const pathname = usePathname();
  const [link, setLink] = useState<{ label: string; href: string } | null>(null);

  useEffect(() => {
    if (sessionStorage.getItem("supplier_token")) {
      setLink({ label: "SMail", href: "/supplier-messages" });
    } else if (sessionStorage.getItem("procurer_token")) {
      setLink({ label: "BMail", href: "/mail" });
    } else {
      setLink(null);
    }
  }, [pathname]);

  return link;
}