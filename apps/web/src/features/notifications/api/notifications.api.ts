import { api } from "@/services/api-client";
import { API_ROUTES } from "@/constants";
import type { NotificationItem } from "@trend/shared-types";

/** The server writes notifications in English or Vietnamese; every other interface language reads English. */
export type NotificationLocale = "en" | "vi";
export function notificationLocale(language: string): NotificationLocale {
  return language === "vi" ? "vi" : "en";
}

export const notificationsApi = {
  async list(locale: NotificationLocale = "en"): Promise<NotificationItem[]> {
    const res = await api.get(API_ROUTES.notifications.list, { params: { locale } });
    return res.data.data;
  },

  async read(id: string): Promise<void> {
    await api.patch(API_ROUTES.notifications.read(id));
  },

  async readAll(): Promise<void> {
    await api.post(API_ROUTES.notifications.readAll);
  },
};

// Code quality reviewed and formatted
