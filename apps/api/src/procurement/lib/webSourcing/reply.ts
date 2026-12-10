import { ChatGroq } from "@langchain/groq";
import type { LineItem, SupplierQuote, SupplierLead } from "../../state.js";



const MODEL = process.env.WEB_REPLY_MODEL ?? "openai/gpt-oss-20b";
const API_KEY = (process.env.GROQ_API_KEYS ?? process.env.GROQ_API_KEY ?? "").split(",")[0]?.trim() ?? "";

export type ReplyOption = {
  id: number; // 1-based, matches [n] in the message
  kind: "quote" | "lead";
  tier: "exact" | "close";
  supplier: string;
  title: string;
  price: number | null;
  currency: string | null;
  priceText: string | null; // "₹9,899", built by code
  url: string;
  email?: string;
  caveats: string[];
};

export type Reply = { message: string; options: ReplyOption[]; usedModel: boolean };

function money(price: number, currency: string | null): string {
  const c = (currency ?? "INR").toUpperCase();
  try {
    return new Intl.NumberFormat(c === "INR" ? "en-IN" : "en-US", {
      style: "currency",
      currency: c,
          minimumFractionDigits: Number.isInteger(price) ? 0 : 2,
    maximumFractionDigits: 2,
    }).format(price);
  } catch {
    return `${c} ${price}`;
  }
}

const CAVEATS: Record<string, string> = {
  out_of_stock: "currently out of stock",
  price_varies: "price depends on the variant; the lowest is shown",
  price_far_from_title: "the price may belong to a different item on the page",
  title_missing_qualifier: "the listing may lack a spec you asked for",
  different_size: "a different size than requested",
};

/** Turns raw results into a numbered, sorted list: exact in stock, exact out of stock, close, then no-price leads. */
export function buildOptions(quotes: SupplierQuote[], leads: SupplierLead[], max = 8): ReplyOption[] {
  type Row = { rank: number; nonInr: number; price: number; opt: Omit<ReplyOption, "id"> };
  const rows: Row[] = [];

  for (const q of quotes) {
    const flags = (q.flags ?? []) as string[];
    const close = flags.includes("close_match");
    const caveats = [
      ...(close ? (q.matchNotes ?? ["not an exact match"]) : []),
      ...flags.filter((f) => CAVEATS[f]).map((f) => CAVEATS[f]),
    ];
    rows.push({
      rank: close ? 2 : flags.includes("out_of_stock") ? 1 : 0,
      nonInr: (q.currency ?? "INR").toUpperCase() === "INR" ? 0 : 1, // don't compare USD with INR prices
      price: q.unitPrice,
      opt: {
        kind: "quote",
        tier: close ? "close" : "exact",
        supplier: q.supplierName,
        title: q.offerItem ?? "",
        price: q.unitPrice,
        currency: q.currency,
        priceText: money(q.unitPrice, q.currency),
        url: q.sourceUrl ?? "",
        email: q.contactEmail,
        caveats,
      },
    });
  }

  for (const l of leads) {
    rows.push({
      rank: 3,
      nonInr: 0,
      price: 0,
      opt: {
        kind: "lead",
        tier: "exact",
        supplier: l.supplierName,
        title: l.productTitle,
        price: null,
        currency: null,
        priceText: null,
        url: l.sourceUrl,
        email: l.contactEmail,
        caveats: ["no price listed; you would need to request a quote"],
      },
    });
  }

  rows.sort((a, b) => a.rank - b.rank || a.nonInr - b.nonInr || a.price - b.price);
  return rows.slice(0, max).map((r, i) => ({ id: i + 1, ...r.opt }));
}

/** {price:N} -> the real price text of option N. */
const render = (text: string, options: ReplyOption[]) =>
  text.replace(/\{price:(\d+)\}/g, (_, n) => options[Number(n) - 1]?.priceText ?? "(no price listed)");

/** Plain-template reply, used when the model is unavailable or its text fails the checks. */
function fallbackMessage(request: string, options: ReplyOption[]): string {
  if (options.length === 0) {
    return (
      `I couldn't find "${request}" at the Indian suppliers I check. ` +
      `Could you share a part number or brand, or tell me which spec I can relax (size, voltage, brand)?`
    );
  }
  const exact = options.filter((o) => o.kind === "quote" && o.tier === "exact");
  const close = options.filter((o) => o.tier === "close");
  const noPrice = options.filter((o) => o.kind === "lead");
  const parts: string[] = [];

  if (exact.length > 0) {
    const best = exact[0];
    parts.push(
      `I found ${exact.length} exact match${exact.length > 1 ? "es" : ""} for "${request}". ` +
        `The first one is [${best.id}] from ${best.supplier} at {price:${best.id}}` +
        `${best.caveats.length ? ` (${best.caveats.join("; ")})` : ""}.`
    );
   } else if (close.length > 0) {
    parts.push(
      `I didn't find an exact match for "${request}". The closest options are: ` +
        close
          .slice(0, 3)
          .map((o) => `[${o.id}] ${o.title} at {price:${o.id}}${o.caveats.length ? ` (${o.caveats.join("; ")})` : ""}`)
          .join("; ") +
        "."
    );
  }
  if (exact.length > 0 && close.length > 0) {
    parts.push(`I also found close alternatives (${close.map((o) => `[${o.id}]`).join(", ")}) that differ slightly from what you asked for.`);
  }
  if (noPrice.length > 0) {
    parts.push(`${noPrice.map((o) => `[${o.id}]`).join(", ")} list the product without a price, so you would need to request a quote.`);
  }
  parts.push("Prices are as listed on each store; GST and shipping aren't confirmed.");
  return parts.join(" ");
}

/** Checks the model's text. It may only use [n] references and {price:n} placeholders. */
function valid(text: string, options: ReplyOption[]): boolean {
  if (!text.trim()) return false;
  for (const m of text.matchAll(/\[(\d+)\]|\{price:(\d+)\}/g)) {
    const n = Number(m[1] ?? m[2]);
    const opt = options[n - 1];
    if (!opt) return false;
    if (m[2] && opt.price == null) return false; // placeholder for a price that doesn't exist
  }
  const stripped = text.replace(/\[(\d+)\]|\{price:(\d+)\}/g, "");
  if (/https?:\/\/|www\./i.test(stripped)) return false; // the model must not write links
  if (/[₹$€£]\s?\d|\b(?:inr|usd|eur|rs)\.?\s?\d/i.test(stripped)) return false; // or prices
  // Numbers with 3+ digits are allowed only when they appear in an option's title (model names like "280KV").
  const allowed = new Set(options.flatMap((o) => o.title.match(/\d+/g) ?? []));
  for (const n of stripped.match(/\d{3,}/g) ?? []) if (!allowed.has(n)) return false;
  return true;
}

const SYSTEM = `You are a friendly procurement assistant talking to a buyer in India.
Write a short, natural reply (3 to 6 sentences, no headings, no bullet lists).
You get the buyer's request and a numbered list of options found. Rules:
- Refer to an option by its number in square brackets, like [1]. Write a price ONLY as {price:N} where N is the option number. Never type a price, a link or an email yourself. You may mention a product name or model number exactly as it appears in the list.
- Only "out of stock" is known. Never say an option is in stock or available.
- Use only facts in the list. Never invent stock, delivery time, GST, shipping or supplier details.
- The list is already sorted: exact in-stock options first (cheapest first), then exact out of stock, then close matches, then suppliers with no listed price.
- Lead with the best exact option and say why. Mention important caveats plainly (out of stock, price depends on the variant, how a close match differs).
- If there is no exact option, say so honestly and explain how the closest ones differ.
- An option with no price means the supplier lists the product but you would have to request a quote. Offer that.
- If the request is under-specified (for example several variants exist), end with ONE short follow-up question. Otherwise end with a brief offer of a next step.
- You cannot place orders or purchase anything. Never offer to order, buy or proceed with an order. You can offer to help request a quote, or to look for alternatives.
- Describe how a close option differs from the request ONLY with the words in its caveats. Do not infer other differences such as KV, size or rating from the title.
- Prices are as listed on the store. Do not claim GST or shipping is included.`;


function textOf(content: unknown): string {
  if (typeof content === "string") return content.trim();
  if (Array.isArray(content)) {
    return content.map((p: any) => (typeof p === "string" ? p : p?.text ?? "")).join("").trim();
  }
  return "";
}

export async function composeReply(
  lineItem: LineItem,
  quotes: SupplierQuote[],
  leads: SupplierLead[],
  opts: { useModel?: boolean } = {}
): Promise<Reply> {  const options = buildOptions(quotes, leads);
  const request = [lineItem.item, lineItem.specifications].filter(Boolean).join(" ");
  const fallback = (): Reply => ({ message: render(fallbackMessage(request, options), options), options, usedModel: false });

    if (options.length === 0 || !API_KEY || opts.useModel === false) return fallback();

  const list = options
    .map(
      (o) =>
        `[${o.id}] ${o.tier === "exact" ? "EXACT" : "CLOSE"} | ${o.supplier} | ${o.title} | ` +
        `${o.price != null ? "price listed" : "no price listed"} | ${o.caveats.join("; ") || "no caveats"}`
    )
    .join("\n");

  try {
    const llm = new ChatGroq({ apiKey: API_KEY, model: MODEL, temperature: 0.3, maxRetries: 1 });
    const res = await llm.invoke([
      { role: "system", content: SYSTEM },
      { role: "user", content: `Buyer's request: ${request}\nQuantity: ${lineItem.quantity}\n\nOptions:\n${list}` },
    ]);
    const text = textOf(res.content);
    if (!valid(text, options)) {
      console.warn("[reply] model text failed the checks; using the template reply");
      return fallback();
    }
    return { message: render(text, options), options, usedModel: true };
  } catch (err) {
    console.warn("[reply] model call failed; using the template reply:", err instanceof Error ? err.message : err);
    return fallback();
  }
}