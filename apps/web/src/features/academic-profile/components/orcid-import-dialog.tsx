import { useEffect, useState } from "react";
import type {
  AcademicIdentityVisibility,
  OrcidImportPreviewResponse,
} from "@trend/shared-types";
import {
  AlertCircle,
  BookOpen,
  BriefcaseBusiness,
  CheckCircle2,
  ExternalLink,
  Globe,
  GraduationCap,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/i18n";
import { useConfirmOrcidImport, useOrcidImportPreview } from "../hooks/use-academic-profile";

interface OrcidImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultVisibility?: AcademicIdentityVisibility;
}

const reconciliationLabel = (
  status: OrcidImportPreviewResponse["works"][number]["reconciliationStatus"],
  isVi: boolean,
) => {
  switch (status) {
    case "MATCHED_LUMIGAP_PAPER":
      return isVi ? "Khớp kho LumiGap" : "Matched in LumiGap";
    case "MATCHED_OPENALEX":
      return isVi ? "Khớp OpenAlex" : "Matched via OpenAlex";
    case "CONFLICTING_METADATA":
      return isVi ? "Cần kiểm tra siêu dữ liệu" : "Metadata conflict";
    default:
      return isVi ? "Công trình từ ORCID" : "From ORCID";
  }
};

export function OrcidImportDialog({
  open,
  onOpenChange,
  defaultVisibility = "PRIVATE",
}: OrcidImportDialogProps) {
  const { language, t } = useI18n();
  const isVi = language === "vi";
  const previewQuery = useOrcidImportPreview(open);
  const confirmImport = useConfirmOrcidImport();

  const [bioMode, setBioMode] = useState<"SKIP" | "KEEP_EXISTING" | "REPLACE">("SKIP");
  const [selectedWorks, setSelectedWorks] = useState<Set<string>>(new Set());
  const [selectedEdus, setSelectedEdus] = useState<Set<string>>(new Set());
  const [selectedEmps, setSelectedEmps] = useState<Set<string>>(new Set());
  const [selectedKeywords, setSelectedKeywords] = useState<Set<string>>(new Set());
  const [selectedWebsites, setSelectedWebsites] = useState<Set<string>>(new Set());
  const [addToFeatured, setAddToFeatured] = useState(true);
  const [visibility, setVisibility] = useState<AcademicIdentityVisibility>(defaultVisibility);

  const preview = previewQuery.data;

  useEffect(() => {
    if (!preview) return;
    setBioMode(
      preview.biography.available && !preview.biography.hasExistingProfileBiography
        ? "KEEP_EXISTING"
        : "SKIP",
    );
    setSelectedWorks(
      new Set(preview.works.filter((w) => !w.previouslyRemovedByUser).map((w) => w.sourceKey)),
    );
    setSelectedEdus(
      new Set(preview.educations.filter((e) => !e.previouslyRemovedByUser).map((e) => e.sourceKey)),
    );
    setSelectedEmps(
      new Set(preview.employments.filter((e) => !e.previouslyRemovedByUser).map((e) => e.sourceKey)),
    );
    setSelectedKeywords(
      new Set(preview.keywords.filter((k) => !k.alreadyInProfile).map((k) => k.sourceKey)),
    );
    setSelectedWebsites(new Set(preview.websites.map((s) => s.sourceKey)));
    setVisibility(defaultVisibility);
  }, [preview, defaultVisibility]);

  const toggleItem = (
    setter: React.Dispatch<React.SetStateAction<Set<string>>>,
    key: string,
  ) => {
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const totalSelectedCount =
    (bioMode !== "SKIP" && preview?.biography.available ? 1 : 0) +
    selectedWorks.size +
    selectedEdus.size +
    selectedEmps.size +
    selectedKeywords.size +
    selectedWebsites.size;

  const hasAnyAvailableData = Boolean(
    preview &&
      (preview.summary.hasBiography ||
        preview.summary.worksCount > 0 ||
        preview.summary.educationsCount > 0 ||
        preview.summary.employmentsCount > 0 ||
        preview.summary.keywordsCount > 0 ||
        preview.summary.websitesCount > 0),
  );

  async function handleConfirm() {
    if (!preview || totalSelectedCount === 0) return;
    try {
      const res = await confirmImport.mutateAsync({
        previewToken: preview.previewToken,
        importBiography: bioMode,
        selectedWorkKeys: [...selectedWorks],
        selectedEducationKeys: [...selectedEdus],
        selectedEmploymentKeys: [...selectedEmps],
        selectedKeywordKeys: [...selectedKeywords],
        selectedWebsiteKeys: [...selectedWebsites],
        addSelectedWorksToFeatured: addToFeatured && selectedWorks.size > 0,
        visibility,
      });
      toast.success(
        isVi
          ? `Đã nhập ${res.importedWorksCount} công trình, ${res.importedEducationsCount + res.importedEmploymentsCount} mục học vấn/công tác và ${res.addedInterestsCount} từ khóa từ ORCID.`
          : `Imported ${res.importedWorksCount} work(s), ${res.importedEducationsCount + res.importedEmploymentsCount} affiliation record(s), and ${res.addedInterestsCount} interest(s) from ORCID.`,
      );
      onOpenChange(false);
    } catch (error) {
      const msg = (error as { response?: { data?: { error?: { message?: string } } } })?.response?.data
        ?.error?.message;
      toast.error(
        msg ||
          (isVi
            ? "Không thể hoàn tất nhập dữ liệu từ ORCID. Kết nối ORCID của bạn vẫn được giữ nguyên."
            : "Could not complete ORCID import. Your ORCID connection remains intact."),
      );
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex max-h-[88vh] max-w-2xl flex-col gap-0 overflow-hidden p-0"
        data-no-i18n
      >
        <DialogHeader className="border-b border-border/80 px-6 py-4 text-left">
          <div className="flex items-center gap-2.5">
            <span
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#A6CE39] text-xs font-bold text-white"
              aria-hidden="true"
            >
              iD
            </span>
            <DialogTitle className="text-base font-semibold">
              {isVi ? "Nhập dữ liệu học thuật từ ORCID" : "Import academic data from ORCID"}
            </DialogTitle>
          </div>
          <DialogDescription className="text-xs leading-5 text-muted-foreground">
            {isVi
              ? "Xem trước và chọn chính xác những mục công khai bạn muốn thêm vào hồ sơ LumiGap. Dữ liệu hiện có sẽ không bị ghi đè khi chưa có sự đồng ý của bạn."
              : "Preview and choose which public ORCID items to import into your LumiGap profile. Existing profile text is never silently overwritten."}
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-4">
          {previewQuery.isLoading ? (
            <div className="space-y-3" role="status" aria-label={t("Loading ORCID preview")}>
              <Skeleton className="h-12 w-full rounded-xl" />
              <Skeleton className="h-28 w-full rounded-xl" />
              <Skeleton className="h-28 w-full rounded-xl" />
            </div>
          ) : previewQuery.isError ? (
            <div
              role="alert"
              className="space-y-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm"
            >
              <div className="flex items-start gap-2.5 text-destructive">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="space-y-1">
                  <p className="font-medium">
                    {isVi
                      ? "Không thể tải bản xem trước từ ORCID lúc này."
                      : "Could not load your public ORCID record right now."}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {(previewQuery.error as { response?: { data?: { error?: { message?: string } } } })
                      ?.response?.data?.error?.message ||
                      (isVi
                        ? "Kết nối ORCID của bạn vẫn còn hiệu lực. Vui lòng thử lại sau ít phút."
                        : "Your ORCID connection remains valid. Please try again shortly.")}
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5"
                onClick={() => void previewQuery.refetch()}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                {isVi ? "Thử tải lại" : "Retry preview"}
              </Button>
            </div>
          ) : !preview ? null : !hasAnyAvailableData ? (
            <div className="rounded-xl border border-border/80 bg-muted/20 p-5 text-center space-y-2">
              <p className="text-sm font-medium text-foreground">
                {isVi
                  ? "Hồ sơ ORCID công khai hiện chưa có dữ liệu để nhập"
                  : "No public ORCID items available to import"}
              </p>
              <p className="text-xs leading-5 text-muted-foreground">
                {isVi
                  ? "LumiGap chỉ đọc dữ liệu ở chế độ công khai (Everyone) trên ORCID qua ORCID Public API. Bạn có thể cập nhật công trình hoặc tiểu sử công khai trên ORCID rồi thử lại."
                  : "LumiGap only reads items marked Public (Everyone) on ORCID via the official ORCID Public API. Add or make items public on ORCID and try again."}
              </p>
              <Button variant="outline" size="sm" asChild className="mt-1 gap-1.5">
                <a href={preview.profileUrl} target="_blank" rel="noopener noreferrer">
                  <span>{preview.profileUrl}</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </Button>
            </div>
          ) : (
            <>
              {/* Source & Summary Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/80 bg-muted/20 px-4 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={preview.profileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-mono font-medium text-primary hover:underline"
                  >
                    <span>{preview.profileUrl}</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                  {preview.environment === "SANDBOX" && (
                    <Badge variant="outline" className="text-[10px] border-amber-500/40 text-amber-700 dark:text-amber-300">
                      Sandbox
                    </Badge>
                  )}
                </div>
                <span className="text-muted-foreground">
                  {isVi
                    ? `${preview.summary.worksCount} công trình · ${preview.summary.educationsCount + preview.summary.employmentsCount} học vấn/công tác · ${preview.summary.keywordsCount} từ khóa`
                    : `${preview.summary.worksCount} works · ${preview.summary.educationsCount + preview.summary.employmentsCount} affiliations · ${preview.summary.keywordsCount} keywords`}
                </span>
              </div>

              {preview.partialWarnings.length > 0 && (
                <p className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
                  {preview.partialWarnings.join(" ")}
                </p>
              )}

              {/* Biography */}
              {preview.biography.available && (
                <section className="space-y-2.5 rounded-xl border border-border/80 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="flex items-center gap-2 text-sm font-semibold">
                      <BookOpen className="h-4 w-4 text-primary" />
                      <span>{isVi ? "Giới thiệu học thuật" : "Academic biography"}</span>
                    </h4>
                    {preview.biography.hasExistingProfileBiography && (
                      <Badge variant="outline" className="text-[10px]">
                        {isVi ? "Hồ sơ đã có tiểu sử" : "Existing biography detected"}
                      </Badge>
                    )}
                  </div>
                  <p className="rounded-lg bg-muted/30 p-2.5 text-xs leading-5 text-foreground/90">
                    <span className="line-clamp-3">{preview.biography.value}</span>
                  </p>
                  <div className="flex flex-wrap gap-3 text-xs">
                    <label className="inline-flex items-center gap-1.5">
                      <input
                        type="radio"
                        name="orcid-bio-mode"
                        checked={bioMode === "SKIP"}
                        onChange={() => setBioMode("SKIP")}
                      />
                      <span>{isVi ? "Giữ nguyên tiểu sử hiện tại" : "Keep current biography"}</span>
                    </label>
                    {!preview.biography.hasExistingProfileBiography ? (
                      <label className="inline-flex items-center gap-1.5">
                        <input
                          type="radio"
                          name="orcid-bio-mode"
                          checked={bioMode === "KEEP_EXISTING"}
                          onChange={() => setBioMode("KEEP_EXISTING")}
                        />
                        <span>{isVi ? "Nhập tiểu sử từ ORCID" : "Import biography from ORCID"}</span>
                      </label>
                    ) : (
                      <label className="inline-flex items-center gap-1.5 text-amber-800 dark:text-amber-300">
                        <input
                          type="radio"
                          name="orcid-bio-mode"
                          checked={bioMode === "REPLACE"}
                          onChange={() => setBioMode("REPLACE")}
                        />
                        <span>
                          {isVi
                            ? "Thay thế tiểu sử hiện có bằng bản từ ORCID"
                            : "Replace existing biography with ORCID version"}
                        </span>
                      </label>
                    )}
                  </div>
                </section>
              )}

              {/* Publications / Works */}
              {preview.works.length > 0 && (
                <section className="space-y-2.5 rounded-xl border border-border/80 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="flex items-center gap-2 text-sm font-semibold">
                      <BookOpen className="h-4 w-4 text-primary" />
                      <span>
                        {isVi
                          ? `Công trình khoa học (${selectedWorks.size}/${preview.works.length})`
                          : `Publications (${selectedWorks.size}/${preview.works.length})`}
                      </span>
                    </h4>
                    <div className="flex items-center gap-2 text-xs">
                      <button
                        type="button"
                        className="text-primary hover:underline"
                        onClick={() => setSelectedWorks(new Set(preview.works.map((w) => w.sourceKey)))}
                      >
                        {isVi ? "Chọn tất cả" : "Select all"}
                      </button>
                      <span className="text-muted-foreground">·</span>
                      <button
                        type="button"
                        className="text-muted-foreground hover:underline"
                        onClick={() => setSelectedWorks(new Set())}
                      >
                        {isVi ? "Bỏ chọn" : "Clear"}
                      </button>
                    </div>
                  </div>
                  <div className="max-h-56 divide-y divide-border/70 overflow-y-auto rounded-lg border border-border/70">
                    {preview.works.map((work) => (
                      <label
                        key={work.sourceKey}
                        className="flex cursor-pointer items-start gap-2.5 px-3 py-2.5 text-xs hover:bg-muted/30"
                      >
                        <input
                          type="checkbox"
                          className="mt-0.5 shrink-0"
                          checked={selectedWorks.has(work.sourceKey)}
                          onChange={() => toggleItem(setSelectedWorks, work.sourceKey)}
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-medium text-foreground">{work.title}</span>
                            {work.publicationYear && (
                              <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
                                {work.publicationYear}
                              </Badge>
                            )}
                            {work.isPreprint && (
                              <Badge variant="outline" className="h-4 px-1.5 text-[10px]">
                                Preprint
                              </Badge>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                            {work.journalTitle && <span>{work.journalTitle}</span>}
                            {work.doi && <span className="font-mono">DOI: {work.doi}</span>}
                            <Badge variant="outline" className="h-4 px-1.5 text-[10px]">
                              {reconciliationLabel(work.reconciliationStatus, isVi)}
                            </Badge>
                            {work.alreadyImported && (
                              <span className="inline-flex items-center gap-0.5 text-emerald-700 dark:text-emerald-400">
                                <CheckCircle2 className="h-3 w-3" />
                                {isVi ? "Đã nhập" : "Imported"}
                              </span>
                            )}
                          </div>
                        </div>
                      </label>
                    ))}
                  </div>
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={addToFeatured}
                      onChange={(e) => setAddToFeatured(e.target.checked)}
                    />
                    <span>
                      {isVi
                        ? "Đồng thời thêm các công trình đã chọn vào danh sách Công trình nổi bật (tối đa 12 công trình)."
                        : "Also add selected works to Featured Works on my profile (up to 12 total)."}
                    </span>
                  </label>
                </section>
              )}

              {/* Educations & Employments */}
              {(preview.educations.length > 0 || preview.employments.length > 0) && (
                <section className="space-y-2.5 rounded-xl border border-border/80 p-4">
                  <div className="space-y-0.5">
                    <h4 className="flex items-center gap-2 text-sm font-semibold">
                      <GraduationCap className="h-4 w-4 text-primary" />
                      <span>
                        {isVi
                          ? `Học vấn & quá trình công tác (${selectedEdus.size + selectedEmps.size}/${preview.educations.length + preview.employments.length})`
                          : `Education & Employment (${selectedEdus.size + selectedEmps.size}/${preview.educations.length + preview.employments.length})`}
                      </span>
                    </h4>
                    <p className="text-[11px] text-muted-foreground">
                      {isVi
                        ? "Dữ liệu này được lưu riêng với nguồn ORCID và không thay đổi trạng thái xác minh đơn vị công tác hay chức danh giảng viên trên LumiGap."
                        : "Stored with ORCID provenance; never alters LumiGap institutional affiliation or lecturer verification."}
                    </p>
                  </div>
                  <div className="max-h-48 divide-y divide-border/70 overflow-y-auto rounded-lg border border-border/70">
                    {preview.employments.map((item) => (
                      <label
                        key={item.sourceKey}
                        className="flex cursor-pointer items-start gap-2.5 px-3 py-2 text-xs hover:bg-muted/30"
                      >
                        <input
                          type="checkbox"
                          className="mt-0.5 shrink-0"
                          checked={selectedEmps.has(item.sourceKey)}
                          onChange={() => toggleItem(setSelectedEmps, item.sourceKey)}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <BriefcaseBusiness className="h-3.5 w-3.5 text-muted-foreground" />
                            <span className="font-medium text-foreground">{item.organizationName}</span>
                            {item.assertionOrigin === "ORGANIZATION_ASSERTED" && (
                              <Badge variant="outline" className="h-4 px-1.5 text-[10px]">
                                {isVi ? "Tổ chức ghi nhận trên ORCID" : "Organization-asserted on ORCID"}
                              </Badge>
                            )}
                          </div>
                          <p className="text-[11px] text-muted-foreground">
                            {[item.roleTitle, item.departmentName, item.startYear ? `${item.startYear}–${item.endYear ?? (isVi ? "Nay" : "Present")}` : undefined]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        </div>
                      </label>
                    ))}
                    {preview.educations.map((item) => (
                      <label
                        key={item.sourceKey}
                        className="flex cursor-pointer items-start gap-2.5 px-3 py-2 text-xs hover:bg-muted/30"
                      >
                        <input
                          type="checkbox"
                          className="mt-0.5 shrink-0"
                          checked={selectedEdus.has(item.sourceKey)}
                          onChange={() => toggleItem(setSelectedEdus, item.sourceKey)}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <GraduationCap className="h-3.5 w-3.5 text-muted-foreground" />
                            <span className="font-medium text-foreground">{item.organizationName}</span>
                            {item.assertionOrigin === "ORGANIZATION_ASSERTED" && (
                              <Badge variant="outline" className="h-4 px-1.5 text-[10px]">
                                {isVi ? "Tổ chức ghi nhận trên ORCID" : "Organization-asserted on ORCID"}
                              </Badge>
                            )}
                          </div>
                          <p className="text-[11px] text-muted-foreground">
                            {[item.roleTitle, item.departmentName, item.startYear ? `${item.startYear}–${item.endYear ?? (isVi ? "Nay" : "Present")}` : undefined]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        </div>
                      </label>
                    ))}
                  </div>
                </section>
              )}

              {/* Keywords & Websites */}
              {(preview.keywords.length > 0 || preview.websites.length > 0) && (
                <section className="space-y-3 rounded-xl border border-border/80 p-4">
                  {preview.keywords.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-sm font-semibold">
                        {isVi
                          ? `Hướng nghiên cứu / Từ khóa (${selectedKeywords.size}/${preview.keywords.length})`
                          : `Research interests / Keywords (${selectedKeywords.size}/${preview.keywords.length})`}
                      </h4>
                      <div className="flex flex-wrap gap-1.5">
                        {preview.keywords.map((kw) => {
                          const checked = selectedKeywords.has(kw.sourceKey);
                          return (
                            <label
                              key={kw.sourceKey}
                              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${
                                checked
                                  ? "border-primary/40 bg-primary/10 text-foreground"
                                  : "border-border bg-muted/20 text-muted-foreground"
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleItem(setSelectedKeywords, kw.sourceKey)}
                              />
                              <span>{kw.value}</span>
                              {kw.alreadyInProfile && (
                                <span className="text-[10px] text-muted-foreground">
                                  ({isVi ? "đã có" : "exists"})
                                </span>
                              )}
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {preview.websites.length > 0 && (
                    <div className="space-y-1.5 border-t border-border/70 pt-3">
                      <h4 className="flex items-center gap-1.5 text-xs font-semibold">
                        <Globe className="h-3.5 w-3.5 text-primary" />
                        <span>{isVi ? "Liên kết nghiên cứu" : "Researcher websites"}</span>
                      </h4>
                      {preview.websites.map((site) => (
                        <label key={site.sourceKey} className="flex items-center gap-2 text-xs">
                          <input
                            type="checkbox"
                            checked={selectedWebsites.has(site.sourceKey)}
                            onChange={() => toggleItem(setSelectedWebsites, site.sourceKey)}
                          />
                          <span className="truncate font-medium">{site.name || site.url}</span>
                          <span className="truncate text-[11px] text-muted-foreground">{site.url}</span>
                        </label>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {/* Visibility Control + Compliance Notice */}
              <div className="space-y-2 rounded-xl border border-border/80 bg-muted/15 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label htmlFor="orcid-import-visibility" className="text-xs font-semibold">
                    {isVi ? "Quyền hiển thị dữ liệu đã nhập" : "Visibility for imported ORCID items"}
                  </Label>
                  <select
                    id="orcid-import-visibility"
                    value={visibility}
                    onChange={(e) => setVisibility(e.target.value as AcademicIdentityVisibility)}
                    className="h-8 rounded-md border border-input bg-background px-2.5 text-xs"
                  >
                    <option value="PRIVATE">{isVi ? "Chỉ mình tôi (Riêng tư)" : "Private (only me)"}</option>
                    <option value="REGISTERED_USERS">
                      {isVi ? "Thành viên LumiGap" : "LumiGap members"}
                    </option>
                    <option value="PUBLIC">{isVi ? "Công khai" : "Public"}</option>
                  </select>
                </div>
                <p className="flex items-start gap-1.5 text-[11px] leading-4 text-muted-foreground">
                  <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                  <span>
                    {isVi
                      ? "LumiGap sử dụng ORCID Public API chính thức (/read-public) cho mục đích nghiên cứu học thuật phi thương mại. Bạn có thể thay đổi quyền hiển thị hoặc xóa từng mục bất cứ lúc nào."
                      : preview.nonCommercialNotice}
                  </span>
                </p>
              </div>
            </>
          )}
        </div>

        <DialogFooter className="border-t border-border/80 px-6 py-3.5">
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            {isVi ? "Để sau" : "Later"}
          </Button>
          <Button
            type="button"
            disabled={!preview || totalSelectedCount === 0 || confirmImport.isPending}
            onClick={() => void handleConfirm()}
          >
            {confirmImport.isPending
              ? isVi
                ? "Đang nhập…"
                : "Importing…"
              : isVi
                ? `Xác nhận nhập (${totalSelectedCount})`
                : `Confirm import (${totalSelectedCount})`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
