import type { AddressInfo } from "node:net";
import express from "express";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * BR-51 (Report 3): a review request has a due date within 180 days and expires after 14 days without an answer.
 * The due date is checked by the request schema of review.routes.ts; the expiry comes from
 * ACADEMIC_RELATIONSHIP_REQUEST_EXPIRY_DAYS (default 14) in review-request.service.ts.
 */
const service = vi.hoisted(() => ({
  create: vi.fn(async () => ({ id: "request-1" })),
  createExternalInvitation: vi.fn(async () => ({ id: "invitation-1" })),
}));
vi.mock("../review-request.service.js", () => ({ reviewRequestService: service }));
vi.mock("../review.service.js", () => ({ reviewService: {} }));
vi.mock("../review-template.service.js", () => ({ reviewTemplateService: {} }));
vi.mock("../../../common/middleware/auth.js", () => ({
  requireAuth: (req: { user?: unknown }, _res: unknown, next: () => void) => { req.user = { sub: "4d5e6f70-8192-4a3b-9c4d-5e6f708192a3" }; next(); },
  optionalAuth: (_req: unknown, _res: unknown, next: () => void) => next(),
}));
vi.mock("../../authorization/authorization.middleware.js", () => ({ requireResearchWorkflow: (_req: unknown, _res: unknown, next: () => void) => next() }));

const { EnvSchema } = await import("../../../config/env.js");
const { reviewRequestRouter } = await import("../review.routes.js");
const { errorHandler } = await import("../../../common/middleware/error-handler.js");

const DAY = 24 * 60 * 60 * 1000;
let base = "";
let server: ReturnType<ReturnType<typeof express>["listen"]>;

beforeAll(() => {
  const app = express();
  app.use(express.json());
  app.use("/review-requests", reviewRequestRouter);
  app.use(errorHandler);
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/review-requests`;
});
afterAll(() => { server.close(); });
beforeEach(() => { vi.clearAllMocks(); });

function request(dueAt: string | undefined) {
  return fetch(base, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      submissionId: "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
      reviewerId: "1b2c3d4e-5f60-4b7c-9d8e-0f1a2b3c4d5e",
      templateVersionId: "2c3d4e5f-6071-4c8d-8e9f-1a2b3c4d5e6f",
      ...(dueAt === undefined ? {} : { dueAt }),
    }),
  });
}

describe("BR-51 review request dates", () => {
  it("accepts a due date within 180 days", async () => {
    const response = await request(new Date(Date.now() + 179 * DAY).toISOString());
    expect(response.status).toBe(201);
    expect(service.create).toHaveBeenCalledTimes(1);
  });

  it("refuses a due date more than 180 days ahead", async () => {
    const response = await request(new Date(Date.now() + 181 * DAY).toISOString());
    expect(response.status).toBe(400);
    expect(JSON.stringify(await response.json())).toContain("within 180 days");
    expect(service.create).not.toHaveBeenCalled();
  });

  it("refuses a due date in the past and a request without a due date", async () => {
    expect((await request(new Date(Date.now() - DAY).toISOString())).status).toBe(400);
    expect((await request(undefined)).status).toBe(400);
    expect(service.create).not.toHaveBeenCalled();
  });

  it("lets an unanswered request expire after 14 days by default", () => {
    let schema = EnvSchema as unknown as { _def: { schema?: unknown }; shape?: Record<string, { parse: (value: unknown) => unknown }> };
    while (!schema.shape && schema._def.schema) schema = schema._def.schema as typeof schema;
    expect(schema.shape!.ACADEMIC_RELATIONSHIP_REQUEST_EXPIRY_DAYS!.parse(undefined)).toBe(14);
  });
});
