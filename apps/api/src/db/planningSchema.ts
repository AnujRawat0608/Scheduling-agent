import { pgTable, uuid, text, integer, numeric, date, boolean, timestamp } from "drizzle-orm/pg-core";
import { procurers } from "./procurersSchema.js";

export const plans = pgTable("plans", {
  id: uuid("id").defaultRandom().primaryKey(),
  procurerId: uuid("procurer_id").references(() => procurers.id).notNull(),
  title: text("title").notNull(),
  sourceText: text("source_text").notNull(),
  status: text("status").notNull().default("draft"), // draft | approved | archived
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const planItems = pgTable("plan_items", {
  id: uuid("id").defaultRandom().primaryKey(),
  planId: uuid("plan_id").references(() => plans.id, { onDelete: "cascade" }).notNull(),
  item: text("item").notNull(),
  quantity: integer("quantity"),            // null = not stated
  needBy: date("need_by"),                  // null = buyer must fill in
  orderBy: date("order_by"),
  leadTimeDays: integer("lead_time_days"),
  leadTimeAssumed: boolean("lead_time_assumed").notNull().default(true),
  indicativeTotal: numeric("indicative_total", { precision: 12, scale: 2 }), // INR
  taskId: uuid("task_id"),                  // set once sourcing starts
  remindedAt: timestamp("reminded_at"),     // set when the reminder email is sent
});