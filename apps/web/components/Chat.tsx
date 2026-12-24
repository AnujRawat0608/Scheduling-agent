"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useSearchParams } from "next/navigation";
import { Send, Plus, ArrowLeft, Search } from "lucide-react";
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
  const [draft, setDraft] = useState<{ id: string; name: string } | null>(null); // no messages yet
  const [picking, setPicking] = useState(false);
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
  const current = useRef<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);

  const fail = (e: unknown) => setError(e instanceof Error ? e.message : "Something went wrong");

  const refresh = useCallback(async () => {
    setConversations(await api.listConversations());
    setLoaded(true);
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
    setDraft(null);
    setPicking(false);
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
    setDraft(null);
    setPicking(false);
  }

  const sendReply = () => {
    if (busy || !text.trim() || (!selected && !draft)) return;
    run(async () => {
      if (draft) {
        const { id } = await api.startConversation!({
          supplierId: draft.id, subject: "", message: text, orderId: params.get("orderId") ?? undefined,
        });
        await open(id);
      } else {
        await api.reply(selected!, text, internal);
        setText("");
        await refresh();
      }
    });
  };

  /** Open the chat with a supplier, or an empty one if there is none yet. */
  function pick(supplierId: string) {
    const existing = (conversations as (Conversation & { supplierId?: string })[])
      .find((c) => c.supplierId === supplierId);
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
  }, [loaded, suppliers]);

  const active = conversations.find((c) => c.id === selected);
  const shown = conversations.filter((c) =>
    c.with.toLowerCase().includes(search.toLowerCase())
  );
  const inPane = draft !== null || selected !== null;
  const title = draft?.name ?? active?.with ?? "";

  return (
    <div className="flex h-[100dvh] overflow-hidden bg-white">
      <aside className={`w-full shrink-0 flex-col border-r border-neutral-200 bg-neutral-50 md:flex md:w-80 ${inPane ? "hidden" : "flex"}`}>
        <div className="flex items-center justify-between py-3 pl-16 pr-4 md:pl-4">
          <h1 className="text-lg font-semibold text-neutral-900">Chat</h1>
          {canStart && (
            <button onClick={() => setPicking(!picking)}
              className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm font-medium text-[#3d6bff] hover:bg-neutral-200">
              <Plus size={16} /> Add supplier
            </button>
          )}
        </div>
        {picking && (
          <div className="mx-3 mb-2 max-h-56 overflow-y-auto rounded-lg border border-neutral-200 bg-white shadow-sm">
            {suppliers.map((s) => (
              <button key={s.id} onClick={() => { setPicking(false); pick(s.id); }}
                className="block w-full truncate px-3 py-2 text-left text-sm text-neutral-900 hover:bg-neutral-100">
                {s.name}
              </button>
            ))}
          </div>
        )}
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
            {title && <Avatar name={title} />}
            <div className="truncate text-sm font-semibold text-neutral-900">{title}</div>
          </header>
        )}
        {error && <p className="px-4 py-2 text-sm text-red-600">{error}</p>}

        {inPane ? (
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
                        {m.internal ? "Internal note" : mine ? "You" : title}{" · "}{time(m.createdAt)}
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
              {side === "buyer" && !draft && (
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