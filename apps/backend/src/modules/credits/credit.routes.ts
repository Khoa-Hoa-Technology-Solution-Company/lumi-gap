import { Router } from "express";
import { requireVerifiedAuth as requireAuth } from "../../common/middleware/auth.js";
import { creditController } from "./credit.controller.js";
import { validate } from "../../common/middleware/validate.js";
import { createRateLimiter } from "../../common/middleware/rate-limit.js";
import { CreatePaymentLinkSchema, PaymentOrderParamsSchema, PayosWebhookSchema } from "./dto/credit.schema.js";

export const creditRouter: Router = Router();

// Each order action makes a PayOS API call; keep a member from hammering the provider.
const payosOrderActionLimiter = createRateLimiter("credits:payosOrderActionLimiter", {
  windowMs: 60_000,
  limit: 20,
  keyGenerator: req => req.user!.sub,
  standardHeaders: "draft-7",
  legacyHeaders: false,
});

// Public webhook route for PayOS (secured via HMAC-SHA256 signature)
creditRouter.post("/payos/webhook", validate(PayosWebhookSchema), creditController.handlePayosWebhook);

// Protected routes
creditRouter.use(requireAuth);

creditRouter.get("/balance", creditController.getBalance);
creditRouter.get("/summary", creditController.getSummary);
creditRouter.get("/transactions", creditController.listTransactions);
creditRouter.get("/orders", creditController.listOrders);
creditRouter.post("/payos/create-payment-link", validate(CreatePaymentLinkSchema), creditController.createPaymentLink);
creditRouter.post("/payos/orders/:orderCode/sync", payosOrderActionLimiter, validate(PaymentOrderParamsSchema, "params"), creditController.syncOrder);
creditRouter.post("/payos/orders/:orderCode/cancel", payosOrderActionLimiter, validate(PaymentOrderParamsSchema, "params"), creditController.cancelOrder);
