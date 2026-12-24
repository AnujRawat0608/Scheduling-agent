"use client";

import { useEffect, useState } from "react";
import * as buyerApi from "../lib/messagesApi";
import * as supplierApi from "../lib/supplierMessagesApi";

export function UnreadBadge({ href }: { href: string }) {
  const [count, setCount] = useState(0);

  // Browsers only allow the permission prompt after a click.
  useEffect(() => {
    if (!("Notification" in window) || Notification.permission !== "default") return;
    const ask = () => void Notification.requestPermission();
    window.addEventListener("click", ask, { once: true });
    return () => window.removeEventListener("click", ask);
  }, []);

  useEffect(() => {
    const api = href === "/supplier-messages" ? supplierApi : buyerApi;
    // Last message time already seen, per conversation. Null until the first check.
    let seen: Map<string, string> | null = null;
    let stopped = false;

    async function check() {
      try {
        const list = await api.listConversations();
        if (stopped) return;
        const unread = list.filter((c) => c.unread);
        setCount(unread.length);

        if (seen && "Notification" in window && Notification.permission === "granted") {
          for (const c of unread) {
            if (seen.get(c.id) === c.lastMessageAt) continue;
            const note = new Notification(`New message from ${c.with}`, {
              body: "Open the chat to read it.",
              tag: c.id, // one pop-up per chat, even with several tabs open
            });
            note.onclick = () => {
              window.focus();
              window.location.assign(href);
            };
          }
        }
        seen = new Map(list.map((c) => [c.id, c.lastMessageAt]));
      } catch {
        /* signed out or offline: try again on the next check */
      }
    }

    check();
    const timer = setInterval(check, 10000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [href]);

  if (count === 0) return null;

  return (
    <span
      aria-label={`${count} unread chats`}
      className="absolute left-6 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-semibold text-white"
    >
      {count > 9 ? "9+" : count}
    </span>
  );
}