import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { FileText, Bell, CheckCircle2, AlertCircle } from "lucide-react";
import { useNotifications, useMarkNotificationRead, useMarkAllNotificationsRead } from "@/features/notifications";
import { getNotificationDestination } from "@/features/notifications/utils/notification-destination";
import type { NotificationItem } from "@trend/shared-types";
import { useAuthStore } from "@/stores/auth-store";
import { toast } from "sonner";
import { isAdminSystemRole } from "@trend/shared-types";
import { mentorWorkspaceDestination } from "@/features/projects/utils/mentor-workspace-navigation";
import { useI18n } from "@/i18n";
import { InlineLoader, SectionErrorState, SkeletonList } from "@/components/loading";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";
import { Panel } from "@/components/ui/panel";
import { Pill } from "@/components/ui/pill";
import { cn } from "@/utils/cn";

function formatTime(dateStr: string, language: string) {
  try {
    const d = new Date(dateStr);
    const now = new Date();
    const diffMs = now.getTime() - d.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const isVi = language === "vi";
    if (diffMins < 1) return isVi ? "Vừa xong" : "Just now";
    if (diffMins < 60) return isVi ? `${diffMins} phút trước` : `${diffMins}m ago`;
    const diffHrs = Math.floor(diffMins / 60);
    if (diffHrs < 24) return isVi ? `${diffHrs} giờ trước` : `${diffHrs}h ago`;
    const diffDays = Math.floor(diffHrs / 24);
    if (diffDays < 7) return isVi ? `${diffDays} ngày trước` : `${diffDays}d ago`;
    return d.toLocaleDateString(language);
  } catch {
    return "";
  }
}

export function NotificationsPage({ embedded = false }: { embedded?: boolean }) {
  const Container = embedded ? "section" : "main";
  const { t, language } = useI18n();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const isAdmin = isAdminSystemRole(user?.systemRole);

  const { data: notifications, isLoading, isFetching, isError, error, refetch } = useNotifications();
  const markReadMutation = useMarkNotificationRead();
  const markAllReadMutation = useMarkAllNotificationsRead();

  const [activeTab, setActiveTab] = useState<"all" | "papers" | "system">("all");

  const handleMarkAllRead = async () => {
    try {
      await markAllReadMutation.mutateAsync();
      toast.success(language === "vi" ? "Đã đánh dấu tất cả là đã đọc." : "Marked all as read.");
    } catch {
      toast.error(language === "vi" ? "Không thể đánh dấu đã đọc." : "Failed to mark as read.");
    }
  };

  const handleNotificationClick = (notification: NotificationItem) => {
    if (!notification.isRead && notification.type !== "SCREENING_DISCUSSION_MESSAGE") markReadMutation.mutate(notification.id);
    if (notification.type.startsWith("LECTURER_VERIFICATION_")) {
      void queryClient.invalidateQueries({ queryKey: ["current-user"] });
      void queryClient.invalidateQueries({ queryKey: ["academic-profile", "me"] });
      void queryClient.invalidateQueries({ queryKey: ["academic-profile", "verification-status"] });
    }
    const destination = getNotificationDestination(notification, isAdmin);
    if (destination) navigate(embedded ? mentorWorkspaceDestination(destination) : destination);
  };

  // Filter notifications
  const allItems = notifications || [];
  const filteredItems = allItems.filter((item) => {
    if (activeTab === "all") return true;
    if (activeTab === "papers") return item.type.startsWith("submission");
    if (activeTab === "system") return !item.type.startsWith("submission");
    return true;
  });

  const unreadCount = allItems.filter((n) => !n.isRead).length;
  const paperAlertsCount = allItems.filter((n) => n.type.startsWith("submission") && !n.isRead).length;
  const systemCount = allItems.filter((n) => !n.type.startsWith("submission") && !n.isRead).length;

  const filters = [
    { value: "all", label: t("All"), icon: <Bell />, count: unreadCount },
    { value: "papers", label: t("Paper Alerts"), icon: <FileText />, count: paperAlertsCount },
    { value: "system", label: t("System"), icon: <Bell />, count: systemCount },
  ] as const;

  return (
    <Container className={embedded ? "mentor-embedded-notifications" : "pb-12"}>
      {embedded ? null : <PageHeader title="Notifications" eyebrow="Inbox" description="We will notify you here about updates." />}
      <div className="flex flex-col gap-5">
        <aside className="mentor-notification-filters">
          <nav aria-label={t("Notifications")} className="flex flex-wrap gap-2">
            {filters.map((filter) => (
              <Pill key={filter.value} active={activeTab === filter.value} icon={filter.icon} count={filter.count > 0 ? filter.count : undefined} onClick={() => setActiveTab(filter.value)}>
                {filter.label}
              </Pill>
            ))}
          </nav>
        </aside>

        <div className="min-w-0 flex-1">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <h2 className="font-display text-lg font-semibold tracking-[-0.02em] text-foreground">{t("Recent Activity")}</h2>
              {isFetching && !isLoading ? <InlineLoader label={t("loading.refreshing")} /> : null}
            </div>
            {unreadCount > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                loading={markAllReadMutation.isPending}
                onClick={handleMarkAllRead}
                className="h-8 text-xs font-medium text-primary"
              >
                {t("Mark all as read")}
              </Button>
            )}
          </div>

          {isLoading ? (
            <div role="status" aria-busy="true" aria-label={t("loading.notifications")}>
              <SkeletonList items={5} showAvatar />
            </div>
          ) : isError ? (
            <SectionErrorState error={error} onRetry={() => void refetch()} retrying={isFetching} />
          ) : filteredItems.length === 0 ? (
            <Panel className="py-16 text-center shadow-none">
              <Bell className="mx-auto mb-4 size-10 text-muted-foreground/50" />
              <p className="font-medium text-foreground-2">{t("No notifications found.")}</p>
              <p className="mt-1 text-sm text-muted-foreground">{t("We will notify you here about updates.")}</p>
            </Panel>
          ) : (
            <Panel className="overflow-hidden">
              <ul className="divide-y divide-border">
                {filteredItems.map((item) => {
                  const isApproved = item.type === "submission_approved";
                  const isRejected = item.type === "submission_rejected";

                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => handleNotificationClick(item)}
                        className={cn(
                          "relative w-full cursor-pointer px-4 py-3.5 text-left transition-colors duration-fast hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/50 sm:px-5",
                          !item.isRead && "bg-primary-soft/50",
                        )}
                      >
                        <div className="flex gap-3.5">
                          <div
                            className={cn(
                              "flex size-8 shrink-0 items-center justify-center rounded-md [&_svg]:size-4",
                              isApproved ? "bg-sage-soft text-success" : isRejected ? "bg-destructive/10 text-destructive" : "bg-primary-soft text-primary",
                            )}
                          >
                            {isApproved ? <CheckCircle2 /> : isRejected ? <AlertCircle /> : <FileText />}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="mb-0.5 flex items-center gap-2">
                              <span className="font-display text-[15px] font-semibold tracking-[-0.01em] text-foreground">{item.title}</span>
                              {!item.isRead && <span className="size-2 shrink-0 rounded-full bg-primary" />}
                            </div>
                            <p className="mb-1.5 text-[14px] leading-relaxed text-foreground-2">{item.message}</p>
                            <div className="font-mono text-[11px] text-muted-foreground">{formatTime(item.createdAt, language)}</div>
                          </div>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </Panel>
          )}
        </div>
      </div>
    </Container>
  );
}

