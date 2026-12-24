// lib/messagesApi.ts
const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001/api";

// CHANGE THIS to however your app stores the buyer's login token.
const getBuyerToken = () => sessionStorage.getItem("procurer_token");

export interface Conversation {
  id: string;
  subject: string;
  with: string;
  lastMessageAt: string;
  unread: boolean;
  orderId?: string | null;
}
export interface Message {
  id: string;
  senderType: "buyer" | "supplier";
  body: string;
  internal: boolean;
  createdAt: string;
}

async function call<T>(path: string, body?: unknown, method = body ? "POST" : "GET"): Promise<T> {
  const res = await fetch(`${API_BASE}/conversations/buyer${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${getBuyerToken()}`,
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
export const listSuppliers = () =>
  call<{ suppliers: { id: string; name: string }[] }>("/suppliers").then((d) => d.suppliers);
export const listMessages = (id: string) =>
  call<{ messages: Message[] }>(`/${id}/messages`).then((d) => d.messages);
export const startConversation = (input: {
  supplierId: string;
  subject: string;
  message: string;
  orderId?: string;
}) => call<{ id: string }>("", input);
export const reply = (id: string, message: string, internal: boolean) =>
  call(`/${id}/messages`, { message, internal });
export const markRead = (id: string) => call<void>(`/${id}/read`, undefined, "POST");