import Link from "next/link";
import { MessageCircle } from "lucide-react";

export function ChatWithSupplierButton({ supplierId, item }: { supplierId: string; item: string }) {
  const subject = encodeURIComponent(`Enquiry: ${item}`);

  return (
    <Link
      href={`/mail?compose=1&supplierId=${supplierId}&subject=${subject}`}
      target="_blank"
      // Keeps the login: the token is in sessionStorage, which the new tab copies only with "opener".
      rel="opener"
      className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-neutral-300 px-3 py-1.5 text-[11px] font-medium text-neutral-700 transition hover:bg-neutral-100"
    >
      <MessageCircle size={12} />
      Chat
    </Link>
  );
}