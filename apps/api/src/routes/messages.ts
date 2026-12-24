// src/routes/messages.ts
import { Router, type Request, type Response, type RequestHandler } from "express";
import { and, asc, desc, eq } from "drizzle-orm";
import { db } from "../db/client.js";
import { conversations, messages } from "../db/messagesSchema.js";
import { supplierOrders, suppliers } from "../db/suppliersSchema.js";
import { procurers } from "../db/procurersSchema.js";
import { requireSupplierAuth } from "../agent/lib/supplierAuth.js";
import { requireProcurerAuth } from "../agent/lib/procurerAuth.js";
import { notifyNewMessage } from "../lib/messageNotifications.js";

export const messagesRouter = Router();

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (v: unknown): v is string => typeof v === "string" && UUID_RE.test(v);
const clean = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

type Side = "buyer" | "supplier";

const safe =
  (fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res) => {
    fn(req, res).catch((err) => {
      console.error(err);
      res.status(500).json({ error: "Something went wrong" });
    });
  };

function mount(side: Side, auth: RequestHandler) {
  const router = Router();
  router.use(auth);

  const myId = (req: Request): string | undefined =>
    side === "buyer" ? req.procurer?.procurerId : req.supplier?.supplierId;
  const ownerColumn = side === "buyer" ? conversations.procurerId : conversations.supplierId;

  router.use((req, res, next) => {
    if (!isId(myId(req))) return res.status(401).json({ error: "Not signed in" });
    next();
  });

  /** The conversation, only if it belongs to the signed-in user. */
  async function findMine(req: Request) {
    if (!isId(req.params.id)) return null;
    const [row] = await db
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, req.params.id), eq(ownerColumn, myId(req)!)))
      .limit(1);
    return row ?? null;
  }

  router.get("/", safe(async (req, res) => {
    const rows = await db
      .select({
        c: conversations,
        supplierName: suppliers.businessName,
        buyerName: procurers.companyName,
      })
      .from(conversations)
      .innerJoin(suppliers, eq(suppliers.id, conversations.supplierId))
      .innerJoin(procurers, eq(procurers.id, conversations.procurerId))
      .where(eq(ownerColumn, myId(req)!))
      .orderBy(desc(conversations.lastMessageAt));

    res.json({
      conversations: rows.map(({ c, supplierName, buyerName }) => {
        const readAt = side === "buyer" ? c.buyerReadAt : c.supplierReadAt;
        return {
          id: c.id,
          subject: c.subject,
          supplierId: c.supplierId,
          orderId: c.orderId,
          lastMessageAt: c.lastMessageAt,
          with: side === "buyer" ? supplierName : buyerName,
          unread: !readAt || readAt < c.lastMessageAt,
        };
      }),
    });
  }));

  // Only buyers start conversations; suppliers reply.
  if (side === "buyer") {
    router.get("/suppliers", safe(async (_req, res) => {
      const rows = await db
        .select({ id: suppliers.id, name: suppliers.businessName })
        .from(suppliers)
        .orderBy(asc(suppliers.businessName));
      res.json({ suppliers: rows });
    }));

    router.post("/", safe(async (req, res) => {
      const { supplierId, orderId } = req.body ?? {};
      const subject = clean(req.body?.subject, 200) || "Direct message";
      const body = clean(req.body?.message, 5000);
      if (!isId(supplierId) || !body || (orderId && !isId(orderId))) {
        return res.status(400).json({ error: "supplierId and message are required" });
      }

      const [me] = await db.select().from(procurers).where(eq(procurers.id, myId(req)!)).limit(1);
      if (!me || me.isGuest) {
        return res.status(403).json({ error: "Create an account to send messages" });
      }
      const [supplier] = await db
        .select({ id: suppliers.id })
        .from(suppliers)
        .where(eq(suppliers.id, supplierId))
        .limit(1);
      if (!supplier) return res.status(404).json({ error: "Supplier not found" });

      if (orderId) {
        const [order] = await db
          .select({ id: supplierOrders.id })
          .from(supplierOrders)
          .where(and(
            eq(supplierOrders.id, orderId),
            eq(supplierOrders.supplierId, supplierId),
            eq(supplierOrders.requesterEmail, req.procurer!.email)
          ))
          .limit(1);
        if (!order) return res.status(404).json({ error: "Order not found" });
      }

      const now = new Date();

      // One chat per buyer and supplier: continue it if it exists.
      const [existing] = await db
        .select()
        .from(conversations)
        .where(and(eq(conversations.procurerId, me.id), eq(conversations.supplierId, supplierId)))
        .orderBy(desc(conversations.lastMessageAt))
        .limit(1);
      if (existing) {
        await db.transaction(async (tx) => {
          await tx.insert(messages).values({ conversationId: existing.id, senderType: "buyer", body, createdAt: now });
          await tx
            .update(conversations)
            .set({ lastMessageAt: now, buyerReadAt: now, ...(orderId ? { orderId } : {}) })
            .where(eq(conversations.id, existing.id));
        });
        const readAt = existing.supplierReadAt;
        if (readAt && readAt >= existing.lastMessageAt) {
          void notifyNewMessage({ procurerId: me.id, supplierId, subject }, "buyer");
        }
        return res.status(200).json({ id: existing.id });
      }

      const id = await db.transaction(async (tx) => {
        const [c] = await tx
          .insert(conversations)
          .values({
            procurerId: me.id,
            supplierId,
            orderId: orderId || null,
            subject,
            lastMessageAt: now,
            buyerReadAt: now,
          })
          .returning();
        await tx.insert(messages).values({ conversationId: c.id, senderType: "buyer", body, createdAt: now });
        return c.id;
      });
      void notifyNewMessage({ procurerId: me.id, supplierId, subject }, "buyer");
      res.status(201).json({ id });
    }));
  }

  router.get("/:id/messages", safe(async (req, res) => {
    const c = await findMine(req);
    if (!c) return res.status(404).json({ error: "Conversation not found" });

    const rows = await db
      .select()
      .from(messages)
      .where(and(
        eq(messages.conversationId, c.id),
        // Suppliers never receive internal notes.
        side === "supplier" ? eq(messages.internal, false) : undefined
      ))
      .orderBy(asc(messages.createdAt));
    res.json({ messages: rows });
  }));

  router.post("/:id/messages", safe(async (req, res) => {
    const c = await findMine(req);
    if (!c) return res.status(404).json({ error: "Conversation not found" });
    const body = clean(req.body?.message, 5000);
    if (!body) return res.status(400).json({ error: "Message is empty" });

    const internal = side === "buyer" && req.body?.internal === true;
    const now = new Date();
    const [message] = await db
      .insert(messages)
      .values({ conversationId: c.id, senderType: side, body, internal, createdAt: now })
      .returning();

    // Internal notes must not change anything the supplier can see.
    if (!internal) {
      await db
        .update(conversations)
        .set({
          lastMessageAt: now,
          ...(side === "buyer" ? { buyerReadAt: now } : { supplierReadAt: now }),
        })
        .where(eq(conversations.id, c.id));

      // One email per batch: skip if the other side already has something unread.
      const theirReadAt = side === "buyer" ? c.supplierReadAt : c.buyerReadAt;
      if (theirReadAt && theirReadAt >= c.lastMessageAt) void notifyNewMessage(c, side);
    }
    res.status(201).json({ message });
  }));

  router.post("/:id/read", safe(async (req, res) => {
    const c = await findMine(req);
    if (!c) return res.status(404).json({ error: "Conversation not found" });
    const now = new Date();
    await db
      .update(conversations)
      .set(side === "buyer" ? { buyerReadAt: now } : { supplierReadAt: now })
      .where(eq(conversations.id, c.id));
    res.status(204).send();
  }));

  messagesRouter.use(`/${side}`, router);
}

mount("buyer", requireProcurerAuth);
mount("supplier", requireSupplierAuth);