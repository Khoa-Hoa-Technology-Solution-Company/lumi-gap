import crypto from "node:crypto";
import { AppError } from "../../common/exceptions/app-error.js";
import { env } from "../../config/env.js";
import { parseDatabaseId, publicDatabaseId } from "../../infrastructure/database/database-id.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { logger } from "../../infrastructure/logger.js";
import { creditService } from "./credit.service.js";
import type { PayosWebhookBody } from "./dto/credit.schema.js";
export type { PayosWebhookBody } from "./dto/credit.schema.js";

export interface CreatePaymentLinkParams {
  userId: string;
  amountVnd: number;
  returnUrl?: string;
  cancelUrl?: string;
}

function sortDataByKey(data: Record<string, unknown>): Record<string, unknown> {
  const sorted: Record<string, unknown> = {};
  Object.keys(data)
    .sort()
    .forEach((key) => {
      sorted[key] = data[key];
    });
  return sorted;
}

export function generatePayosSignature(
  data: Record<string, unknown>,
  checksumKey: string,
): string {
  const sorted = sortDataByKey(data);
  const queryString = Object.keys(sorted)
    .filter(key => sorted[key] !== undefined)
    .map(key => {
      const value = sorted[key];
      const normalized = value === null || value === "null" || value === "undefined" ? ""
        : Array.isArray(value) ? JSON.stringify(value.map(item => sortDataByKey(item as Record<string, unknown>)))
        : String(value);
      return `${key}=${normalized}`;
    })
    .join("&");
  return crypto.createHmac("sha256", checksumKey).update(queryString).digest("hex");
}

const PAYOS_PAYMENT_REQUESTS_URL = "https://api-merchant.payos.vn/v2/payment-requests";
/** Extra time past the link expiry before the sweep asks PayOS, so an in-flight webhook settles first. */
const EXPIRY_GRACE_MS = 2 * 60_000;
const SWEEP_BATCH = 50;

type PaymentOrderRow = NonNullable<Awaited<ReturnType<ReturnType<typeof getPrisma>["paymentOrder"]["findUnique"]>>>;

/** Payment link status as PayOS reports it (GET /v2/payment-requests/{orderCode}). */
export interface PayosPaymentInfo {
  id: string;
  orderCode: number;
  amount: number;
  amountPaid: number;
  status: "PENDING" | "PROCESSING" | "PAID" | "CANCELLED" | "EXPIRED" | string;
}

function payosConfigured(): boolean {
  return Boolean(env.PAYOS_CLIENT_ID && env.PAYOS_API_KEY && env.PAYOS_CHECKSUM_KEY);
}

function orderTtlMs(): number {
  return env.PAYOS_ORDER_TTL_MINUTES * 60_000;
}

/** Calls the PayOS merchant API and returns `data`, or throws an AppError the caller can surface. */
async function payosRequest<T>(path: string, init: { method: "GET" | "POST"; body?: unknown }): Promise<T> {
  let resData: { code?: string; desc?: string; data?: T };
  try {
    const response = await fetch(`${PAYOS_PAYMENT_REQUESTS_URL}${path}`, {
      method: init.method,
      headers: {
        "Content-Type": "application/json",
        "x-client-id": env.PAYOS_CLIENT_ID!,
        "x-api-key": env.PAYOS_API_KEY!,
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(10_000),
    });
    resData = (await response.json()) as typeof resData;
  } catch (err) {
    logger.error({ err, path }, "Failed to connect to PayOS");
    throw AppError.serviceUnavailable("Không thể kết nối đến cổng thanh toán PayOS");
  }
  if (resData.code !== "00" || !resData.data) {
    logger.warn({ path, code: resData.code, desc: resData.desc }, "PayOS API returned error");
    throw AppError.badRequest(`Lỗi từ PayOS: ${resData.desc ?? "không rõ"}`, { payosCode: resData.code });
  }
  return resData.data;
}

async function findOwnedOrder(userId: string, orderCode: number): Promise<PaymentOrderRow> {
  const parsed = parseDatabaseId(userId);
  const order = await getPrisma().paymentOrder.findUnique({ where: { orderCode: BigInt(orderCode) } });
  const owner = !parsed || !order ? null : await getPrisma().user.findUnique({
    where: parsed.kind === "uuid" ? { id: parsed.value } : { legacyMongoId: parsed.value },
    select: { id: true },
  });
  if (!order || !owner || order.userId !== owner.id) throw AppError.notFound("Không tìm thấy đơn nạp credit");
  return order;
}

/**
 * Adds the credits for a payment PayOS confirmed and marks the order paid. The ledger entry is
 * idempotent per order code, so a webhook and a reconciliation racing each other credit once.
 * A verified payment is credited even if the order was already marked cancelled or expired:
 * the money was received, so the user must get the credits.
 */
async function settlePaidOrder(order: PaymentOrderRow, payment: { amount: number; paymentLinkId?: string; source: "webhook" | "reconcile" }) {
  if (order.status === "paid") return;
  if (order.paymentLinkId && payment.paymentLinkId !== order.paymentLinkId) {
    throw AppError.badRequest("Mã thanh toán không khớp với đơn nạp credit");
  }
  if (payment.amount !== order.amount) {
    logger.warn({ orderCode: String(order.orderCode), expectedAmount: order.amount, receivedAmount: payment.amount }, "PayOS amount mismatch");
    throw AppError.badRequest("Số tiền thanh toán không khớp với đơn nạp credit");
  }
  if (order.status !== "pending") {
    logger.warn({ orderCode: String(order.orderCode), status: order.status }, "PayOS confirmed payment for a closed order; crediting anyway");
  }
  const orderCode = Number(order.orderCode);
  await creditService.rewardCreditsOnce({
    userId: order.userId,
    amount: order.credits,
    targetId: order.id,
    idempotencyKey: `payos:${orderCode}`,
    action: "credit_topup",
    targetKind: "payment_order",
    metadata: { paymentProvider: "payos", orderCode, amountVnd: payment.amount, source: payment.source },
  });
  await getPrisma().paymentOrder.updateMany({
    where: { id: order.id, status: { not: "paid" } },
    data: { status: "paid", paidAt: new Date() },
  });
  logger.info({ userId: order.userId, credits: order.credits, orderCode, source: payment.source }, "Successfully credited user via PayOS");
}

/** Closes a still-pending order. Compare-and-set, so it never overrides a payment settled meanwhile. */
async function closePendingOrder(order: PaymentOrderRow, status: "cancelled" | "expired") {
  await getPrisma().paymentOrder.updateMany({ where: { id: order.id, status: "pending" }, data: { status } });
}

/**
 * Brings one order in line with PayOS. With `expireIfStale`, a link PayOS still reports as
 * payable past its expiry is cancelled at PayOS and then marked expired (orders created before
 * links carried an expiry stay payable at PayOS otherwise).
 */
async function reconcileOrder(order: PaymentOrderRow, options: { expireIfStale?: boolean } = {}): Promise<void> {
  if (order.status !== "pending") return;
  const stale = Date.now() - order.createdAt.getTime() > orderTtlMs() + EXPIRY_GRACE_MS;

  if (!payosConfigured() || !order.paymentLinkId) {
    // Local mock orders have nothing to ask; they simply lapse.
    if (stale) await closePendingOrder(order, "expired");
    return;
  }

  const info = await payosRequest<PayosPaymentInfo>(`/${order.orderCode}`, { method: "GET" });
  if (info.status === "PAID") {
    if (info.amountPaid < order.amount) throw AppError.badRequest("PayOS báo đã thanh toán nhưng số tiền nhận chưa đủ");
    await settlePaidOrder(order, { amount: info.amount, paymentLinkId: info.id, source: "reconcile" });
  } else if (info.status === "CANCELLED") {
    await closePendingOrder(order, "cancelled");
  } else if (info.status === "EXPIRED") {
    await closePendingOrder(order, "expired");
  } else if (options.expireIfStale && stale && info.status === "PENDING" && info.amountPaid === 0) {
    // If PayOS refuses because the user is paying right now, the error leaves the order pending for the next pass.
    await payosRequest(`/${order.orderCode}/cancel`, { method: "POST", body: { cancellationReason: "Expired" } });
    await closePendingOrder(order, "expired");
  }
}

/** Time left to pay a pending order. Seconds, not a timestamp, so a wrong device clock cannot skew a countdown. */
function expiresInSeconds(order: Pick<PaymentOrderRow, "status" | "createdAt">): number {
  if (order.status !== "pending") return 0;
  return Math.max(0, Math.floor((order.createdAt.getTime() + orderTtlMs() - Date.now()) / 1000));
}

function toPublicOrder(order: PaymentOrderRow) {
  return {
    ...order, id: publicDatabaseId(order), _id: publicDatabaseId(order), orderCode: Number(order.orderCode),
    expiresInSeconds: expiresInSeconds(order),
  };
}

export const payosService = {
  /**
   * Tạo link thanh toán nạp credit qua PayOS
   */
  async createPaymentLink(params: CreatePaymentLinkParams) {
    const { userId, amountVnd, returnUrl, cancelUrl } = params;

    if (!Number.isSafeInteger(amountVnd) || amountVnd <= 0 || amountVnd > 2_147_483_647) {
      throw AppError.badRequest("Số tiền thanh toán không hợp lệ");
    }
    if (env.NODE_ENV === "production" && !payosConfigured()) {
      throw AppError.serviceUnavailable("Cổng thanh toán PayOS chưa được cấu hình");
    }

    if (amountVnd < env.MIN_TOPUP_VND) {
      throw AppError.badRequest(
        `Mức nạp tối thiểu là ${env.MIN_TOPUP_VND.toLocaleString("vi-VN")} VNĐ`,
      );
    }

    if (amountVnd % env.CREDIT_PRICE_VND !== 0) {
      throw AppError.badRequest(
        `Số tiền phải là bội số của ${env.CREDIT_PRICE_VND.toLocaleString("vi-VN")} VNĐ`,
      );
    }

    const creditsToAdd = Math.floor(amountVnd / env.CREDIT_PRICE_VND);
    const orderCode = Date.now() * 1000 + crypto.randomInt(1000);

    const description = `Nap ${creditsToAdd} credit`;
    const webOrigin = env.CORS_ORIGIN.split(",")[0]!.trim();
    const defaultReturn = returnUrl || `${webOrigin}/settings/credits?status=success`;
    const defaultCancel = cancelUrl || `${webOrigin}/settings/credits?status=cancelled`;

    let checkoutUrl = "";
    let qrCode = "";
    let paymentLinkId = "";

    if (payosConfigured()) {
      const payload: Record<string, unknown> = {
        amount: amountVnd,
        cancelUrl: defaultCancel,
        description: description.slice(0, 25),
        orderCode,
        returnUrl: defaultReturn,
      };

      // PayOS signs only these five fields; expiredAt (unix seconds) travels unsigned.
      const signature = generatePayosSignature(payload, env.PAYOS_CHECKSUM_KEY!);
      const expiredAt = Math.floor((Date.now() + orderTtlMs()) / 1000);
      const data = await payosRequest<{ checkoutUrl: string; qrCode: string; paymentLinkId: string }>("", {
        method: "POST",
        body: { ...payload, expiredAt, signature },
      });
      checkoutUrl = data.checkoutUrl;
      qrCode = data.qrCode;
      paymentLinkId = data.paymentLinkId;
    } else {
      // Mock payment URL for local development when keys are not configured
      checkoutUrl = `${defaultReturn}&orderCode=${orderCode}&mock=true`;
    }

    const parsedUserId = parseDatabaseId(userId);
    if (!parsedUserId) throw AppError.notFound("Không tìm thấy thông tin người dùng");
    const user = await getPrisma().user.findUnique({
      where: parsedUserId.kind === "uuid" ? { id: parsedUserId.value } : { legacyMongoId: parsedUserId.value },
      select: { id: true },
    });
    if (!user) throw AppError.notFound("Không tìm thấy thông tin người dùng");
    const order = await getPrisma().paymentOrder.create({ data: {
      orderCode: BigInt(orderCode), userId: user.id, amount: amountVnd, credits: creditsToAdd,
      status: "pending", paymentLinkId: paymentLinkId || null, checkoutUrl, qrCode: qrCode || null,
    } });

    return {
      orderId: publicDatabaseId(order),
      orderCode,
      amount: amountVnd,
      credits: creditsToAdd,
      checkoutUrl,
      qrCode,
      expiresInSeconds: expiresInSeconds(order),
    };
  },

  /**
   * Xử lý webhook từ PayOS khi thanh toán thành công
   */
  async handleWebhook(body: PayosWebhookBody) {
    if (!env.PAYOS_CHECKSUM_KEY) {
      throw AppError.serviceUnavailable("Cổng thanh toán PayOS chưa được cấu hình");
    }
    {
      const computedSignature = generatePayosSignature(
        body.data as unknown as Record<string, unknown>,
        env.PAYOS_CHECKSUM_KEY,
      );
      const received = /^[a-f\d]{64}$/i.test(body.signature) ? Buffer.from(body.signature, "hex") : Buffer.alloc(0);
      const computed = Buffer.from(computedSignature, "hex");
      if (received.length !== computed.length || !crypto.timingSafeEqual(computed, received)) {
        logger.warn("Invalid PayOS webhook signature");
        throw AppError.badRequest("Chữ ký webhook PayOS không hợp lệ");
      }
    }

    const { orderCode, amount } = body.data;
    if (body.code !== "00" || body.data.code !== "00" || !body.success || body.data.currency !== "VND") {
      logger.info({ orderCode, code: body.code }, "PayOS transaction not successful");
      return { success: false };
    }

    const order = await getPrisma().paymentOrder.findUnique({ where: { orderCode: BigInt(orderCode) } });
    if (!order) {
      logger.warn({ orderCode }, "PayOS order not found in database");
      return { success: true };
    }

    if (order.status === "paid") {
      return { success: true, message: "Order already paid" };
    }
    await settlePaidOrder(order, { amount, paymentLinkId: body.data.paymentLinkId, source: "webhook" });

    return { success: true };
  },

  /**
   * Lấy lịch sử nạp tiền của người dùng
   */
  async getUserOrders(userId: string) {
    const parsed = parseDatabaseId(userId);
    if (!parsed) return [];
    const user = await getPrisma().user.findUnique({
      where: parsed.kind === "uuid" ? { id: parsed.value } : { legacyMongoId: parsed.value },
      select: { id: true },
    });
    if (!user) return [];
    const orders = await getPrisma().paymentOrder.findMany({
      where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 50,
    });
    return orders.map(toPublicOrder);
  },

  /**
   * Asks PayOS for the order's real status and applies it: credits a payment whose webhook was
   * missed, or closes a link that was cancelled or expired at PayOS.
   */
  async syncOrder(userId: string, orderCode: number) {
    const order = await findOwnedOrder(userId, orderCode);
    await reconcileOrder(order);
    return toPublicOrder(await getPrisma().paymentOrder.findUniqueOrThrow({ where: { id: order.id } }));
  },

  /** Cancels a pending order at PayOS so it can no longer be paid, then marks it cancelled. */
  async cancelOrder(userId: string, orderCode: number) {
    const order = await findOwnedOrder(userId, orderCode);
    if (order.status !== "pending") throw AppError.badRequest("Đơn nạp credit không còn chờ thanh toán");
    if (payosConfigured() && order.paymentLinkId) {
      // A payment made just before the click must be credited, not cancelled.
      await reconcileOrder(order);
      const current = await getPrisma().paymentOrder.findUniqueOrThrow({ where: { id: order.id } });
      if (current.status !== "pending") return toPublicOrder(current);
      await payosRequest(`/${order.orderCode}/cancel`, { method: "POST", body: { cancellationReason: "Cancelled by user" } });
    }
    await closePendingOrder(order, "cancelled");
    return toPublicOrder(await getPrisma().paymentOrder.findUniqueOrThrow({ where: { id: order.id } }));
  },

  /**
   * Maintenance pass for the worker: reconciles pending orders past their link expiry, oldest
   * first. One failing order is logged and retried on the next pass without blocking the rest.
   */
  async expireStaleOrders(): Promise<{ checked: number; failed: number }> {
    const cutoff = new Date(Date.now() - orderTtlMs() - EXPIRY_GRACE_MS);
    const orders = await getPrisma().paymentOrder.findMany({
      where: { status: "pending", createdAt: { lt: cutoff } },
      orderBy: { createdAt: "asc" },
      take: SWEEP_BATCH,
    });
    let failed = 0;
    for (const order of orders) {
      try {
        await reconcileOrder(order, { expireIfStale: true });
      } catch (err) {
        failed += 1;
        logger.warn({ err, orderCode: String(order.orderCode) }, "PayOS order reconciliation will retry on the next pass");
      }
    }
    return { checked: orders.length, failed };
  },
};
