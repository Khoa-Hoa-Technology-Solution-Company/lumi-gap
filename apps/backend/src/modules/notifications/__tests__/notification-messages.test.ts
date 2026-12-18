import { describe, expect, it } from "vitest";
import {
  NOTIFICATION_LABELS,
  NOTIFICATION_MESSAGES,
  notificationText,
  parseNotificationLocale,
  renderMessage,
  renderNotification,
  type NotificationMessageKey,
} from "../notification-messages.js";
import { ListNotificationsQuerySchema, RegisterDeviceTokenSchema } from "../dto/device-token.schema.js";

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
const keys = Object.keys(NOTIFICATION_MESSAGES) as NotificationMessageKey[];
// Emoji and other pictographs: the product shows none in notification text.
const PICTOGRAPH = /\p{Extended_Pictographic}/u;

describe("notification catalog", () => {
  it("has a non-empty English and Vietnamese title and message for every key", () => {
    expect(keys.length).toBeGreaterThan(100);
    for (const key of keys) {
      const entry = NOTIFICATION_MESSAGES[key];
      for (const text of [entry.title.en, entry.title.vi, entry.message.en, entry.message.vi]) {
        expect(text.trim(), key).not.toBe("");
      }
    }
  });

  it("uses the same placeholders in both languages, so no translation drops or invents a value", () => {
    for (const key of keys) {
      const entry = NOTIFICATION_MESSAGES[key];
      expect(placeholders(entry.title.vi), `${key} title`).toEqual(placeholders(entry.title.en));
      expect(placeholders(entry.message.vi), `${key} message`).toEqual(placeholders(entry.message.en));
    }
  });

  it("has a Vietnamese text that differs from the English one (nothing left untranslated)", () => {
    for (const key of keys) {
      const entry = NOTIFICATION_MESSAGES[key];
      const userTextOnly = (text: string) => text.replace(/\{\w+\}/g, "").trim() === "";
      if (!userTextOnly(entry.title.en)) expect(entry.title.vi, `${key} title`).not.toBe(entry.title.en);
      if (!userTextOnly(entry.message.en)) expect(entry.message.vi, `${key} message`).not.toBe(entry.message.en);
    }
  });

  it("translates every label and shows no emoji", () => {
    for (const [key, label] of Object.entries(NOTIFICATION_LABELS)) {
      expect(label.en.trim(), key).not.toBe("");
      expect(label.vi.trim(), key).not.toBe("");
    }
    const all = [...keys.flatMap((key) => { const entry = NOTIFICATION_MESSAGES[key]; return [entry.title.en, entry.title.vi, entry.message.en, entry.message.vi]; }), ...Object.values(NOTIFICATION_LABELS).flatMap((label) => [label.en, label.vi])];
    for (const text of all) expect(PICTOGRAPH.test(text), text).toBe(false);
  });
});

describe("notificationText", () => {
  it("stores the key, the params and the English text", () => {
    expect(notificationText("forum.response_accepted", { title: "Data drift" })).toEqual({
      messageKey: "forum.response_accepted",
      messageParams: { title: "Data drift" },
      title: "Your response was accepted",
      message: "The question author accepted your response to “Data drift”.",
    });
  });

  it("stores no params for a text without placeholders", () => {
    expect(notificationText("projects.team_message").messageParams).toBeUndefined();
  });

  it("refuses a missing param instead of saving a broken text", () => {
    expect(() => notificationText("forum.response_accepted", {} as never)).toThrow(/missing a param/);
  });
});

describe("renderNotification", () => {
  const stored = { title: "Stored title", message: "Stored message" };

  it("renders a keyed row in the reader's language", () => {
    const row = { ...stored, messageKey: "reviews.requested", messageParams: { actor: "Dr. Lan", title: "Graph RAG" } };
    expect(renderNotification(row, "vi")).toEqual({ title: "Yêu cầu phản biện học thuật mới", message: "Dr. Lan mời bạn phản biện “Graph RAG”." });
    expect(renderNotification(row, "en")).toEqual({ title: "New academic review request", message: "Dr. Lan invited you to review “Graph RAG”." });
  });

  it("inserts user text literally, braces included", () => {
    const row = { ...stored, messageKey: "forum.response_accepted", messageParams: { title: "On {title} and {x}" } };
    expect(renderNotification(row, "en").message).toBe("The question author accepted your response to “On {title} and {x}”.");
  });

  it("translates label params and capitalizes a sentence that opens with one", () => {
    const row = { ...stored, messageKey: "forum.content_auto_hidden", messageParams: { kind: { label: "forum.response" } } };
    expect(renderNotification(row, "vi").message).toBe("Phản hồi của bạn đã tự động bị ẩn sau nhiều lượt báo cáo. Người kiểm duyệt sẽ xem xét.");
    expect(renderNotification(row, "en").message).toBe("Your response was hidden automatically after several reports. A moderator will review it.");
    const verified = { ...stored, messageKey: "academic.verification_approved", messageParams: { kind: { label: "verification.position" } } };
    expect(renderNotification(verified, "en").title).toBe("Position verification approved");
    expect(renderNotification(verified, "vi").title).toBe("Đã duyệt xác minh vị trí");
  });

  it("renders the trend verdict words in the reader's language", () => {
    const row = { ...stored, ...notificationText("trends.verdict_changed", { topic: "Federated learning", verdict: { label: "trend.saturated" }, previous: { label: "trend.rising" } }) };
    expect(renderNotification(row, "vi").message).toBe("“Federated learning” hiện bão hoà (trước đó đang tăng).");
    expect(row.message).toBe("“Federated learning” is now saturated (was rising).");
  });

  it("drops an empty optional note without a trailing line break", () => {
    const row = { ...stored, ...notificationText("lecturer.approved", { note: "" }) };
    expect(row.message.endsWith("accepted assignment.")).toBe(true);
    const withNote = { ...stored, ...notificationText("lecturer.rejected", { note: "Upload the appointment record." }) };
    expect(renderNotification(withNote, "vi").message.endsWith("\nUpload the appointment record.")).toBe(true);
  });

  it("shows the stored text for a row written before keys existed", () => {
    expect(renderNotification({ ...stored, messageKey: null, messageParams: null }, "vi")).toEqual(stored);
    expect(renderNotification(stored, "vi")).toEqual(stored);
  });

  it("shows the stored text for a key this build does not know", () => {
    expect(renderNotification({ ...stored, messageKey: "forum.removed_long_ago", messageParams: {} }, "vi")).toEqual(stored);
    expect(renderNotification({ ...stored, messageKey: "toString", messageParams: {} }, "vi")).toEqual(stored);
  });

  it("never shows a raw placeholder when a param is missing or malformed", () => {
    expect(renderNotification({ ...stored, messageKey: "forum.response_accepted", messageParams: {} }, "vi")).toEqual(stored);
    expect(renderNotification({ ...stored, messageKey: "forum.response_accepted", messageParams: { title: { nested: true } } }, "vi")).toEqual(stored);
    expect(renderNotification({ ...stored, messageKey: "forum.content_moderated", messageParams: { kind: { label: "no.such.label" } } }, "vi")).toEqual(stored);
    expect(renderNotification({ ...stored, messageKey: "forum.response_accepted", messageParams: ["x"] }, "vi")).toEqual(stored);
    expect(renderNotification({ ...stored, messageKey: "screening.discussion_extended", messageParams: { hours: Number.NaN } }, "vi")).toEqual(stored);
  });

  it("renders numbers", () => {
    expect(renderMessage("points.level_up", { level: 4 }, "vi")).toEqual({ title: "Lên cấp", message: "Chúc mừng! Bạn đã đạt Cấp 4." });
  });
});

describe("locale input", () => {
  it("reads only en and vi, everything else as English", () => {
    expect(parseNotificationLocale("vi")).toBe("vi");
    expect(parseNotificationLocale("en")).toBe("en");
    expect(parseNotificationLocale(null)).toBe("en");
    expect(parseNotificationLocale("fr")).toBe("en");
  });

  it("validates the list query: English by default, unknown languages and extra keys rejected", () => {
    expect(ListNotificationsQuerySchema.parse({})).toEqual({ locale: "en" });
    expect(ListNotificationsQuerySchema.parse({ locale: "vi" })).toEqual({ locale: "vi" });
    expect(ListNotificationsQuerySchema.safeParse({ locale: "fr" }).success).toBe(false);
    expect(ListNotificationsQuerySchema.safeParse({ locale: "vi", page: "2" }).success).toBe(false);
  });

  it("accepts a device locale only from the supported set, and none from older app builds", () => {
    expect(RegisterDeviceTokenSchema.parse({ token: "fcm-token-1234567890", locale: "vi" }).locale).toBe("vi");
    expect(RegisterDeviceTokenSchema.parse({ token: "fcm-token-1234567890" }).locale).toBeUndefined();
    expect(RegisterDeviceTokenSchema.safeParse({ token: "fcm-token-1234567890", locale: "de" }).success).toBe(false);
  });
});
