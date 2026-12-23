// src/db/messagesSchema.ts
import { pgTable, uuid, text, boolean, timestamp, index } from "drizzle-orm/pg-core";
import { suppliers, supplierOrders } from "./suppliersSchema.js";
import { procurers } from "./procurersSchema.js";

const time = (name: string) => timestamp(name, { withTimezone: true });

export const conversations = pgTable(
  "conversations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    procurerId: uuid("procurer_id").notNull().references(() => procurers.id),
    supplierId: uuid("supplier_id").notNull().references(() => suppliers.id),
    orderId: uuid("order_id").references(() => supplierOrders.id),
    subject: text("subject").notNull(),
    lastMessageAt: time("last_message_at").notNull().defaultNow(), // shared messages only
    buyerReadAt: time("buyer_read_at"),
    supplierReadAt: time("supplier_read_at"),
    createdAt: time("created_at").notNull().defaultNow(),
  },
  (t) => ({
    procurerIdx: index("conv_procurer_idx").on(t.procurerId),
    supplierIdx: index("conv_supplier_idx").on(t.supplierId),
  })
);

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id").notNull().references(() => conversations.id),
    senderType: text("sender_type", { enum: ["buyer", "supplier"] }).notNull(),
    body: text("body").notNull(),
    internal: boolean("internal").notNull().default(false), // buyer-only note
    createdAt: time("created_at").notNull().defaultNow(),
  },
  (t) => ({ conversationIdx: index("msg_conversation_idx").on(t.conversationId, t.createdAt) })
);