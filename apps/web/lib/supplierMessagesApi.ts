// lib/supplierMessagesApi.ts
import type { Conversation, Message } from "./messagesApi";

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001/api";

// Check this key in DevTools > Application > Session storage while logged in as a supplier.
const getSupplierToken = () => sessionStorage.getItem("supplier_token");

async function call<T>(path: string, body?: unknown, method = body ? "POST" : "GET"): Promise<T> {
  const res = await fetch(`${API_BASE}/conversations/supplier${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${getSupplierToken()}`,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error ?? "Request failed");
  }
  return res.status === 204 ? (undefined as T) : res.json();
}

export const listConversations = () =>
  call<{ conversations: Conversation[] }>("").then((d) => d.conversations);
export const listMessages = (id: string) =>
  call<{ messages: Message[] }>(`/${id}/messages`).then((d) => d.messages);
export const reply = (id: string, message: string) => call(`/${id}/messages`, { message });
export const markRead = (id: string) => call<void>(`/${id}/read`, undefined, "POST");