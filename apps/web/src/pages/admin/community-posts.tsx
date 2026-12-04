import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import {
  CalendarClock, CheckCircle2, Clock, ExternalLink, History, ImageIcon, Loader2, Pencil, Play, Plus, Rss, Sparkles, Trash2, X, XCircle, Database,
} from "lucide-react";
import type { CommunityPostRun, CommunityPostRunStatus, CommunityPostSchedule, CommunityPostScheduleInput } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { AdminEmptyPanel, AdminErrorPanel } from "@/features/admin";
import {
  communityPostImageSrc, scheduleToInput, useCommunityPostMutations, useCommunityPostRuns, useCommunityPostSchedules, useCommunityPostTargets,
} from "@/features/admin/api/community-posts.api";
import { useI18n } from "@/i18n";
import { cn } from "@/utils/cn";

const errorMessage = (error: unknown, fallback: string) =>
  (error as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message ?? fallback;

const DAYS = [
  { value: 1, vi: "T2", en: "Mon" }, { value: 2, vi: "T3", en: "Tue" }, { value: 3, vi: "T4", en: "Wed" }, { value: 4, vi: "T5", en: "Thu" },
  { value: 5, vi: "T6", en: "Fri" }, { value: 6, vi: "T7", en: "Sat" }, { value: 0, vi: "CN", en: "Sun" },
];
const TIMEZONES = ["Asia/Ho_Chi_Minh", "Asia/Bangkok", "Asia/Singapore", "Asia/Tokyo", "Europe/London", "Europe/Berlin", "America/New_York", "America/Los_Angeles", "UTC"];

const RUN_STATUS: Record<CommunityPostRunStatus, { vi: string; en: string; tone: string; icon: typeof Clock }> = {
  QUEUED: { vi: "Đang chờ", en: "Queued", tone: "bg-slate-500/10 text-slate-700 dark:text-slate-300", icon: Clock },
  RUNNING: { vi: "Đang viết", en: "Writing", tone: "bg-blue-500/10 text-blue-700 dark:text-blue-300", icon: Loader2 },
  PUBLISHED: { vi: "Đã đăng", en: "Published", tone: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300", icon: CheckCircle2 },
  SKIPPED: { vi: "Bỏ qua", en: "Skipped", tone: "bg-amber-500/10 text-amber-800 dark:text-amber-300", icon: Clock },
  FAILED: { vi: "Lỗi", en: "Failed", tone: "bg-rose-500/10 text-rose-700 dark:text-rose-300", icon: XCircle },
};

function emptyInput(): CommunityPostScheduleInput {
  return {
    name: "", categoryId: "", researchCommunityId: null, times: ["08:00", "20:00"], daysOfWeek: [], timezone: "Asia/Ho_Chi_Minh", topics: [],
    useLumigap: true, rssFeeds: [], generateImage: true, imageModel: null, language: "vi", instructions: null, enabled: true,
  };
}

function RunBadge({ status, isVi }: { status: CommunityPostRunStatus; isVi: boolean }) {
  const style = RUN_STATUS[status];
  const Icon = style.icon;
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold", style.tone)}>
      <Icon className={cn("h-3 w-3", status === "RUNNING" && "animate-spin")} aria-hidden="true" />{isVi ? style.vi : style.en}
    </span>
  );
}

function formatWhen(value: string | null, isVi: boolean): string {
  return value ? new Date(value).toLocaleString(isVi ? "vi-VN" : "en-US", { dateStyle: "medium", timeStyle: "short" }) : "—";
}

/** Editable list of short strings (topics, feeds, times) with an add box. */
function ChipListField({ label, hint, values, onChange, placeholder, inputType = "text", validate, mono = false }: {
  label: string; hint?: string; values: string[]; onChange: (values: string[]) => void; placeholder: string; inputType?: string;
  validate?: (value: string) => string | null; mono?: boolean;
}) {
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  function add() {
    const value = draft.trim();
    if (!value) return;
    const problem = validate?.(value) ?? null;
    if (problem) { setError(problem); return; }
    if (!values.includes(value)) onChange([...values, value]);
    setDraft("");
    setError(null);
  }
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <div className="flex gap-2">
        <Input type={inputType} value={draft} placeholder={placeholder} onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); add(); } }} className={cn(mono && "font-mono text-xs")} />
        <Button type="button" variant="outline" onClick={add} aria-label={`${label}: +`}><Plus className="h-4 w-4" /></Button>
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
      {values.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {values.map((value) => (
            <span key={value} className={cn("inline-flex max-w-full items-center gap-1 rounded-full border bg-muted/40 py-0.5 pl-2.5 pr-1 text-xs", mono && "font-mono")} data-no-i18n>
              <span className="truncate">{value}</span>
              <button type="button" onClick={() => onChange(values.filter((item) => item !== value))} className="rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label={`Remove ${value}`}>
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

function ToggleRow({ title, description, checked, onChange, icon }: { title: string; description: string; checked: boolean; onChange: (value: boolean) => void; icon: ReactNode }) {
  return (
    <div className="flex items-start gap-3 rounded-xl border p-3">
      <span className="mt-0.5 text-primary">{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-foreground">{title}</p>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      <Switch checked={checked} onCheckedChange={onChange} aria-label={title} />
    </div>
  );
}

function ScheduleDialog({ open, onClose, schedule, isVi }: { open: boolean; onClose: () => void; schedule: CommunityPostSchedule | null; isVi: boolean }) {
  const targets = useCommunityPostTargets(open);
  const { save } = useCommunityPostMutations();
  const [form, setForm] = useState<CommunityPostScheduleInput>(() => (schedule ? scheduleToInput(schedule) : emptyInput()));
  const set = <K extends keyof CommunityPostScheduleInput>(key: K, value: CommunityPostScheduleInput[K]) => setForm((current) => ({ ...current, [key]: value }));
  const community = targets.data?.communities.find((item) => item.id === form.researchCommunityId);

  async function submit(event: FormEvent) {
    event.preventDefault();
    try {
      await save.mutateAsync({ id: schedule?.id, input: { ...form, instructions: form.instructions?.trim() || null } });
      toast.success(isVi ? "Đã lưu lịch đăng bài" : "Schedule saved");
      onClose();
    } catch (error) {
      toast.error(errorMessage(error, isVi ? "Không lưu được lịch." : "Could not save the schedule."));
    }
  }

  const selectClass = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring";
  return (
    <Dialog open={open} onOpenChange={(value) => { if (!value) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{schedule ? (isVi ? "Sửa lịch đăng bài" : "Edit schedule") : (isVi ? "Tạo lịch đăng bài AI" : "New AI post schedule")}</DialogTitle>
          <DialogDescription>
            {isVi
              ? "Đến mỗi khung giờ, AI tổng hợp tin mới, tạo ảnh minh họa và đăng bài vào cộng đồng dưới tên bạn."
              : "At each slot, AI compiles fresh news, creates an illustration and posts it to the community as you."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-5">
          <div className="space-y-1.5">
            <Label htmlFor="cp-name">{isVi ? "Tên lịch" : "Schedule name"}</Label>
            <Input id="cp-name" value={form.name} onChange={(event) => set("name", event.target.value)} placeholder={isVi ? "Bản tin RAG buổi sáng" : "Morning RAG digest"} required minLength={3} maxLength={120} />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="cp-category">{isVi ? "Chuyên mục diễn đàn" : "Forum category"}</Label>
              <select id="cp-category" className={selectClass} value={form.categoryId} onChange={(event) => set("categoryId", event.target.value)} required>
                <option value="">{isVi ? "Chọn chuyên mục…" : "Choose a category…"}</option>
                {targets.data?.categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cp-community">{isVi ? "Cộng đồng nghiên cứu (tùy chọn)" : "Research community (optional)"}</Label>
              <select id="cp-community" className={selectClass} value={form.researchCommunityId ?? ""} onChange={(event) => set("researchCommunityId", event.target.value || null)}>
                <option value="">{isVi ? "Không gắn cộng đồng" : "No community"}</option>
                {targets.data?.communities.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </div>
          </div>

          <section className="space-y-3 rounded-xl border bg-muted/20 p-4">
            <p className="flex items-center gap-2 text-sm font-semibold text-foreground"><CalendarClock className="h-4 w-4 text-primary" />{isVi ? "Khung giờ đăng" : "Posting slots"}</p>
            <ChipListField label={isVi ? "Giờ đăng (24h)" : "Times (24h)"} values={form.times} onChange={(values) => set("times", [...values].sort())}
              placeholder="08:00" inputType="time" mono
              validate={(value) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? null : (isVi ? "Dùng định dạng HH:mm" : "Use HH:mm"))} />
            <div className="space-y-1.5">
              <Label>{isVi ? "Ngày trong tuần" : "Days of week"}</Label>
              <div className="flex flex-wrap gap-1.5">
                {DAYS.map((day) => {
                  const active = form.daysOfWeek.includes(day.value);
                  return (
                    <button key={day.value} type="button" aria-pressed={active}
                      onClick={() => set("daysOfWeek", active ? form.daysOfWeek.filter((item) => item !== day.value) : [...form.daysOfWeek, day.value])}
                      className={cn("h-9 min-w-11 rounded-lg border px-2.5 text-xs font-semibold transition", active ? "border-primary bg-primary text-primary-foreground" : "bg-background text-muted-foreground hover:border-primary/50")}>
                      {isVi ? day.vi : day.en}
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-muted-foreground">{isVi ? "Không chọn ngày nào nghĩa là đăng mỗi ngày." : "No day selected means every day."}</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cp-tz">{isVi ? "Múi giờ" : "Time zone"}</Label>
              <select id="cp-tz" className={selectClass} value={form.timezone} onChange={(event) => set("timezone", event.target.value)}>
                {[...new Set([form.timezone, ...TIMEZONES])].map((zone) => <option key={zone} value={zone}>{zone}</option>)}
              </select>
            </div>
          </section>

          <section className="space-y-3">
            <p className="text-sm font-semibold text-foreground">{isVi ? "Nguồn tin" : "Sources"}</p>
            <ChipListField label={isVi ? "Chủ đề" : "Topics"} values={form.topics} onChange={(values) => set("topics", values)}
              placeholder={isVi ? "vd. retrieval augmented generation" : "e.g. retrieval augmented generation"}
              hint={community && !form.topics.length
                ? `${isVi ? "Để trống sẽ dùng chủ đề của cộng đồng" : "Empty uses the community's topics"}: ${community.topics.slice(0, 5).join(", ") || "—"}`
                : (isVi ? "AI chỉ lấy bài báo, khoảng trống và tin liên quan các chủ đề này." : "AI only picks papers, gaps and news about these topics.")} />
            <ToggleRow icon={<Database className="h-4 w-4" />} checked={form.useLumigap} onChange={(value) => set("useLumigap", value)}
              title={isVi ? "Dữ liệu LumiGap" : "LumiGap data"}
              description={isVi ? "Bài báo mới đồng bộ và khoảng trống nghiên cứu mới theo chủ đề (3 tuần gần nhất)." : "Newly synced papers and new research gaps on these topics (last 3 weeks)."} />
            <ChipListField label={isVi ? "RSS feed (HTTPS)" : "RSS feeds (HTTPS)"} values={form.rssFeeds} onChange={(values) => set("rssFeeds", values)} mono
              placeholder="https://export.arxiv.org/rss/cs.CL"
              hint={isVi ? "Tin trong 3 ngày gần nhất, tối đa 10 feed. Tin đã đăng sẽ không lặp lại." : "Items from the last 3 days, up to 10 feeds. Posted items are not repeated."}
              validate={(value) => { try { return new URL(value).protocol === "https:" ? null : (isVi ? "Chỉ hỗ trợ HTTPS" : "HTTPS only"); } catch { return isVi ? "URL không hợp lệ" : "Invalid URL"; } }} />
          </section>

          <section className="space-y-3">
            <p className="text-sm font-semibold text-foreground">{isVi ? "Nội dung" : "Content"}</p>
            <ToggleRow icon={<ImageIcon className="h-4 w-4" />} checked={form.generateImage} onChange={(value) => set("generateImage", value)}
              title={isVi ? "AI tạo ảnh minh họa" : "AI illustration"}
              description={isVi ? "Dùng chung kết nối AI với Agent. Nếu tạo ảnh lỗi, bài vẫn được đăng không kèm ảnh." : "Uses the same AI connection as the agent. If it fails, the post is published without an image."} />
            {form.generateImage && (
              <div className="space-y-1.5">
                <Label htmlFor="cp-image-model">{isVi ? "Model ảnh (tùy chọn)" : "Image model (optional)"}</Label>
                <Input id="cp-image-model" className="font-mono" value={form.imageModel ?? ""} maxLength={120} placeholder="gpt-image-1"
                  onChange={(event) => set("imageModel", event.target.value.trim() || null)} />
                <p className="text-xs text-muted-foreground">
                  {isVi ? "Để trống sẽ dùng AI_IMAGE_MODEL (kết nối OpenAI-compatible) hoặc GEMINI_IMAGE_MODEL (kết nối Gemini)." : "Empty uses AI_IMAGE_MODEL (OpenAI-compatible connection) or GEMINI_IMAGE_MODEL (Gemini connection)."}
                </p>
              </div>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="cp-lang">{isVi ? "Ngôn ngữ bài viết" : "Post language"}</Label>
                <select id="cp-lang" className={selectClass} value={form.language} onChange={(event) => set("language", event.target.value as "vi" | "en")}>
                  <option value="vi">Tiếng Việt</option>
                  <option value="en">English</option>
                </select>
              </div>
              <div className="flex items-end">
                <ToggleRow icon={<Play className="h-4 w-4" />} checked={form.enabled} onChange={(value) => set("enabled", value)}
                  title={isVi ? "Bật lịch" : "Enabled"} description={isVi ? "Tắt để tạm dừng." : "Turn off to pause."} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cp-notes">{isVi ? "Ghi chú cho AI (giọng văn, trọng tâm)" : "Notes for the AI (tone, focus)"}</Label>
              <textarea id="cp-notes" value={form.instructions ?? ""} onChange={(event) => set("instructions", event.target.value)} maxLength={1000} rows={3}
                placeholder={isVi ? "vd. Viết thân thiện cho sinh viên, ưu tiên kết quả có thể áp dụng." : "e.g. Friendly for students, favour practical results."}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring" />
            </div>
          </section>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>{isVi ? "Hủy" : "Cancel"}</Button>
            <Button type="submit" disabled={save.isPending || !form.categoryId || !form.times.length}>
              {save.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}{isVi ? "Lưu lịch" : "Save schedule"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RunRow({ run, isVi }: { run: CommunityPostRun; isVi: boolean }) {
  return (
    <li className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
      {run.imageUrl ? (
        <img src={communityPostImageSrc(run.imageUrl)} alt="" loading="lazy" className="h-14 w-20 shrink-0 rounded-lg border object-cover" />
      ) : (
        <span className="flex h-14 w-20 shrink-0 items-center justify-center rounded-lg border bg-muted/40 text-muted-foreground"><ImageIcon className="h-4 w-4" /></span>
      )}
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <RunBadge status={run.status} isVi={isVi} />
          <span className="text-[11px] text-muted-foreground">{formatWhen(run.createdAt, isVi)} · {run.trigger === "MANUAL" ? (isVi ? "chạy tay" : "manual") : (isVi ? "theo lịch" : "scheduled")}</span>
          {run.sourceCount > 0 && <span className="text-[11px] text-muted-foreground">· {run.sourceCount} {isVi ? "nguồn" : "sources"}</span>}
        </div>
        {run.title && (run.postPath
          ? <Link to={run.postPath} className="inline-flex items-center gap-1 text-sm font-medium text-foreground hover:text-primary" data-no-i18n>{run.title}<ExternalLink className="h-3 w-3" /></Link>
          : <p className="text-sm font-medium text-foreground" data-no-i18n>{run.title}</p>)}
        {run.message && <p className="text-xs text-muted-foreground" data-no-i18n>{run.message}</p>}
      </div>
    </li>
  );
}

function RunsDialog({ schedule, onClose, isVi }: { schedule: CommunityPostSchedule | null; onClose: () => void; isVi: boolean }) {
  const runs = useCommunityPostRuns(schedule?.id ?? null);
  return (
    <Dialog open={Boolean(schedule)} onOpenChange={(value) => { if (!value) onClose(); }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{isVi ? "Lịch sử đăng bài" : "Posting history"}</DialogTitle>
          <DialogDescription data-no-i18n>{schedule?.name}</DialogDescription>
        </DialogHeader>
        {runs.isLoading ? (
          <div className="space-y-2">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}</div>
        ) : runs.data?.length ? (
          <ul className="divide-y">{runs.data.map((run) => <RunRow key={run.id} run={run} isVi={isVi} />)}</ul>
        ) : (
          <p className="py-6 text-center text-sm text-muted-foreground">{isVi ? "Chưa có lần chạy nào." : "No runs yet."}</p>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ScheduleCard({ schedule, isVi, onEdit, onHistory, onDelete }: {
  schedule: CommunityPostSchedule; isVi: boolean; onEdit: () => void; onHistory: () => void; onDelete: () => void;
}) {
  const { toggle, runNow } = useCommunityPostMutations();
  const days = schedule.daysOfWeek.length
    ? DAYS.filter((day) => schedule.daysOfWeek.includes(day.value)).map((day) => (isVi ? day.vi : day.en)).join(", ")
    : (isVi ? "Mỗi ngày" : "Every day");
  const busy = schedule.lastRun && ["QUEUED", "RUNNING"].includes(schedule.lastRun.status);
  async function run() {
    try {
      await runNow.mutateAsync(schedule.id);
      toast.success(isVi ? "Đã xếp lịch viết bài ngay. Bài sẽ xuất hiện sau khoảng 1 phút." : "Queued. The post should appear in about a minute.");
    } catch (error) {
      toast.error(errorMessage(error, isVi ? "Không chạy được lịch." : "Could not run the schedule."));
    }
  }
  return (
    <article className={cn("rounded-2xl border bg-[hsl(var(--content-bg))] p-4 shadow-glass transition", !schedule.enabled && "opacity-70")}>
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 via-indigo-500 to-violet-500 text-white shadow-sm"><Sparkles className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-semibold text-foreground" data-no-i18n>{schedule.name}</h3>
          <p className="truncate text-xs text-muted-foreground" data-no-i18n>
            {schedule.categoryName ?? "—"}{schedule.researchCommunityName ? ` · ${schedule.researchCommunityName}` : ""}
          </p>
        </div>
        <Switch checked={schedule.enabled} pending={toggle.isPending} aria-label={isVi ? "Bật lịch" : "Enabled"}
          onCheckedChange={(enabled) => toggle.mutate({ schedule, enabled }, { onError: (error) => toast.error(errorMessage(error, isVi ? "Không cập nhật được." : "Could not update.")) })} />
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        {schedule.times.map((time) => <span key={time} className="rounded-md bg-primary/10 px-2 py-0.5 font-mono text-xs font-semibold text-primary">{time}</span>)}
        <span className="text-xs text-muted-foreground">{days} · {schedule.timezone}</span>
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
        {schedule.useLumigap && <span className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-muted-foreground"><Database className="h-3 w-3" />LumiGap</span>}
        {schedule.rssFeeds.length > 0 && <span className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-muted-foreground"><Rss className="h-3 w-3" />{schedule.rssFeeds.length} RSS</span>}
        {schedule.generateImage && <span className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-muted-foreground"><ImageIcon className="h-3 w-3" />{isVi ? "Ảnh AI" : "AI image"}</span>}
        {schedule.topics.slice(0, 3).map((topic) => <span key={topic} className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground" data-no-i18n>{topic}</span>)}
        {schedule.topics.length > 3 && <span className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground">+{schedule.topics.length - 3}</span>}
      </div>

      <div className="mt-3 grid gap-2 rounded-xl bg-muted/30 p-3 text-xs sm:grid-cols-2">
        <div>
          <p className="text-[11px] text-muted-foreground">{isVi ? "Lần đăng tiếp theo" : "Next post"}</p>
          <p className="font-medium text-foreground">{schedule.enabled ? formatWhen(schedule.nextRunAt, isVi) : (isVi ? "Đang tạm dừng" : "Paused")}</p>
        </div>
        <div className="min-w-0">
          <p className="text-[11px] text-muted-foreground">{isVi ? "Lần gần nhất" : "Last run"}</p>
          {schedule.lastRun ? (
            <div className="flex min-w-0 items-center gap-1.5">
              <RunBadge status={schedule.lastRun.status} isVi={isVi} />
              {schedule.lastRun.postPath
                ? <Link to={schedule.lastRun.postPath} className="truncate font-medium text-primary hover:underline" data-no-i18n>{schedule.lastRun.title}</Link>
                : <span className="truncate text-muted-foreground" data-no-i18n>{schedule.lastRun.message ?? ""}</span>}
            </div>
          ) : <p className="text-muted-foreground">—</p>}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap justify-end gap-1.5">
        <Button size="sm" variant="ghost" className="h-8" onClick={onHistory}><History className="mr-1.5 h-3.5 w-3.5" />{isVi ? "Lịch sử" : "History"}</Button>
        <Button size="sm" variant="ghost" className="h-8" onClick={onEdit}><Pencil className="mr-1.5 h-3.5 w-3.5" />{isVi ? "Sửa" : "Edit"}</Button>
        <Button size="sm" variant="ghost" className="h-8 text-destructive hover:text-destructive" onClick={onDelete}><Trash2 className="mr-1.5 h-3.5 w-3.5" />{isVi ? "Xóa" : "Delete"}</Button>
        <Button size="sm" className="h-8" onClick={() => void run()} disabled={runNow.isPending || Boolean(busy)}>
          {runNow.isPending || busy ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Play className="mr-1.5 h-3.5 w-3.5" />}{isVi ? "Đăng ngay" : "Post now"}
        </Button>
      </div>
    </article>
  );
}

export function AdminCommunityPostsPage() {
  const { language } = useI18n();
  const isVi = language === "vi";
  const schedules = useCommunityPostSchedules();
  const { remove } = useCommunityPostMutations();
  const [editing, setEditing] = useState<CommunityPostSchedule | null | undefined>(undefined);
  const [history, setHistory] = useState<CommunityPostSchedule | null>(null);
  const [deleting, setDeleting] = useState<CommunityPostSchedule | null>(null);
  const stats = useMemo(() => {
    const list = schedules.data ?? [];
    const next = list.filter((item) => item.enabled && item.nextRunAt).map((item) => item.nextRunAt!).sort()[0] ?? null;
    return { total: list.length, active: list.filter((item) => item.enabled).length, next };
  }, [schedules.data]);

  async function confirmDelete() {
    if (!deleting) return;
    try {
      await remove.mutateAsync(deleting.id);
      toast.success(isVi ? "Đã xóa lịch" : "Schedule deleted");
      setDeleting(null);
    } catch (error) {
      toast.error(errorMessage(error, isVi ? "Không xóa được lịch." : "Could not delete the schedule."));
    }
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">{isVi ? "Lịch đăng bài AI" : "Scheduled AI posts"}</h1>
          <p className="mt-1 max-w-2xl text-xs text-muted-foreground">
            {isVi
              ? "AI tự tổng hợp bài báo mới, khoảng trống nghiên cứu và tin RSS theo chủ đề, tạo ảnh minh họa rồi đăng vào cộng đồng vào các khung giờ bạn chọn."
              : "AI compiles new papers, research gaps and RSS news on your topics, creates an illustration and posts to the community at the times you choose."}
          </p>
        </div>
        <Button onClick={() => setEditing(null)} className="self-start sm:self-auto"><Plus className="mr-1.5 h-4 w-4" />{isVi ? "Tạo lịch mới" : "New schedule"}</Button>
      </header>

      <section className="grid grid-cols-3 gap-3">
        {[
          { label: isVi ? "Lịch" : "Schedules", value: String(stats.total) },
          { label: isVi ? "Đang bật" : "Active", value: String(stats.active) },
          { label: isVi ? "Bài tiếp theo" : "Next post", value: formatWhen(stats.next, isVi) },
        ].map((item) => (
          <div key={item.label} className="rounded-xl border bg-[hsl(var(--content-bg))] p-3.5 shadow-glass">
            <p className="text-[11px] font-medium text-muted-foreground">{item.label}</p>
            <p className="mt-0.5 truncate text-lg font-bold tabular-nums text-foreground">{schedules.isLoading ? <Skeleton className="h-6 w-16" /> : item.value}</p>
          </div>
        ))}
      </section>

      {schedules.isError && !schedules.data ? (
        <AdminErrorPanel title={isVi ? "Không tải được lịch đăng bài" : "Could not load schedules"}
          message={errorMessage(schedules.error, isVi ? "Thử lại sau." : "Try again later.")} onRetry={() => void schedules.refetch()} retrying={schedules.isFetching} />
      ) : schedules.isLoading ? (
        <div className="grid gap-4 lg:grid-cols-2">{Array.from({ length: 2 }).map((_, i) => <Skeleton key={i} className="h-56 w-full rounded-2xl" />)}</div>
      ) : schedules.data?.length ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {schedules.data.map((schedule) => (
            <ScheduleCard key={schedule.id} schedule={schedule} isVi={isVi}
              onEdit={() => setEditing(schedule)} onHistory={() => setHistory(schedule)} onDelete={() => setDeleting(schedule)} />
          ))}
        </div>
      ) : (
        <AdminEmptyPanel title={isVi ? "Chưa có lịch đăng bài nào" : "No schedules yet"}
          description={isVi ? "Tạo lịch đầu tiên để AI tự đăng bản tin nghiên cứu vào cộng đồng." : "Create the first schedule so AI posts research news to the community."}
          action={<Button size="sm" onClick={() => setEditing(null)}><Plus className="mr-1.5 h-4 w-4" />{isVi ? "Tạo lịch mới" : "New schedule"}</Button>} />
      )}

      <p className="text-[11px] text-muted-foreground">
        {isVi
          ? "Cần chạy worker community-summary. Bài viết và ảnh dùng kết nối AI của Agent (nếu chưa có thì dùng AI nền tảng). Khung giờ trễ quá 30 phút (worker tắt) sẽ được bỏ qua."
          : "Requires the community-summary worker. Posts and images use the agent's AI connection (else the platform AI). Slots more than 30 minutes late (worker down) are skipped."}
      </p>

      {editing !== undefined && <ScheduleDialog open onClose={() => setEditing(undefined)} schedule={editing} isVi={isVi} />}
      <RunsDialog schedule={history} onClose={() => setHistory(null)} isVi={isVi} />
      <Dialog open={Boolean(deleting)} onOpenChange={(value) => { if (!value) setDeleting(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{isVi ? "Xóa lịch đăng bài?" : "Delete schedule?"}</DialogTitle>
            <DialogDescription>
              {isVi ? "Lịch và lịch sử chạy sẽ bị xóa. Các bài đã đăng vẫn giữ nguyên trên diễn đàn." : "The schedule and its run history are deleted. Published posts stay on the forum."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleting(null)}>{isVi ? "Hủy" : "Cancel"}</Button>
            <Button variant="destructive" onClick={() => void confirmDelete()} disabled={remove.isPending}>{isVi ? "Xóa" : "Delete"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
