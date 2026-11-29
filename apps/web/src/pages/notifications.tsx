import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Settings, FileText, Bell, CheckCircle2, AlertCircle, Sparkles } from "lucide-react";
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

  return (
    <Container className={embedded ? "mentor-embedded-notifications" : "container py-8 max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8"}>
      <div className="flex flex-col md:flex-row gap-8">
        
        {/* Left Sidebar */}
        <aside className={embedded ? "mentor-notification-filters" : "w-full md:w-64 shrink-0 flex flex-col justify-between h-[calc(100vh-8rem)] sticky top-24"}>
          <div>
            <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight mb-6 px-4">
              {t("Notifications")}
            </h1>
            
            <nav className="space-y-1">
              <button
                onClick={() => setActiveTab("all")}
                className={`w-full flex items-center justify-between px-4 py-2.5 rounded-lg text-sm transition-colors ${
                  activeTab === "all"
                    ? "bg-primary text-primary-foreground font-bold"
                    : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-primary/90 font-medium"
                }`}
              >
                <div className="flex items-center gap-3">
                  <Bell className="w-4 h-4 shrink-0" />
                  {t("All")}
                </div>
                {unreadCount > 0 && (
                  <div className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    activeTab === "all" ? "bg-white/20 text-white" : "bg-red-500 text-white"
                  }`}>
                    {unreadCount}
                  </div>
                )}
              </button>
              
              <button
                onClick={() => setActiveTab("papers")}
                className={`w-full flex items-center justify-between px-4 py-2.5 rounded-lg text-sm transition-colors ${
                  activeTab === "papers"
                    ? "bg-primary text-primary-foreground font-bold"
                    : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-primary/90 font-medium"
                }`}
              >
                <div className="flex items-center gap-3">
                  <FileText className="w-4 h-4 shrink-0" />
                  {t("Paper Alerts")}
                </div>
                {paperAlertsCount > 0 && (
                  <div className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    activeTab === "papers" ? "bg-white/20 text-white" : "bg-red-500 text-white"
                  }`}>
                    {paperAlertsCount}
                  </div>
                )}
              </button>
              
              <button
                onClick={() => setActiveTab("system")}
                className={`w-full flex items-center justify-between px-4 py-2.5 rounded-lg text-sm transition-colors ${
                  activeTab === "system"
                    ? "bg-primary text-primary-foreground font-bold"
                    : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-primary/90 font-medium"
                }`}
              >
                <div className="flex items-center gap-3">
                  <Sparkles className="w-4 h-4 shrink-0" />
                  {t("System")}
                </div>
                {systemCount > 0 && (
                  <div className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    activeTab === "system" ? "bg-white/20 text-white" : "bg-red-500 text-white"
                  }`}>
                    {systemCount}
                  </div>
                )}
              </button>
            </nav>
          </div>
          
          <div className="mt-8">
            <div className="flex items-center gap-3 px-4 py-2.5 text-slate-400 font-medium text-xs">
              <Settings className="w-4 h-4 shrink-0" /> Notification settings enabled
            </div>
          </div>
        </aside>

        {/* Main Content */}
        <div className="flex-1 min-w-0">
          
          <div className="flex items-center justify-between gap-3 mb-6">
            <div className="flex items-center gap-3">
              <h2 className="text-xl font-bold text-slate-900 dark:text-white">{t("Recent Activity")}</h2>
              {isFetching && !isLoading ? <InlineLoader label={t("loading.refreshing")} /> : null}
            </div>
            {unreadCount > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                loading={markAllReadMutation.isPending}
                onClick={handleMarkAllRead}
                className="h-8 text-xs font-semibold text-primary dark:text-primary"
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
            <div className="text-center py-16 bg-[hsl(var(--content-bg))] border border-[hsl(var(--glass-border))] dark:border-white/10 rounded-xl shadow-glass">
              <Bell className="w-12 h-12 text-slate-300 dark:text-zinc-700 mx-auto mb-4" />
              <p className="text-slate-500 dark:text-slate-400 font-medium">No notifications found.</p>
              <p className="text-sm text-slate-400 dark:text-zinc-500 mt-1">We will notify you here about updates.</p>
            </div>
          ) : (
            <div className="space-y-4">
              {filteredItems.map((item) => {
                const isApproved = item.type === "submission_approved";
                const isRejected = item.type === "submission_rejected";

                return (
                  <button
                    type="button"
                    key={item.id}
                    onClick={() => handleNotificationClick(item)}
                    className={`w-full text-left border rounded-xl p-5 relative cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring hover:border-slate-300 dark:hover:border-zinc-700 ${
                      item.isRead
                        ? "bg-white dark:bg-[#121212] border-slate-200 dark:border-slate-800"
                        : "bg-[#f0f4ff] dark:bg-primary/20 border-primary/30 dark:border-primary/30"
                    }`}
                  >
                    <div className="flex gap-4">
                      <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 shadow-sm border ${
                        isApproved
                          ? "bg-emerald-50 dark:bg-emerald-950/20 text-emerald-600 border-emerald-100 dark:border-emerald-900/30"
                          : isRejected
                          ? "bg-red-50 dark:bg-red-950/20 text-red-600 border-red-100 dark:border-red-900/30"
                          : "bg-blue-50 dark:bg-blue-950/20 text-blue-600 border-blue-100 dark:border-blue-900/30"
                      }`}>
                        {isApproved ? (
                          <CheckCircle2 className="w-4 h-4" />
                        ) : isRejected ? (
                          <AlertCircle className="w-4 h-4" />
                        ) : (
                          <FileText className="w-4 h-4" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0 pt-0.5">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="font-semibold text-[15px] text-slate-900 dark:text-white">
                            {item.title}
                          </span>
                          {!item.isRead && (
                            <span className="w-2 h-2 rounded-full bg-blue-600 shrink-0"></span>
                          )}
                        </div>
                        <p className="text-[14px] text-slate-600 dark:text-slate-300 mb-2 leading-relaxed">
                          {item.message}
                        </p>
                        <div className="text-[11px] font-medium text-slate-400">
                          {formatTime(item.createdAt, language)}
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </Container>
  );
}

// Code quality reviewed and formatted
