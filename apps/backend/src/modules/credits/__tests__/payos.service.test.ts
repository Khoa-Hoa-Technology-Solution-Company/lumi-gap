import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { generatePayosSignature, payosService } from "../payos.service.js";
import { CreatePaymentLinkSchema, PayosWebhookSchema, type PayosWebhookBody } from "../dto/credit.schema.js";

const mocks = vi.hoisted(() => ({
  env: { PAYOS_CHECKSUM_KEY: "test-checksum" as string | undefined, PAYOS_CLIENT_ID: undefined as string | undefined,
    PAYOS_API_KEY: undefined as string | undefined, NODE_ENV: "test", MIN_TOPUP_VND: 10000, CREDIT_PRICE_VND: 100,
    PAYOS_ORDER_TTL_MINUTES: 15,
    CORS_ORIGIN: "http://localhost:3000,http://localhost:5173" },
  findUnique: vi.fn(), findUniqueOrThrow: vi.fn(), findMany: vi.fn(), create: vi.fn(), updateMany: vi.fn(), user: vi.fn(), reward: vi.fn(),
}));
vi.mock("../../../config/env.js", () => ({ env: mocks.env }));
vi.mock("../../../infrastructure/logger.js", () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }));
vi.mock("../../../infrastructure/database/prisma.js", () => ({ getPrisma: () => ({
  paymentOrder: { findUnique: mocks.findUnique, findUniqueOrThrow: mocks.findUniqueOrThrow, findMany: mocks.findMany, create: mocks.create, updateMany: mocks.updateMany },
  user: { findUnique: mocks.user },
}) }));
vi.mock("../credit.service.js", () => ({ creditService: { rewardCreditsOnce: mocks.reward } }));
const userId = "f62458f9-06b9-4bcf-b87c-f799cf14acba";
const order = { id: "order", orderCode: 123n, userId, amount: 10000, credits: 100, status: "pending", paymentLinkId: "link", createdAt: new Date() };
function webhook(data: Partial<PayosWebhookBody["data"]> = {}): PayosWebhookBody {
  const body = { code: "00", desc: "success", success: true, data: {
    orderCode: 123, amount: 10000, description: "test", accountNumber: "123", reference: "ref",
    transactionDateTime: "2026-10-22 10:00:00", currency: "VND", paymentLinkId: "link", code: "00", desc: "success", ...data,
  }, signature: "" };
  body.signature = generatePayosSignature(body.data, "test-checksum");
  return body;
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  mocks.env.PAYOS_CHECKSUM_KEY = "test-checksum";
  mocks.env.PAYOS_CLIENT_ID = undefined;
  mocks.env.PAYOS_API_KEY = undefined;
  mocks.findUniqueOrThrow.mockImplementation(async () => ({ ...order, status: "pending" }));
  mocks.updateMany.mockResolvedValue({ count: 1 });
  mocks.env.NODE_ENV = "test";
  mocks.findUnique.mockResolvedValue(order);
  mocks.user.mockResolvedValue({ id: userId });
  mocks.create.mockResolvedValue({ id: "order" });
});

describe("PayOS webhook authentication and settlement", () => {
  it("normalizes nullable and nested provider fields according to PayOS serialization", () => {
    const expected = createHmac("sha256", "test-key").update('a=&b=&c=&items=[{"a":1,"z":2}]').digest("hex");
    expect(generatePayosSignature({ c: "undefined", b: "null", a: null, omitted: undefined, items: [{ z: 2, a: 1 }] }, "test-key")).toBe(expected);
  });
  it("fails closed when no checksum key is configured", async () => {
    mocks.env.PAYOS_CHECKSUM_KEY = undefined;
    await expect(payosService.handleWebhook(webhook())).rejects.toMatchObject({ statusCode: 503 });
    expect(mocks.findUnique).not.toHaveBeenCalled();
    expect(mocks.reward).not.toHaveBeenCalled();
  });
  it.each(["", "00", "z".repeat(64), "0".repeat(64)])("rejects an invalid signature %s", async signature => {
    await expect(payosService.handleWebhook({ ...webhook(), signature })).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.reward).not.toHaveBeenCalled();
  });
  it("verifies every provider field retained by request validation", async () => {
    const body = webhook({ counterAccountBankId: "970422" });
    await expect(payosService.handleWebhook(PayosWebhookSchema.parse(body))).resolves.toEqual({ success: true });
    expect(mocks.reward).toHaveBeenCalledWith(expect.objectContaining({ amount: 100, idempotencyKey: "payos:123" }));
    await expect(payosService.handleWebhook({ ...body, data: { ...body.data, amount: 20000 } })).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.reward).toHaveBeenCalledOnce();
  });
  it.each([{ code: "01" }, { success: false }, { data: { code: "01" } }, { data: { currency: "USD" } }])("ignores unsuccessful transactions: %j", async change => {
    const body = { ...webhook(change.data), ...change, data: webhook(change.data).data };
    await expect(payosService.handleWebhook(body)).resolves.toEqual({ success: false });
    expect(mocks.reward).not.toHaveBeenCalled();
  });
  it.each([{ amount: 20000 }, { paymentLinkId: "another-link" }])("rejects a signed transaction that does not match the order %j", async data => {
    await expect(payosService.handleWebhook(webhook(data))).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.reward).not.toHaveBeenCalled();
  });
  it("acknowledges duplicate paid orders without crediting again", async () => {
    mocks.findUnique.mockResolvedValue({ ...order, status: "paid" });
    await payosService.handleWebhook(webhook());
    expect(mocks.reward).not.toHaveBeenCalled();
  });
  it("credits a verified payment even when the order was already closed", async () => {
    mocks.findUnique.mockResolvedValue({ ...order, status: "expired" });
    await expect(payosService.handleWebhook(webhook())).resolves.toEqual({ success: true });
    expect(mocks.reward).toHaveBeenCalledWith(expect.objectContaining({ idempotencyKey: "payos:123" }));
    expect(mocks.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "paid" }) }));
  });
  it("still rejects a closed order whose payment does not match", async () => {
    mocks.findUnique.mockResolvedValue({ ...order, status: "cancelled" });
    await expect(payosService.handleWebhook(webhook({ amount: 20000 }))).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.reward).not.toHaveBeenCalled();
  });
});

describe("payment link input", () => {
  it.each([undefined, null, "10000", 0, -1, 0.5, NaN, Infinity, 2_147_483_648])("rejects invalid amount %s before database writes", async amountVnd => {
    expect(CreatePaymentLinkSchema.safeParse({ amountVnd }).success).toBe(false);
    await expect(payosService.createPaymentLink({ userId, amountVnd: amountVnd as number })).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("supports the legacy amount property and HTTP(S) redirect URLs", () => {
    expect(CreatePaymentLinkSchema.parse({ amount: 10000 }).amountVnd).toBe(10000);
    expect(CreatePaymentLinkSchema.safeParse({ amountVnd: 10000, returnUrl: "javascript:alert(1)" }).success).toBe(false);
  });
  it("uses a single valid web origin for default redirects", async () => {
    const result = await payosService.createPaymentLink({ userId, amountVnd: 10000 });
    expect(new URL(result.checkoutUrl).origin).toBe("http://localhost:3000");
    expect(result.checkoutUrl).not.toContain(",");
  });
  it("does not offer mock payments in production", async () => {
    mocks.env.NODE_ENV = "production";
    await expect(payosService.createPaymentLink({ userId, amountVnd: 10000 })).rejects.toMatchObject({ statusCode: 503 });
    expect(mocks.create).not.toHaveBeenCalled();
  });
});

/** Stubs fetch with PayOS answers, matched by path suffix, and records every call. */
function stubPayos(routes: Record<string, unknown>) {
  const calls: Array<{ url: string; method: string; body?: unknown }> = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : undefined });
    const key = Object.keys(routes).find(suffix => url.endsWith(suffix));
    const data = key ? routes[key] : undefined;
    return { json: async () => (data instanceof Error ? { code: "101", desc: data.message } : { code: "00", desc: "success", data }) };
  }));
  return calls;
}
const info = (status: string, extra: Record<string, unknown> = {}) => ({ id: "link", orderCode: 123, amount: 10000, amountPaid: status === "PAID" ? 10000 : 0, status, ...extra });
const configure = () => { mocks.env.PAYOS_CLIENT_ID = "client"; mocks.env.PAYOS_API_KEY = "api"; };
const stale = () => ({ ...order, createdAt: new Date(Date.now() - 60 * 60_000) });

describe("time left to pay", () => {
  it("is the full lifetime for a new order", async () => {
    mocks.create.mockResolvedValue({ ...order, createdAt: new Date() });
    const { expiresInSeconds } = await payosService.createPaymentLink({ userId, amountVnd: 10000 });
    expect(expiresInSeconds).toBeGreaterThan(890);
    expect(expiresInSeconds).toBeLessThanOrEqual(900);
  });
  it("counts down, stops at zero and is zero once the order is closed", async () => {
    const at = (minutes: number, status = "pending") => ({ ...order, status, createdAt: new Date(Date.now() - minutes * 60_000) });
    mocks.findMany.mockResolvedValue([at(10), at(60), at(1, "paid")]);
    const [running, over, paid] = await payosService.getUserOrders(userId);
    expect(running!.expiresInSeconds).toBeGreaterThan(290);
    expect(running!.expiresInSeconds).toBeLessThanOrEqual(300);
    expect([over!.expiresInSeconds, paid!.expiresInSeconds]).toEqual([0, 0]);
  });
});

describe("PayOS order reconciliation", () => {
  it("credits a paid order whose webhook never arrived", async () => {
    configure();
    stubPayos({ "/123": info("PAID") });
    await payosService.syncOrder(userId, 123);
    expect(mocks.reward).toHaveBeenCalledWith(expect.objectContaining({ idempotencyKey: "payos:123", metadata: expect.objectContaining({ source: "reconcile" }) }));
  });
  it("does not credit when PayOS reports a different payment link or amount", async () => {
    configure();
    stubPayos({ "/123": info("PAID", { id: "other" }) });
    await expect(payosService.syncOrder(userId, 123)).rejects.toMatchObject({ statusCode: 400 });
    stubPayos({ "/123": info("PAID", { amountPaid: 5000 }) });
    await expect(payosService.syncOrder(userId, 123)).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.reward).not.toHaveBeenCalled();
  });
  it.each([["CANCELLED", "cancelled"], ["EXPIRED", "expired"]])("closes an order PayOS reports as %s", async (payos, status) => {
    configure();
    stubPayos({ "/123": info(payos) });
    await payosService.syncOrder(userId, 123);
    expect(mocks.updateMany).toHaveBeenCalledWith({ where: { id: "order", status: "pending" }, data: { status } });
    expect(mocks.reward).not.toHaveBeenCalled();
  });
  it("leaves a still payable order pending on a manual check", async () => {
    configure();
    mocks.findUnique.mockResolvedValue(stale());
    const calls = stubPayos({ "/123": info("PENDING") });
    await payosService.syncOrder(userId, 123);
    expect(calls.map(c => c.method)).toEqual(["GET"]);
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });
  it("hides orders of other members", async () => {
    mocks.findUnique.mockResolvedValue({ ...order, userId: "someone-else" });
    await expect(payosService.syncOrder(userId, 123)).rejects.toMatchObject({ statusCode: 404 });
    await expect(payosService.cancelOrder(userId, 123)).rejects.toMatchObject({ statusCode: 404 });
  });
  it("surfaces a PayOS outage as 503", async () => {
    configure();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("network down"); }));
    await expect(payosService.syncOrder(userId, 123)).rejects.toMatchObject({ statusCode: 503 });
  });
});

describe("PayOS order cancellation", () => {
  it("cancels the link at PayOS before closing the order", async () => {
    configure();
    const calls = stubPayos({ "/123": info("PENDING"), "/123/cancel": info("CANCELLED") });
    await payosService.cancelOrder(userId, 123);
    expect(calls.map(c => [c.method, c.url.split("/").slice(-2).join("/")])).toEqual([["GET", "payment-requests/123"], ["POST", "123/cancel"]]);
    expect(mocks.updateMany).toHaveBeenCalledWith({ where: { id: "order", status: "pending" }, data: { status: "cancelled" } });
  });
  it("credits instead of cancelling when the order was paid just before", async () => {
    configure();
    const calls = stubPayos({ "/123": info("PAID") });
    mocks.findUniqueOrThrow.mockResolvedValue({ ...order, status: "paid" });
    const result = await payosService.cancelOrder(userId, 123);
    expect(result.status).toBe("paid");
    expect(mocks.reward).toHaveBeenCalledOnce();
    expect(calls.some(c => c.url.endsWith("/cancel"))).toBe(false);
  });
  it("keeps the order pending when PayOS refuses the cancellation", async () => {
    configure();
    stubPayos({ "/123": info("PENDING"), "/123/cancel": new Error("Payment link is processing") });
    await expect(payosService.cancelOrder(userId, 123)).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });
  it("refuses an order that is no longer pending", async () => {
    mocks.findUnique.mockResolvedValue({ ...order, status: "paid" });
    await expect(payosService.cancelOrder(userId, 123)).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe("stale PayOS order sweep", () => {
  it("cancels links still payable past their expiry and marks them expired", async () => {
    configure();
    mocks.findMany.mockResolvedValue([stale()]);
    const calls = stubPayos({ "/123": info("PENDING"), "/123/cancel": info("CANCELLED") });
    await expect(payosService.expireStaleOrders()).resolves.toEqual({ checked: 1, failed: 0 });
    expect(calls.at(-1)).toMatchObject({ method: "POST", body: { cancellationReason: "Expired" } });
    expect(mocks.updateMany).toHaveBeenCalledWith({ where: { id: "order", status: "pending" }, data: { status: "expired" } });
  });
  it("credits a stale order that was in fact paid", async () => {
    configure();
    mocks.findMany.mockResolvedValue([stale()]);
    stubPayos({ "/123": info("PAID") });
    await payosService.expireStaleOrders();
    expect(mocks.reward).toHaveBeenCalledOnce();
  });
  it("only queries pending orders older than the link lifetime", async () => {
    mocks.findMany.mockResolvedValue([]);
    const before = Date.now();
    await payosService.expireStaleOrders();
    const where = mocks.findMany.mock.calls[0]![0].where;
    expect(where.status).toBe("pending");
    expect(before - where.createdAt.lt.getTime()).toBeGreaterThanOrEqual(15 * 60_000);
  });
  it("expires local mock orders without calling PayOS and keeps going after a failure", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    mocks.findMany.mockResolvedValue([{ ...stale(), paymentLinkId: null }, { ...stale(), id: "second", paymentLinkId: null }]);
    mocks.updateMany.mockRejectedValueOnce(new Error("db hiccup")).mockResolvedValue({ count: 1 });
    await expect(payosService.expireStaleOrders()).resolves.toEqual({ checked: 2, failed: 1 });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(mocks.updateMany).toHaveBeenLastCalledWith({ where: { id: "second", status: "pending" }, data: { status: "expired" } });
  });
});

describe("payment link expiry", () => {
  it("sends an unsigned expiredAt with the PayOS request", async () => {
    configure();
    const calls = stubPayos({ "payment-requests": { checkoutUrl: "https://pay.payos.vn/x", qrCode: "qr", paymentLinkId: "link" } });
    await payosService.createPaymentLink({ userId, amountVnd: 10000 });
    const body = calls[0]!.body as Record<string, unknown>;
    const { expiredAt, signature, ...signed } = body;
    expect(Number(expiredAt) - Date.now() / 1000).toBeGreaterThan(14 * 60);
    expect(signature).toBe(generatePayosSignature(signed, "test-checksum"));
  });
});
