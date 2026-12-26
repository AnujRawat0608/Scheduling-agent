import cors from "cors";
import cookieParser from "cookie-parser";
import "dotenv/config";
import express from "express";
import path from "path";
import { runsRouter } from "./routes/runs.js";
import { authRouter } from "./routes/auth.js";
import { procurementRouter } from "./routes/procurement.js";
import { supplyChainRouter } from "./routes/supplyChain.js";
import { supplierAuthRouter } from "./routes/supplierAuth.js";
import { supplierProfileRouter } from "./routes/supplierProfile.js";
import { supplierOrdersRouter } from "./routes/supplierOrders.js";
import { adminAuthRouter } from "./routes/adminAuth.js";
import { adminSuppliersRouter } from "./routes/adminSuppliers.js";
import { rfqRouter } from "./routes/rfqs.js";
import { uploadsRouter } from "./routes/uploads.js";
import { fxRatesRouter } from "./routes/fxRates.js";
import { procurerAuthRouter } from "./routes/procurerAuth.js";
import { catalogRouter } from "./routes/catalog.js";
import { paymentsRouter } from "./routes/payments.js";
import { offerImagesRouter } from "./routes/offerImages.js";
import { rfqTaskQuotesRouter } from "./routes/rfqTaskQuotes.js";
import { rfqAcceptRouter } from "./routes/rfqAccept.js";
import { tariffRouter } from "./routes/tariff.js";
import { rfqRevisionRouter } from "./routes/rfqRevision.js";
import { supplierTrustRouter } from "./routes/supplierTrust.js";
import { messagesRouter } from "./routes/messages.js";
import { rfqAttachmentRouter } from "./routes/rfqAttachments.js";
import { plansRouter } from "./routes/plans.js";
import { startFxRefreshJob } from "./procurement/lib/refreshFxRates.js";
import { warmSeedCatalogs } from "./procurement/lib/webSourcing/seedSuppliers.js";
import { planReminderRouter, startPlanReminders } from "./lib/planReminders.js";

void warmSeedCatalogs();
startFxRefreshJob();
startPlanReminders();

process.on("unhandledRejection", (err) => {
  console.error("Unhandled rejection (server stays up):", err);
});
process.on("uncaughtException", (err) => {
  console.error("Uncaught exception (server stays up):", err);
});

const app = express();
app.set("trust proxy", 1); // one proxy hop (Render)

const allowedOrigins = [
  process.env.WEB_APP_URL ?? "http://localhost:3000",
  ...(process.env.CORS_ORIGINS ?? "").split(","),
]
  .map((o) => o.trim().replace(/\/+$/, ""))
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      // allow non-browser requests (no Origin header) and listed origins
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true,
  })
);
app.use(express.json());
app.use(cookieParser());

app.use("/api", planReminderRouter);
app.use("/api/uploads", uploadsRouter);
app.use("/uploads", express.static(path.join(process.cwd(), "uploads")));
app.use("/api", runsRouter);
app.use("/auth", authRouter);
app.use("/api", procurementRouter);
app.use("/api", supplyChainRouter);
app.use("/api/supplier-auth", supplierAuthRouter);
app.use("/api/suppliers", supplierProfileRouter);
app.use("/api", supplierOrdersRouter);
app.use("/api/admin-auth", adminAuthRouter);
app.use("/api/procurer-auth", procurerAuthRouter);
app.use("/api/admin/suppliers", adminSuppliersRouter);
app.use("/api", fxRatesRouter);
app.use("/api/catalog", catalogRouter);
app.use("/api/payments", paymentsRouter);
app.use("/api/offers", offerImagesRouter);
app.use("/api/rfqs/by-task", rfqTaskQuotesRouter);
app.use("/api/rfqs", rfqRouter);
app.use("/api/rfq-orders", rfqAcceptRouter);
app.use("/api/rfq-orders", rfqRevisionRouter);
app.use("/api", tariffRouter);
app.use("/api", supplierTrustRouter);
app.use("/api/conversations", messagesRouter);
app.use("/api/rfqs", rfqAttachmentRouter);
app.use("/api", plansRouter);

app.get("/health", (_req, res) => res.json({ ok: true }));

const port = process.env.PORT ?? 3001;
app.listen(port, () => {
  console.log(`API listening on :${port} (catalog mounted at /api/catalog)`);
});