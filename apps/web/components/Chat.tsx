"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useSearchParams } from "next/navigation";
import { Send, SquarePen, ArrowLeft, Search } from "lucide-react";
import type { Conversation, Message } from "../lib/messagesApi";

type Api = {
  listConversations: () => Promise<Conversation[]>;
  listMessages: (id: string) => Promise<Message[]>;
  reply: (id: string, message: string, internal: boolean) => Promise<unknown>;
  markRead: (id: string) => Promise<void>;
  // Buyer only
  listSuppliers?: () => Promise<{ id: string; name: string }[]>;
  startConversation?: (input: {
    supplierId: string; subject: string; message: string; orderId?: string;
  }) => Promise<{ id: string }>;
};

const field = "w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm text-neutral-900 outline-none focus:border-[#3d6bff]";

const time = (d: string) => new Date(d).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const day = (d: string) => new Date(d).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });

function Avatar({ name }: { name: string }) {
  const initials = name.split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  return (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#e0e7ff] text-xs font-semibold text-[#3d6bff]">
      {initials}
    </span>
  );
}

export default function Chat({ side, api }: { side: "buyer" | "supplier"; api: Api }) {
  const params = useSearchParams();
  const canStart = side === "buyer";
  const [composing, setComposing] = useState(canStart && params.get("compose") === "1");
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [suppliers, setSuppliers] = useState<{ id: string; name: string }[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [thread, setThread] = useState<Message[]>([]);
  const [search, setSearch] = useState("");
  const [text, setText] = useState("");
  const [internal, setInternal] = useState(false);
  const [form, setForm] = useState({
    supplierId: params.get("supplierId") ?? "",
    subject: params.get("subject") ?? "",
    message: params.get("body") ?? "",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const current = useRef<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);

  const fail = (e: unknown) => setError(e instanceof Error ? e.message : "Something went wrong");

  const refresh = useCallback(async () => {
    setConversations(await api.listConversations());
    const id = current.current;
    if (!id) return;
    const rows = await api.listMessages(id);
    if (current.current === id) setThread(rows);
  }, [api]);

  useEffect(() => {
    api.listSuppliers?.().then(setSuppliers).catch(fail);
    refresh().catch(fail);
    const timer = setInterval(() => refresh().catch(fail), 5000);
    return () => clearInterval(timer);
  }, [api, refresh]);

  // Jump to the newest message only when one is added.
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [thread.length, selected]);

  const newest = thread[thread.length - 1]?.id;
  useEffect(() => {
    if (current.current && newest) api.markRead(current.current).catch(fail);
  }, [api, newest]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try { await action(); } catch (e) { fail(e); } finally { setBusy(false); }
  }

  async function open(id: string) {
    current.current = id;
    setSelected(id);
    setComposing(false);
    setThread([]);
    setText("");
    setInternal(false);
    setError("");
    try {
      await api.markRead(id);
      await refresh();
    } catch (e) {
      fail(e);
    }
  }

  function close() {
    current.current = null;
    setSelected(null);
    setComposing(false);
  }

  const sendReply = () => {
    if (busy || !text.trim() || !selected) return;
    run(async () => {
      await api.reply(selected, text, internal);
      setText("");
      await refresh();
    });
  };

  const start = () =>
    run(async () => {
      const { id } = await api.startConversation!({ ...form, orderId: params.get("orderId") ?? undefined });
      setForm({ supplierId: "", subject: "", message: "" });
      await open(id);
    });

  const active = conversations.find((c) => c.id === selected);
  const shown = conversations.filter((c) =>
    `${c.with} ${c.subject}`.toLowerCase().includes(search.toLowerCase())
  );
  const inPane = composing || selected !== null;

  return (
    <div className="flex h-[100dvh] overflow-hidden bg-white">
      <aside className={`w-full shrink-0 flex-col border-r border-neutral-200 bg-neutral-50 md:flex md:w-80 ${inPane ? "hidden" : "flex"}`}>
        <div className="flex items-center justify-between py-3 pl-16 pr-4 md:pl-4">
          <h1 className="text-lg font-semibold text-neutral-900">Chat</h1>
          {canStart && (
            <button aria-label="New chat" title="New chat"
              onClick={() => { close(); setComposing(true); }}
              className="rounded-lg p-2 text-neutral-600 hover:bg-neutral-200">
              <SquarePen size={18} />
            </button>
          )}
        </div>
        <div className="relative px-3 pb-2">
          <Search size={14} className="absolute left-6 top-3 text-neutral-400" />
          <input className={`${field} pl-8`} placeholder="Search" value={search}
            onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div className="flex-1 overflow-y-auto px-2">
          {shown.map((c) => (
            <button key={c.id} onClick={() => open(c.id)}
              className={`flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left ${
                selected === c.id ? "bg-white shadow-sm" : "hover:bg-neutral-100"
              }`}>
              <Avatar name={c.with} />
              <span className="min-w-0 flex-1">
                <span className={`block truncate text-sm text-neutral-900 ${c.unread ? "font-bold" : ""}`}>{c.with}</span>
                <span className="block truncate text-xs text-neutral-500">{c.subject}</span>
              </span>
              <span className="text-[11px] text-neutral-400">{day(c.lastMessageAt)}</span>
              {c.unread && <span className="h-2 w-2 rounded-full bg-[#3d6bff]" />}
            </button>
          ))}
        </div>
      </aside>

      <section className={`min-w-0 flex-1 flex-col md:flex ${inPane ? "flex" : "hidden"}`}>
        {inPane && (
          <header className="flex items-center gap-3 border-b border-neutral-200 py-3 pl-16 pr-4 md:pl-4">
            <button onClick={close} aria-label="Back" className="text-neutral-600 md:hidden">
              <ArrowLeft size={18} />
            </button>
            {active && !composing && <Avatar name={active.with} />}
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-neutral-900">{composing ? "New chat" : active?.with}</div>
              {!composing && <div className="truncate text-xs text-neutral-500">{active?.subject}</div>}
            </div>
          </header>
        )}
        {error && <p className="px-4 py-2 text-sm text-red-600">{error}</p>}

        {composing ? (
          <div className="flex max-w-xl flex-col gap-3 p-4">
            <select className={field} value={form.supplierId}
              onChange={(e) => setForm({ ...form, supplierId: e.target.value })}>
              <option value="">Select a supplier</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <input className={field} placeholder="Subject" value={form.subject}
              onChange={(e) => setForm({ ...form, subject: e.target.value })} />
            <textarea className={field} rows={5} placeholder="Type a message" value={form.message}
              onChange={(e) => setForm({ ...form, message: e.target.value })} />
            <button onClick={start}
              disabled={busy || !form.supplierId || !form.subject.trim() || !form.message.trim()}
              className="self-end rounded-lg bg-[#3d6bff] px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
              Start chat
            </button>
          </div>
        ) : selected ? (
          <>
            <div className="flex-1 overflow-y-auto px-4 py-3">
              {thread.map((m, i) => {
                const mine = m.senderType === side;
                const newDay = i === 0 || day(thread[i - 1].createdAt) !== day(m.createdAt);
                return (
                  <div key={m.id}>
                    {newDay && <div className="my-3 text-center text-xs text-neutral-400">{day(m.createdAt)}</div>}
                    <div className={`mb-2 flex flex-col ${mine ? "items-end" : "items-start"}`}>
                      <span className="mb-0.5 text-[11px] text-neutral-400">
                        {m.internal ? "Internal note" : mine ? "You" : active?.with}{" · "}{time(m.createdAt)}
                      </span>
                      <div className={`max-w-[75%] whitespace-pre-wrap break-words rounded-lg px-3 py-2 text-sm text-neutral-900 ${
                        m.internal ? "border border-amber-300 bg-amber-50" : mine ? "bg-[#e0e7ff]" : "bg-neutral-100"
                      }`}>
                        {m.body}
                      </div>
                    </div>
                  </div>
                );
              })}
              <div ref={bottom} />
            </div>
            <div className="border-t border-neutral-200 p-3">
              <div className="flex items-end gap-2">
                <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      sendReply();
                    }
                  }}
                  placeholder={internal ? "Internal note (supplier won’t see this)" : "Type a message"}
                  className={`${field} resize-none ${internal ? "!bg-amber-50" : ""}`} />
                <button onClick={sendReply} disabled={busy || !text.trim()} aria-label="Send"
                  className="rounded-lg bg-[#3d6bff] p-2.5 text-white disabled:opacity-50">
                  <Send size={18} />
                </button>
              </div>
              {side === "buyer" && (
                <label className="mt-2 flex items-center gap-2 text-xs text-neutral-600">
                  <input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} />
                  Internal note
                </label>
              )}
            </div>
          </>
        ) : (
          <p className="m-auto text-sm text-neutral-400">Select a chat to start messaging.</p>
        )}
      </section>
    </div>
  );
}