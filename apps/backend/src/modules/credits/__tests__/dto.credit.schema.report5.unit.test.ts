import { describe, expect, it } from "vitest";
import { CreatePaymentLinkSchema, ListTransactionsQuerySchema } from "../dto/credit.schema.js";

// Stable Report 5 IDs link these regression checks to the unit-test workbook.
// N: normal, A: abnormal, B: boundary. Expected values are part of the test specification.

describe("Report 5 FN-046: CreatePaymentLinkSchema — Payment link input", () => {
  // Require a positive whole amount in VND within the database range. Check the service minimum separately.
  // Validate the request before contacting PayOS.
  it("UT-215 [N] Top up 10,000 VND.", () => {
    expect(CreatePaymentLinkSchema.safeParse({ amountVnd: 10000 })).toMatchObject({ success: true });
  });

  it("UT-216 [B] Zero VND.", () => {
    expect(CreatePaymentLinkSchema.safeParse({ amountVnd: 0 })).toMatchObject({ success: false });
  });

  it("UT-217 [A] Negative amount.", () => {
    expect(CreatePaymentLinkSchema.safeParse({ amountVnd: -10 })).toMatchObject({ success: false });
  });

  it("UT-218 [A] Fractional VND.", () => {
    expect(CreatePaymentLinkSchema.safeParse({ amountVnd: 1.5 })).toMatchObject({ success: false });
  });

  it("UT-219 [B] Maximum integer of 2,147,483,647.", () => {
    expect(CreatePaymentLinkSchema.safeParse({ amountVnd: 2147483647 })).toMatchObject({ success: true });
  });

  it("UT-220 [B] One above the maximum.", () => {
    expect(CreatePaymentLinkSchema.safeParse({ amountVnd: 2147483648 })).toMatchObject({ success: false });
  });

  it("UT-221 [A] No amount supplied.", () => {
    expect(CreatePaymentLinkSchema.safeParse({})).toMatchObject({ success: false });
  });
});

describe("Report 5 FN-047: ListTransactionsQuerySchema — Wallet history", () => {
  // Check the page size and transaction filter before retrieving wallet history.
  // Leave the other query parameters at their defaults.
  it("UT-222 [N] Show refunds.", () => {
    expect(ListTransactionsQuerySchema.safeParse({ type: "refund" })).toMatchObject({ success: true });
  });

  it("UT-223 [A] Unknown transaction type.", () => {
    expect(ListTransactionsQuerySchema.safeParse({ type: "other" })).toMatchObject({ success: false });
  });

  it("UT-224 [B] Page size of 0.", () => {
    expect(ListTransactionsQuerySchema.safeParse({ pageSize: 0 })).toMatchObject({ success: false });
  });

  it("UT-225 [B] Page size of 1.", () => {
    expect(ListTransactionsQuerySchema.safeParse({ pageSize: 1 })).toMatchObject({ success: true });
  });

  it("UT-226 [B] Page size of 50.", () => {
    expect(ListTransactionsQuerySchema.safeParse({ pageSize: 50 })).toMatchObject({ success: true });
  });

  it("UT-227 [B] Page size of 51.", () => {
    expect(ListTransactionsQuerySchema.safeParse({ pageSize: 51 })).toMatchObject({ success: false });
  });
});
