"use client";

import { Suspense } from "react";
import Chat from "../../components/Chat";
import * as api from "../../lib/messagesApi";

export default function BuyerChatPage() {
  return (
    <Suspense fallback={null}>
      <Chat side="buyer" api={api} />
    </Suspense>
  );
}