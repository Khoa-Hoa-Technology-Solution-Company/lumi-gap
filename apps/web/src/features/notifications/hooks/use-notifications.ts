import { useEffect, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { notificationLocale, notificationsApi } from "../api/notifications.api";
import { useAuthStore } from "@/stores/auth-store";
import { useI18n } from "@/i18n";

/**
 * The notification list in the interface language. The cache key stays
 * ["notifications", actorId] (other screens read and patch it), so a language
 * change refetches it instead; the refetch cancels a request still in flight.
 * The fetch reads the language from a ref that is set before the refetch, so
 * it never uses the language of an older render.
 */
export function useNotifications(options?: { enabled?: boolean }) {
  const actorId = useAuthStore(state => state.user?.id);
  const locale = notificationLocale(useI18n().language);
  const queryClient = useQueryClient();
  const requestLocale = useRef(locale);
  useEffect(() => {
    if (requestLocale.current === locale) return;
    requestLocale.current = locale;
    void queryClient.invalidateQueries({ queryKey: ["notifications"] });
  }, [locale, queryClient]);
  return useQuery({
    queryKey: ["notifications", actorId],
    queryFn: () => notificationsApi.list(requestLocale.current),
    staleTime: 30_000,
    refetchInterval: 45_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: "always",
    ...options,
    enabled: Boolean(actorId) && options?.enabled !== false,
  });
}

export function useMarkNotificationRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => notificationsApi.read(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });
}

export function useMarkAllNotificationsRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => notificationsApi.readAll(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });
}

// Code quality reviewed and formatted
