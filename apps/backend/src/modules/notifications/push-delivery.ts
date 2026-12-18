import { logger } from "../../infrastructure/logger.js";
import { fcmServiceAccount, sendFcm, type FcmMessage } from "./fcm.client.js";
import { parseNotificationLocale, type NotificationLocale } from "./notification-messages.js";

/**
 * Sends one notification to a user's devices. Tokens from the former Expo app
 * keep going through Expo; every other token is an FCM token from the Flutter
 * app. Returns what the worker must do next:
 * - `disable`: tokens the providers say are dead;
 * - `retry`: nothing was delivered and at least one failure was temporary, so
 *   the job should be retried (no device got it, so a retry cannot duplicate);
 * - otherwise the notification counts as pushed even if some devices failed,
 *   so a retry never sends a second copy to the devices that got it.
 */
export interface PushDevice {
  token: string;
}

export interface PushOutcome {
  sent: number;
  disable: string[];
  retry: boolean;
}

export const EXPO_TOKEN_PREFIX = "ExponentPushToken[";

export function isExpoToken(token: string): boolean {
  return token.startsWith(EXPO_TOKEN_PREFIX) || token.startsWith("ExpoPushToken[");
}

interface ExpoPushTicket {
  status: "ok" | "error";
  details?: { error?: string };
}

async function sendExpo(tokens: string[], message: FcmMessage): Promise<{ sent: number; disable: string[]; transient: boolean }> {
  if (tokens.length === 0) return { sent: 0, disable: [], transient: false };
  let sent = 0;
  const disable: string[] = [];
  let transient = false;
  // Expo accepts at most 100 messages per request.
  for (let start = 0; start < tokens.length; start += 100) {
    const batch = tokens.slice(start, start + 100);
    try {
      const response = await fetch("https://exp.host/--/api/v2/push/send", {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify(batch.map((to) => ({ to, sound: "default", title: message.title, body: message.body, data: message.data }))),
      });
      if (!response.ok) {
        transient = transient || response.status === 429 || response.status >= 500;
        continue;
      }
      const payload = (await response.json()) as { data?: ExpoPushTicket | ExpoPushTicket[] };
      const tickets = Array.isArray(payload.data) ? payload.data : payload.data ? [payload.data] : [];
      tickets.forEach((ticket, index) => {
        if (ticket.status === "ok") sent++;
        else if (ticket.details?.error === "DeviceNotRegistered" && batch[index]) disable.push(batch[index]!);
      });
    } catch (err) {
      logger.warn({ err }, "Expo push request failed");
      transient = true;
    }
  }
  return { sent, disable, transient };
}

export async function deliverPush(devices: PushDevice[], message: FcmMessage): Promise<PushOutcome> {
  const tokens = [...new Set(devices.map((device) => device.token))];
  const expoTokens = tokens.filter(isExpoToken);
  const fcmTokens = tokens.filter((token) => !isExpoToken(token));

  const expo = await sendExpo(expoTokens, message);
  let sent = expo.sent;
  const disable = [...expo.disable];
  let transient = expo.transient;

  if (fcmTokens.length > 0 && fcmServiceAccount()) {
    const results = await Promise.all(fcmTokens.map(async (token) => ({ token, result: await sendFcm(token, message) })));
    for (const { token, result } of results) {
      if (result === "ok") sent++;
      else if (result === "unregistered") disable.push(token);
      else if (result === "transient") transient = true;
    }
  }

  return { sent, disable, retry: sent === 0 && transient };
}

/**
 * Sends one notification written in each device's language: devices are grouped by
 * their stored locale (none means English) and each group gets its own text.
 * The outcomes combine under the same rule as one send: retry only when no device
 * of any group got it and a failure was temporary, so a retry never sends a second copy.
 */
export async function deliverLocalizedPush(devices: Array<PushDevice & { locale?: string | null }>, messageFor: (locale: NotificationLocale) => FcmMessage): Promise<PushOutcome> {
  const groups = new Map<NotificationLocale, PushDevice[]>();
  for (const device of devices) {
    const locale = parseNotificationLocale(device.locale);
    groups.set(locale, [...(groups.get(locale) ?? []), { token: device.token }]);
  }
  const outcomes = await Promise.all([...groups].map(([locale, group]) => deliverPush(group, messageFor(locale))));
  const sent = outcomes.reduce((total, outcome) => total + outcome.sent, 0);
  return { sent, disable: [...new Set(outcomes.flatMap((outcome) => outcome.disable))], retry: sent === 0 && outcomes.some((outcome) => outcome.retry) };
}
