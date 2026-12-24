"use client";

/**
 * METIS — supplier messaging, redesigned.
 *
 * Drop-in replacement for `components/Chat.tsx`. Same public contract as before:
 *
 *   <Chat side="buyer" api={messagesApi} />   // or side="supplier"
 *
 * - Types come from ../lib/messagesApi (Conversation / Message) — your existing
 *   file works unchanged. Three OPTIONAL list fields unlock richer UI when your
 *   API provides them (all degrade gracefully when absent):
 *       preview?: string            — body of the newest message (list preview line)
 *       lastFrom?: "buyer" | "supplier" — who sent it (renders "You:" prefix)
 *       theirReadAt?: string        — other side's read timestamp (drives Seen receipts)
 * - Zero new dependencies: React, lucide-react, Tailwind utilities only.
 * - Micro-animations are scoped in the <style> block below (React 19 hoists it).
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  Check,
  CheckCheck,
  Copy,
  Loader2,
  MessageSquare,
  Package,
  Plus,
  Search,
  Send,
  Smile,
  StickyNote,
  X,
} from "lucide-react";
import type { Conversation, Message } from "../lib/messagesApi";

export type ChatApi = {
  listConversations: () => Promise<Conversation[]>;
  listMessages: (id: string) => Promise<Message[]>;
  reply: (id: string, message: string, internal: boolean) => Promise<unknown>;
  markRead: (id: string) => Promise<void>;
  // Buyer only
  listSuppliers?: () => Promise<{ id: string; name: string }[]>;
  startConversation?: (input: {
    supplierId: string;
    subject: string;
    message: string;
    orderId?: string;
  }) => Promise<{ id: string }>;
};

type Side = "buyer" | "supplier";

/** Optional Conversation fields — used when present, ignored when absent. */
type ConversationExtras = {
  preview?: string;
  lastFrom?: Side;
  theirReadAt?: string;
};

const EMOJIS = [
  "👍", "🙏", "❤️", "😀", "😅", "🎉", "✅", "❌",
  "📦", "🚚", "💰", "🧾", "⏰", "📅", "🔍", "📞",
  "✉️", "🤝", "⚡", "🔥", "⭐", "🎯", "💡", "🛠️",
];

const QUICK_REPLIES: Record<Side, string[]> = {
  buyer: [
    "What's the lead time on this?",
    "Can you share your best price for 50 units?",
    "Sending the PO today",
    "Thanks, confirmed 👍",
  ],
  supplier: [
    "Order received — preparing dispatch",
    "Sharing the proforma invoice",
    "Updated ETA is inside",
    "Payment received, thank you",
  ],
};

const TINTS = [
  { g: "from-indigo-100 to-indigo-200/80", t: "text-indigo-700" },
  { g: "from-emerald-100 to-emerald-200/80", t: "text-emerald-700" },
  { g: "from-violet-100 to-violet-200/80", t: "text-violet-700" },
  { g: "from-rose-100 to-rose-200/80", t: "text-rose-700" },
  { g: "from-sky-100 to-sky-200/80", t: "text-sky-700" },
  { g: "from-amber-100 to-amber-200/80", t: "text-amber-700" },
];

function tintFor(name: string) {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return TINTS[h % TINTS.length];
}

function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0])
      .join("")
      .toUpperCase() || "?"
  );
}

const time = (d: string) =>
  new Date(d).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

function startOfLocal(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

function dayLabel(d: string) {
  const dt = new Date(d);
  const now = new Date();
  const diffDays = Math.round((startOfLocal(now) - startOfLocal(dt)) / 86400000);
  if (diffDays <= 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  return dt.toLocaleDateString([], {
    day: "numeric",
    month: "short",
    ...(dt.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
  });
}

function relTime(d: string) {
  const mins = Math.round((Date.now() - new Date(d).getTime()) / 60000);
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days}d`;
  return new Date(d).toLocaleDateString([], { day: "numeric", month: "short" });
}

/** Same sender, same kind, within 3 minutes, same day → group together. */
function sameGroup(prev: Message | undefined, m: Message) {
  return (
    !!prev &&
    prev.senderType === m.senderType &&
    (prev.internal ?? false) === (m.internal ?? false) &&
    dayLabel(prev.createdAt) === dayLabel(m.createdAt) &&
    new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime() <
      3 * 60 * 1000
  );
}

function Avatar({
  name,
  size = "md",
  className = "",
}: {
  name: string;
  size?: "xs" | "sm" | "md" | "lg";
  className?: string;
}) {
  const t = tintFor(name);
  const box =
    size === "xs"
      ? "h-7 w-7 text-[10px]"
      : size === "sm"
        ? "h-9 w-9 text-xs"
        : size === "lg"
          ? "h-16 w-16 text-lg"
          : "h-10 w-10 text-sm";
  return (
    <span
      className={`flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br shadow-sm ring-2 ring-white ${t.g} ${t.t} ${box} ${className}`}
    >
      {initials(name)}
    </span>
  );
}

function DayDivider({ label }: { label: string }) {
  return (
    <div className="my-4 flex items-center gap-3">
      <span className="h-px flex-1 bg-slate-200/80" />
      <span className="rounded-full border border-slate-200/70 bg-white px-3 py-1 text-[11px] font-medium text-slate-500 shadow-sm">
        {label}
      </span>
      <span className="h-px flex-1 bg-slate-200/80" />
    </div>
  );
}

export default function Chat({
  side,
  api,
  className = "",
}: {
  side: Side;
  api: ChatApi;
  className?: string;
}) {
  const params = useSearchParams();
  const canStart = side === "buyer";

  const [draft, setDraft] = useState<{ id: string; name: string } | null>(null);
  const [picking, setPicking] = useState(false);
  const [pickerQuery, setPickerQuery] = useState("");
  const [loaded, setLoaded] = useState(false);
  const picked = useRef(false);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [suppliers, setSuppliers] = useState<{ id: string; name: string }[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [thread, setThread] = useState<Message[]>([]);
  const [search, setSearch] = useState("");
  const [text, setText] = useState("");
  const [internal, setInternal] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const current = useRef<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const composerRef = useRef<HTMLDivElement>(null);
  const pickerRef = useRef<HTMLDivElement>(null);
  const prevSelected = useRef<string | null>(null);

  const refresh = useCallback(async () => {
    setConversations(await api.listConversations());
    setLoaded(true);
    const id = current.current;
    if (!id) return;
    const rows = await api.listMessages(id);
    if (current.current === id) setThread(rows);
  }, [api]);

  useEffect(() => {
    api.listSuppliers?.().then(setSuppliers).catch(() => {});
    refresh().catch(() => {});
    const timer = setInterval(() => refresh().catch(() => {}), 5000);
    return () => clearInterval(timer);
  }, [api, refresh]);

  // Jump to the newest message; smooth only while staying in the same thread.
  useEffect(() => {
    const instant = prevSelected.current !== selected;
    prevSelected.current = selected;
    bottom.current?.scrollIntoView({
      block: "end",
      behavior: instant ? "auto" : "smooth",
    });
  }, [thread.length, selected]);

  // Auto-grow the composer (min 1 line, max ~5 lines).
  useEffect(() => {
    const el = taRef.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [text]);

  // Close popovers on outside click / Escape.
  useEffect(() => {
    if (!emojiOpen && !picking) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (emojiOpen && !composerRef.current?.contains(t)) setEmojiOpen(false);
      if (picking && !pickerRef.current?.contains(t)) setPicking(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setEmojiOpen(false);
        setPicking(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [emojiOpen, picking]);

  const newest = thread[thread.length - 1]?.id;
  useEffect(() => {
    if (current.current && newest)
      api.markRead(current.current).catch(() => {});
  }, [api, newest]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  async function open(id: string) {
    current.current = id;
    setSelected(id);
    setDraft(null);
    setPicking(false);
    setThread([]);
    setText("");
    setInternal(false);
    setError("");
    setEmojiOpen(false);
    try {
      await api.markRead(id);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    }
  }

  function close() {
    current.current = null;
    setSelected(null);
    setDraft(null);
    setPicking(false);
    setEmojiOpen(false);
  }

  const sendReply = () => {
    if (busy || !text.trim() || (!selected && !draft)) return;
    const body = text;
    const asInternal = internal;
    run(async () => {
      if (draft) {
        const { id } = await api.startConversation!({
          supplierId: draft.id,
          subject: "",
          message: body,
          orderId: params.get("orderId") ?? undefined,
        });
        await open(id);
      } else {
        // Optimistic append — replaced by server truth on refresh.
        const temp: Message = {
          id: `temp-${Date.now()}`,
          senderType: side,
          body,
          internal: asInternal,
          createdAt: new Date().toISOString(),
        };
        setText("");
        setThread((t) => [...t, temp]);
        try {
          await api.reply(selected!, body, asInternal);
          await refresh();
        } catch (e) {
          setThread((t) => t.filter((m) => m.id !== temp.id));
          setText(body);
          throw e;
        }
      }
    });
  };

  /** Open the chat with a supplier, or an empty one if there is none yet. */
  function pick(supplierId: string) {
    const existing = (conversations as (Conversation & { supplierId?: string })[]).find(
      (c) => c.supplierId === supplierId,
    );
    if (existing) return void open(existing.id);
    const supplier = suppliers.find((s) => s.id === supplierId);
    if (!supplier) return;
    close();
    setText("");
    setInternal(false);
    setDraft(supplier);
  }

  // Arriving from the Chat button on the results page.
  useEffect(() => {
    const id = params.get("supplierId");
    if (picked.current || !id || !loaded || !suppliers.length) return;
    picked.current = true;
    pick(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, suppliers]);

  async function copyMessage(m: Message) {
    try {
      await navigator.clipboard.writeText(m.body);
      setCopiedId(m.id);
      window.setTimeout(
        () => setCopiedId((c) => (c === m.id ? null : c)),
        1600,
      );
    } catch {
      /* clipboard unavailable */
    }
  }

  const active = conversations.find((c) => c.id === selected);
  const activeExtras = (active ?? null) as ConversationExtras | null;
  const shown = conversations.filter((c) => {
    const q = search.toLowerCase();
    const ex = c as ConversationExtras;
    return (
      c.with.toLowerCase().includes(q) ||
      (ex.preview ?? "").toLowerCase().includes(q)
    );
  });
  const unreadCount = conversations.filter((c) => c.unread).length;
  const inPane = draft !== null || selected !== null;
  const title = draft?.name ?? active?.with ?? "";
  const lastMine = useMemo(
    () => [...thread].reverse().find((m) => m.senderType === side && !m.internal),
    [thread, side],
  );
  const seen = useMemo(() => {
    if (!lastMine || !activeExtras?.theirReadAt) return false;
    return (
      new Date(activeExtras.theirReadAt).getTime() >=
      new Date(lastMine.createdAt).getTime()
    );
  }, [lastMine, activeExtras?.theirReadAt]);

  return (
    <div className={`flex overflow-hidden bg-slate-50 ${className || "h-[100dvh]"}`}>
      <style>{`
        @keyframes chatMsgIn { from { opacity: 0; transform: translateY(8px) scale(0.98); } to { opacity: 1; transform: translateY(0) scale(1); } }
        @keyframes chatPopoverIn { from { opacity: 0; transform: scale(0.96) translateY(4px); } to { opacity: 1; transform: scale(1) translateY(0); } }
        @keyframes chatPaneIn { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: translateY(0); } }
        .chat-msg { animation: chatMsgIn 240ms cubic-bezier(0.16, 1, 0.3, 1) both; }
        .chat-popover { animation: chatPopoverIn 150ms cubic-bezier(0.16, 1, 0.3, 1) both; }
        .chat-pane { animation: chatPaneIn 260ms cubic-bezier(0.32, 0.72, 0, 1) both; }
        .chat-scroll::-webkit-scrollbar { width: 6px; height: 6px; }
        .chat-scroll::-webkit-scrollbar-thumb { background: #cbd5e1; border-radius: 9999px; }
        .chat-scroll::-webkit-scrollbar-track { background: transparent; }
      `}</style>

      {/* ── Conversation list ─────────────────────────────────────────── */}
      <aside
        role="region"
        aria-label="Conversations"
        className={`w-full shrink-0 flex-col border-r border-slate-200/80 bg-white md:flex md:w-80 lg:w-96 ${
          inPane ? "hidden" : "flex"
        }`}
      >
        <div className="space-y-3 border-b border-slate-100 p-4">
          <div className="flex items-center justify-between py-1 pl-12 md:pl-0">
            <h1 className="flex items-center gap-2 text-lg font-semibold tracking-tight text-slate-900">
              Chat
              {unreadCount > 0 && (
                <span
                  data-testid="chat-unread-total"
                  className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#3B66FF] px-1.5 text-[11px] font-bold text-white shadow-sm"
                >
                  {unreadCount}
                </span>
              )}
            </h1>
            {canStart && (
              <div className="relative" ref={pickerRef}>
                <button
                  onClick={() => {
                    setPicking((v) => !v);
                    setPickerQuery("");
                  }}
                  data-testid="chat-add-supplier"
                  className="flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-sm font-medium text-[#2E52E6] transition-colors hover:bg-[#EEF2FF]"
                >
                  <Plus size={16} /> New chat
                </button>
                {picking && (
                  <div
                    data-testid="chat-supplier-picker"
                    className="chat-popover absolute right-0 top-full z-30 mt-1 w-64 rounded-xl border border-slate-200 bg-white p-2 shadow-lg"
                  >
                    <input
                      value={pickerQuery}
                      onChange={(e) => setPickerQuery(e.target.value)}
                      placeholder="Find a supplier…"
                      data-testid="chat-supplier-search"
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-sm text-slate-800 outline-none transition-all focus:border-[#3B66FF] focus:bg-white focus:ring-2 focus:ring-[#3B66FF]/15"
                    />
                    <div className="chat-scroll mt-1 max-h-56 overflow-y-auto">
                      {suppliers
                        .filter((s) =>
                          s.name.toLowerCase().includes(pickerQuery.toLowerCase()),
                        )
                        .map((s) => (
                          <button
                            key={s.id}
                            data-testid="chat-supplier-option"
                            onClick={() => {
                              setPicking(false);
                              pick(s.id);
                            }}
                            className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm text-slate-800 transition-colors hover:bg-slate-50"
                          >
                            <Avatar name={s.name} size="xs" />
                            <span className="truncate">{s.name}</span>
                          </button>
                        ))}
                      {suppliers.filter((s) =>
                        s.name.toLowerCase().includes(pickerQuery.toLowerCase()),
                      ).length === 0 && (
                        <p className="px-2 py-3 text-center text-xs text-slate-400">
                          No suppliers match
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
          <div className="relative flex items-center rounded-xl border border-slate-200/80 bg-slate-50 px-3 transition-all focus-within:border-[#3B66FF] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#3B66FF]/15">
            <Search size={14} className="shrink-0 text-slate-400" />
            <input
              data-testid="chat-search-input"
              className="w-full bg-transparent py-2 pl-2 text-sm text-slate-800 outline-none placeholder:text-slate-400"
              placeholder="Search conversations"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search && (
              <button
                onClick={() => setSearch("")}
                aria-label="Clear search"
                className="shrink-0 text-slate-400 transition-colors hover:text-slate-600"
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>

        <div className="chat-scroll flex-1 overflow-y-auto px-2 py-2">
          {shown.length === 0 && (
            <div className="flex flex-col items-center px-6 py-12 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EEF2FF] text-[#3B66FF]">
                <MessageSquare size={20} />
              </div>
              <p className="mt-3 text-sm font-medium text-slate-700">
                {search ? "No conversations found" : "No conversations yet"}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                {search
                  ? "Try a different name or keyword."
                  : canStart
                    ? "Pick a supplier with “New chat” to start messaging."
                    : "Buyers will appear here when they reach out."}
              </p>
            </div>
          )}
          {shown.map((c) => {
            const ex = c as ConversationExtras;
            const preview = ex.preview ?? "";
            const mine = ex.lastFrom === side;
            return (
              <button
                key={c.id}
                data-testid="chat-conversation-item"
                onClick={() => open(c.id)}
                className={`group relative mx-1 my-0.5 flex w-[calc(100%-8px)] items-start gap-3 rounded-xl p-3 text-left transition-colors duration-150 ${
                  selected === c.id
                    ? "bg-[#EEF2FF]"
                    : "hover:bg-slate-50"
                }`}
              >
                <div className="relative shrink-0">
                  <Avatar
                    name={c.with}
                    size="sm"
                    className={selected === c.id ? "ring-[#EEF2FF]" : ""}
                  />
                  {c.unread && (
                    <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-[#3B66FF]" />
                  )}
                </div>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2">
                    <span
                      className={`truncate text-sm ${
                        c.unread
                          ? "font-semibold text-slate-900"
                          : "font-medium text-slate-800"
                      }`}
                    >
                      {c.with}
                    </span>
                    <span
                      className={`shrink-0 text-[11px] ${
                        c.unread
                          ? "font-semibold text-[#2E52E6]"
                          : "text-slate-400"
                      }`}
                    >
                      {relTime(c.lastMessageAt)}
                    </span>
                  </span>
                  {preview && (
                    <span className="mt-0.5 flex items-center gap-1">
                      {mine && !c.unread && (
                        <Check size={12} className="shrink-0 text-slate-300" />
                      )}
                      <span
                        className={`truncate text-xs ${
                          c.unread ? "text-slate-600" : "text-slate-400"
                        }`}
                      >
                        {mine ? "You: " : ""}
                        {preview}
                      </span>
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </aside>

      {/* ── Thread pane ───────────────────────────────────────────────── */}
      <section
        className={`min-w-0 flex-1 flex-col bg-slate-50/60 md:flex ${
          inPane ? "chat-pane flex" : "hidden"
        }`}
      >
        {inPane && (
          <header className="z-10 flex h-16 shrink-0 items-center gap-3 border-b border-slate-200/80 bg-white/95 px-4 backdrop-blur md:px-6">
            <button
              onClick={close}
              aria-label="Back to conversations"
              data-testid="chat-back-btn"
              className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 md:hidden"
            >
              <ArrowLeft size={18} />
            </button>
            {title && <Avatar name={title} />}
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold text-slate-900">
                {title || "New message"}
              </div>
              <div className="flex items-center gap-1.5 pt-0.5">
                {draft ? (
                  <span className="text-xs text-slate-400">New conversation</span>
                ) : (
                  <>
                    {active?.orderId && (
                      <span
                        data-testid="chat-order-chip"
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-500"
                      >
                        <Package size={10} className="shrink-0" />
                        Order {active.orderId.slice(0, 8)}
                      </span>
                    )}
                  </>
                )}
              </div>
            </div>
            {draft && (
              <button
                onClick={close}
                aria-label="Cancel new message"
                data-testid="chat-cancel-draft"
                className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
              >
                <X size={16} />
              </button>
            )}
          </header>
        )}

        {error && (
          <div
            data-testid="chat-error"
            className="mx-4 mt-2 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
          >
            {error}
            <button
              onClick={() => setError("")}
              aria-label="Dismiss error"
              className="ml-auto shrink-0 text-red-400 hover:text-red-600"
            >
              <X size={14} />
            </button>
          </div>
        )}

        {inPane ? (
          <>
            <div
              role="log"
              aria-live="polite"
              aria-label="Message stream"
              data-testid="chat-thread"
              className="chat-scroll flex-1 space-y-1 overflow-y-auto px-4 py-5 md:px-6"
            >
              {thread.map((m, i) => {
                const prev = thread[i - 1];
                const grouped = sameGroup(prev, m);
                const newDay = i === 0 || dayLabel(prev.createdAt) !== dayLabel(m.createdAt);
                const isLastOfGroup =
                  !thread[i + 1] || !sameGroup(m, thread[i + 1]);
                const mine = m.senderType === side;
                const showMeta = isLastOfGroup;

                if (m.internal) {
                  return (
                    <div key={m.id} className="chat-msg">
                      {newDay && <DayDivider label={dayLabel(m.createdAt)} />}
                      <div className="group relative mx-auto my-2 w-full max-w-[85%]">
                        <div className="rounded-2xl border border-amber-200/80 bg-amber-50/90 px-4 py-3 shadow-sm">
                          <span className="mb-1.5 inline-flex items-center gap-1.5 rounded-md bg-amber-100/90 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-amber-800">
                            <StickyNote size={10} /> Internal note
                          </span>
                          <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-amber-950">
                            {m.body}
                          </p>
                        </div>
                        <div className="mt-1 flex items-center justify-between px-1">
                          <span className="text-[11px] text-amber-700/70">
                            Only your team can see this
                          </span>
                          <span className="flex items-center gap-2 text-[11px] text-amber-700/70">
                            <button
                              onClick={() => copyMessage(m)}
                              data-testid={`chat-copy-${m.id}`}
                              className="flex items-center gap-1 rounded-md px-1.5 py-0.5 opacity-0 transition-opacity hover:bg-amber-100 group-hover:opacity-100"
                            >
                              {copiedId === m.id ? (
                                <>
                                  <Check size={11} /> Copied
                                </>
                              ) : (
                                <>
                                  <Copy size={11} /> Copy
                                </>
                              )}
                            </button>
                            {time(m.createdAt)}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                }

                return (
                  <div key={m.id} className="chat-msg">
                    {newDay && <DayDivider label={dayLabel(m.createdAt)} />}
                    <div
                      className={`group relative my-2 flex items-end gap-2 ${
                        mine ? "flex-row-reverse" : ""
                      }`}
                    >
                      {!mine && (
                        <Avatar
                          name={title}
                          size="xs"
                          className={grouped ? "invisible" : ""}
                        />
                      )}
                      <div
                        className={`flex min-w-0 max-w-[80%] flex-col md:max-w-[70%] ${
                          mine ? "items-end" : "items-start"
                        }`}
                      >
                        <div
                          className={`whitespace-pre-wrap break-words px-4 py-2.5 text-sm leading-relaxed shadow-sm ${
                            mine
                              ? `rounded-2xl bg-[#3B66FF] text-white selection:bg-blue-300 selection:text-blue-950 rounded-br-md ${
                                  grouped ? "rounded-tr-md" : ""
                                }`
                              : `rounded-2xl border border-slate-200/80 bg-white text-slate-800 rounded-bl-md ${
                                  grouped ? "rounded-tl-md" : ""
                                }`
                          }`}
                        >
                          {m.body}
                        </div>
                        {showMeta && (
                          <span className="mt-1 flex items-center gap-1 px-1 text-[11px] font-medium text-slate-400">
                            {mine ? "You" : title} · {time(m.createdAt)}
                            {mine &&
                              lastMine?.id === m.id &&
                              (seen ? (
                                <span className="ml-0.5 inline-flex items-center gap-0.5 text-[#3B66FF]">
                                  <CheckCheck size={13} /> Seen
                                </span>
                              ) : (
                                <span className="ml-0.5 inline-flex items-center gap-0.5">
                                  <Check size={13} /> Sent
                                </span>
                              ))}
                          </span>
                        )}
                      </div>
                      <div
                        className={`absolute -top-4 z-10 hidden items-center gap-1 rounded-lg border border-slate-200 bg-white/95 px-1 py-0.5 shadow-sm backdrop-blur-sm group-hover:flex ${
                          mine ? "right-2" : "left-12"
                        }`}
                      >
                        <button
                          onClick={() => copyMessage(m)}
                          data-testid={`chat-copy-${m.id}`}
                          className="flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium text-slate-500 transition-colors hover:bg-slate-100"
                        >
                          {copiedId === m.id ? (
                            <>
                              <Check size={12} className="text-emerald-600" /> Copied
                            </>
                          ) : (
                            <>
                              <Copy size={12} /> Copy
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}

              {thread.length === 0 && !draft && title && (
                <div className="flex h-full flex-col items-center justify-center px-6 text-center">
                  <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#EEF2FF] text-[#3B66FF]">
                    <MessageSquare size={22} />
                  </div>
                  <p className="mt-3 text-sm font-medium text-slate-700">
                    No messages yet
                  </p>
                  <p className="mt-1 max-w-xs text-xs leading-relaxed text-slate-400">
                    Say hello to {title} — ask for pricing, lead times or share
                    order updates.
                  </p>
                </div>
              )}

              {draft && (
                <div className="flex h-full flex-col items-center justify-center px-6 text-center">
                  <Avatar name={draft.name} size="lg" />
                  <p className="mt-3 text-sm font-semibold text-slate-800">
                    {draft.name}
                  </p>
                  <p className="mt-1 max-w-xs text-xs leading-relaxed text-slate-400">
                    This is the start of your conversation. Your first message
                    lands in {draft.name}&rsquo;s inbox instantly.
                  </p>
                </div>
              )}
              <div ref={bottom} />
            </div>

            {/* ── Composer ─────────────────────────────────────────────── */}
            <div ref={composerRef} className="relative border-t border-slate-200/80 bg-white p-3 md:px-6">
              {emojiOpen && (
                <div
                  data-testid="chat-emoji-picker"
                  className="chat-popover absolute bottom-full left-3 z-20 mb-2 w-64 rounded-xl border border-slate-200 bg-white p-2 shadow-lg md:left-6"
                >
                  <div className="grid grid-cols-8 gap-0.5">
                    {EMOJIS.map((e) => (
                      <button
                        key={e}
                        onClick={() => {
                          setText((t) => t + e);
                          taRef.current?.focus();
                        }}
                        className="flex h-7 w-7 items-center justify-center rounded-md text-base transition-colors hover:bg-slate-100"
                      >
                        {e}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {!text && !internal && !draft && thread.length > 0 && (
                <div
                  data-testid="chat-quick-replies"
                  className="chat-scroll mb-2 flex items-center gap-1.5 overflow-x-auto pb-0.5"
                >
                  {QUICK_REPLIES[side].map((q) => (
                    <button
                      key={q}
                      data-testid="chat-quick-reply-chip"
                      onClick={() => {
                        setText(q);
                        taRef.current?.focus();
                      }}
                      className="shrink-0 rounded-lg border border-slate-200/70 bg-white px-2.5 py-1 text-xs text-slate-600 shadow-sm transition-all hover:border-[#3B66FF]/40 hover:bg-[#EEF2FF] hover:text-[#2E52E6] active:scale-95"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              )}

              <div className="mb-2 flex items-center justify-between gap-2">
                {canStart && !draft ? (
                  <div className="inline-flex rounded-lg bg-slate-100 p-0.5" data-testid="chat-mode-switch">
                    <button
                      onClick={() => setInternal(false)}
                      data-testid="chat-mode-message"
                      className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-all ${
                        !internal
                          ? "bg-white text-[#2E52E6] shadow-sm"
                          : "text-slate-500 hover:text-slate-700"
                      }`}
                    >
                      <MessageSquare size={12} /> Message
                    </button>
                    <button
                      onClick={() => setInternal(true)}
                      data-testid="chat-internal-toggle"
                      className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-all ${
                        internal
                          ? "bg-amber-100 text-amber-800 shadow-sm"
                          : "text-slate-500 hover:text-slate-700"
                      }`}
                    >
                      <StickyNote size={12} /> Internal note
                    </button>
                  </div>
                ) : (
                  <span className="text-xs text-slate-400">
                    {draft ? `New message to ${draft.name}` : ""}
                  </span>
                )}
                <span className="hidden shrink-0 text-[11px] text-slate-300 md:block">
                  ⏎ send · ⇧⏎ new line
                </span>
              </div>

              <div
                className={`flex items-end gap-1.5 rounded-xl border px-2 py-1.5 transition-all ${
                  internal
                    ? "border-amber-300 bg-amber-50/70 focus-within:border-amber-400 focus-within:ring-2 focus-within:ring-amber-400/20"
                    : "border-slate-200 bg-slate-50/60 focus-within:border-[#3B66FF] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#3B66FF]/15"
                }`}
                role="form"
                aria-label="Compose message"
              >
                <button
                  onClick={() => setEmojiOpen((v) => !v)}
                  aria-label="Insert emoji"
                  data-testid="chat-emoji-btn"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-200/60 hover:text-slate-600"
                >
                  <Smile size={18} />
                </button>
                <textarea
                  ref={taRef}
                  rows={1}
                  data-testid="chat-composer-textarea"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => {
                    if (
                      e.key === "Enter" &&
                      !e.shiftKey &&
                      !e.nativeEvent.isComposing
                    ) {
                      e.preventDefault();
                      sendReply();
                    }
                  }}
                  placeholder={
                    internal
                      ? "Internal note — the supplier won't see this"
                      : draft
                        ? `Message ${draft.name}…`
                        : "Type a message…"
                  }
                  className="max-h-[140px] min-h-[24px] w-full flex-1 resize-none bg-transparent py-1.5 text-sm leading-relaxed text-slate-800 outline-none placeholder:text-slate-400"
                />
                <button
                  onClick={sendReply}
                  disabled={busy || !text.trim()}
                  aria-label="Send message"
                  data-testid="chat-send-btn"
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white shadow-sm transition-all active:scale-95 disabled:opacity-40 ${
                    internal
                      ? "bg-amber-500 hover:bg-amber-600"
                      : "bg-[#3B66FF] hover:bg-[#2E52E6]"
                  }`}
                >
                  {busy ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <Send size={16} />
                  )}
                </button>
              </div>
            </div>
          </>
        ) : (
          <div className="flex h-full flex-col items-center justify-center px-6 text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-3xl bg-[#EEF2FF] text-[#3B66FF] shadow-sm">
              <MessageSquare size={26} />
            </div>
            <p className="mt-4 text-sm font-semibold text-slate-700">
              Select a conversation
            </p>
            <p className="mt-1 max-w-xs text-xs leading-relaxed text-slate-400">
              {canStart
                ? "Pick a thread on the left, or start a new one with “New chat”."
                : "Buyer conversations appear on the left as they come in."}
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
