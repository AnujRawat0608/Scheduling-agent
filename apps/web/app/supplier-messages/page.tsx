"use client";

import { Suspense } from "react";
import Chat from "../../components/Chat";
import * as api from "../../lib/supplierMessagesApi";

export default function SupplierChatPage() {
  return (
    <Suspense fallback={null}>
      <Chat side="supplier" api={api} />
    </Suspense>
  );
}