// src/lib/messageNotifications.ts
import { eq } from "drizzle-orm";
import { db } from "../db/client.js";
import { suppliers } from "../db/suppliersSchema.js";
import { procurers } from "../db/procurersSchema.js";
import { sendEmail } from "./mailer.js";

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/**
 * Emails the other side that a message is waiting. The message text is left out on purpose.
 * Never throws: a mail failure must not fail the send.
 */
export async function notifyNewMessage(
  conversation: { procurerId: string; supplierId: string; subject: string },
  from: "buyer" | "supplier"
): Promise<void> {
  try {
    const [supplier] = await db
      .select({ name: suppliers.businessName, email: suppliers.email })
      .from(suppliers)
      .where(eq(suppliers.id, conversation.supplierId))
      .limit(1);
    const [buyer] = await db
      .select({ name: procurers.companyName, email: procurers.email })
      .from(procurers)
      .where(eq(procurers.id, conversation.procurerId))
      .limit(1);
    if (!supplier || !buyer) return;

    const sender = (from === "buyer" ? buyer.name : supplier.name) ?? "Your contact";
    const to = from === "buyer" ? supplier.email : buyer.email;
    const base = (process.env.WEB_APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");
    const link = `${base}${from === "buyer" ? "/supplier-messages" : "/mail"}`;

    await sendEmail({
      to,
      subject: `New message from ${sender}`,
      text: `${sender} sent you a message.\n\nLog in to read and reply: ${link}`,
      html: `<p><strong>${escapeHtml(sender)}</strong> sent you a message.</p>
             <p><a href="${escapeHtml(link)}">Log in to read and reply</a></p>`,
    });
  } catch (err) {
    console.error("Failed to send message notification", err);
  }
}