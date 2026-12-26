import { authedFetch } from "./procurementApi";

export type Plan = { id: string; title: string; status: "draft" | "approved" | "archived" };
export type PlanItem = {
  id: string;
  item: string;
  quantity: number | null;
  needBy: string | null;
  orderBy: string | null;
  leadTimeDays: number | null;
  leadTimeAssumed: boolean;
  indicativeTotal: string | null;
};
export type PlanDetail = { plan: Plan; items: PlanItem[] };

async function call<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await authedFetch(path, { method, body: body ? JSON.stringify(body) : undefined });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Something went wrong");
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export const listPlans = () => call<{ plans: Plan[] }>("/plans").then((r) => r.plans);
export const getPlan = (id: string) => call<PlanDetail>(`/plans/${id}`);
export const createPlan = (text: string) => call<PlanDetail>("/plans", "POST", { text });
export const updateItem = (planId: string, itemId: string, changes: { quantity?: number; needBy?: string }) =>
  call(`/plans/${planId}/items/${itemId}`, "PATCH", changes);
export const removeItem = (planId: string, itemId: string) =>
  call<void>(`/plans/${planId}/items/${itemId}`, "DELETE");
export const approvePlan = (id: string) => call(`/plans/${id}/approve`, "POST");