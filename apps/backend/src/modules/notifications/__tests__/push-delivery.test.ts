import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { exportPKCS8, generateKeyPair } from "jose";

const env = vi.hoisted(() => ({ FCM_SERVICE_ACCOUNT_JSON_BASE64: undefined as string | undefined }));
vi.mock("../../../config/env.js", () => ({ env }));
vi.mock("../../../infrastructure/logger.js", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import { resetFcmClientForTests, sendFcm } from "../fcm.client.js";
import { deliverPush, isExpoToken } from "../push-delivery.js";

const fcmToken = "fcm-token-1234567890";
const expoToken = "ExponentPushToken[abcdefghij]";
const message = { title: "New reply", body: "Someone replied", data: { notificationId: "n1" } };

let serviceAccountB64: string;

beforeAll(async () => {
  const { privateKey } = await generateKeyPair("RS256", { extractable: true });
  serviceAccountB64 = Buffer.from(JSON.stringify({
    project_id: "lumigap-test",
    client_email: "push@lumigap-test.iam.gserviceaccount.com",
    private_key: await exportPKCS8(privateKey),
  })).toString("base64");
});

type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

/** Routes fetch: OAuth token endpoint, FCM send, Expo send. */
function stubFetch(handlers: { fcm?: Handler; expo?: Handler; token?: Handler }) {
  const calls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push(url);
    if (url.startsWith("https://oauth2.googleapis.com/token")) {
      return handlers.token ? handlers.token(url, init) : json(200, { access_token: "ya29.test", expires_in: 3600 });
    }
    if (url.startsWith("https://fcm.googleapis.com/")) return handlers.fcm!(url, init);
    if (url.startsWith("https://exp.host/")) return handlers.expo!(url, init);
    throw new Error(`unexpected fetch ${url}`);
  }));
  return calls;
}

beforeEach(() => {
  env.FCM_SERVICE_ACCOUNT_JSON_BASE64 = serviceAccountB64;
  resetFcmClientForTests();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("isExpoToken", () => {
  it("tells former Expo tokens from FCM tokens", () => {
    expect(isExpoToken(expoToken)).toBe(true);
    expect(isExpoToken(fcmToken)).toBe(false);
  });
});

describe("sendFcm", () => {
  it("sends an Android high-priority notification with string data to the project", async () => {
    let body: { message: Record<string, unknown> } | undefined;
    let url = "";
    stubFetch({ fcm: (u, init) => { url = u; body = JSON.parse(String(init?.body)); return json(200, { name: "projects/x/messages/1" }); } });

    expect(await sendFcm(fcmToken, message)).toBe("ok");
    expect(url).toBe("https://fcm.googleapis.com/v1/projects/lumigap-test/messages:send");
    expect(body!.message).toMatchObject({
      token: fcmToken,
      notification: { title: "New reply", body: "Someone replied" },
      data: { notificationId: "n1" },
      android: { priority: "HIGH", notification: { channel_id: "lumigap_default" } },
    });
  });

  it("reuses one access token across sends", async () => {
    const calls = stubFetch({ fcm: () => json(200, {}) });
    await sendFcm(fcmToken, message);
    await sendFcm(fcmToken, message);
    expect(calls.filter((url) => url.includes("oauth2")).length).toBe(1);
  });

  it("refreshes the access token once on 401", async () => {
    let attempts = 0;
    const calls = stubFetch({ fcm: () => (++attempts === 1 ? json(401, {}) : json(200, {})) });
    expect(await sendFcm(fcmToken, message)).toBe("ok");
    expect(calls.filter((url) => url.includes("oauth2")).length).toBe(2);
  });

  it.each([
    ["404", 404, {}, "unregistered"],
    ["UNREGISTERED", 400, { error: { status: "NOT_FOUND", details: [{ errorCode: "UNREGISTERED" }] } }, "unregistered"],
    ["a malformed token", 400, { error: { status: "INVALID_ARGUMENT", details: [{ fieldViolations: [{ field: "message.token" }] }] } }, "unregistered"],
    ["a payload error (tokens stay)", 400, { error: { status: "INVALID_ARGUMENT", details: [{ fieldViolations: [{ field: "message.data" }] }] } }, "failed"],
    ["quota", 429, {}, "transient"],
    ["server error", 503, {}, "transient"],
    ["forbidden", 403, {}, "failed"],
  ])("%s → %s", async (_name, status, body, expected) => {
    stubFetch({ fcm: () => json(status, body) });
    expect(await sendFcm(fcmToken, message)).toBe(expected);
  });

  it("a network error is transient", async () => {
    stubFetch({ fcm: () => { throw new TypeError("fetch failed"); } });
    expect(await sendFcm(fcmToken, message)).toBe("transient");
  });

  it("is off without a (valid) service account", async () => {
    const calls = stubFetch({ fcm: () => json(200, {}) });
    env.FCM_SERVICE_ACCOUNT_JSON_BASE64 = Buffer.from("{\"project_id\":1}").toString("base64");
    resetFcmClientForTests();
    expect(await sendFcm(fcmToken, message)).toBe("failed");
    expect(calls).toHaveLength(0);
  });
});

describe("deliverPush", () => {
  it("routes Expo and FCM tokens to their provider and counts both", async () => {
    stubFetch({
      fcm: () => json(200, {}),
      expo: () => json(200, { data: [{ status: "ok" }] }),
    });
    const outcome = await deliverPush([{ token: fcmToken }, { token: expoToken }], message);
    expect(outcome).toEqual({ sent: 2, disable: [], retry: false });
  });

  it("disables dead tokens from either provider", async () => {
    stubFetch({
      fcm: () => json(404, {}),
      expo: () => json(200, { data: [{ status: "error", details: { error: "DeviceNotRegistered" } }] }),
    });
    const outcome = await deliverPush([{ token: fcmToken }, { token: expoToken }], message);
    expect(outcome.disable.sort()).toEqual([expoToken, fcmToken].sort());
    expect(outcome.retry).toBe(false);
  });

  it("retries only when no device got it and a failure was temporary", async () => {
    stubFetch({ fcm: () => json(503, {}) });
    expect((await deliverPush([{ token: fcmToken }], message)).retry).toBe(true);
  });

  it("does not retry once one device got it (no duplicate push)", async () => {
    let n = 0;
    stubFetch({ fcm: () => (++n === 1 ? json(200, {}) : json(503, {})) });
    const outcome = await deliverPush([{ token: fcmToken }, { token: `${fcmToken}-2` }], message);
    expect(outcome).toMatchObject({ sent: 1, retry: false });
  });

  it("sends once per token even if the same token is listed twice", async () => {
    const calls = stubFetch({ fcm: () => json(200, {}) });
    await deliverPush([{ token: fcmToken }, { token: fcmToken }], message);
    expect(calls.filter((url) => url.includes("fcm.googleapis.com")).length).toBe(1);
  });

  it("skips FCM tokens when FCM is not configured", async () => {
    env.FCM_SERVICE_ACCOUNT_JSON_BASE64 = undefined;
    resetFcmClientForTests();
    const calls = stubFetch({});
    expect(await deliverPush([{ token: fcmToken }], message)).toEqual({ sent: 0, disable: [], retry: false });
    expect(calls).toHaveLength(0);
  });
});
