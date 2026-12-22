import { useEffect, useRef } from "react";
import { ChevronDown, RotateCcw, Search, SlidersHorizontal, X } from "lucide-react";
import type { AcademicSupportSearch as AcademicSearch } from "@trend/shared-types";
import { TECHNICAL_SKILLS } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/i18n";

interface MentorDiscoveryToolbarProps {
  projectId: string;
  filters: AcademicSearch;
  showAdvanced: boolean;
  onToggleAdvanced: () => void;
  onChangeFilter: (field: keyof AcademicSearch, value: string) => void;
  onClearFilters: () => void;
  projectAreas: string[];
  otherAreas: string[];
  knownFacets: {
    interests: string[];
    specializations: string[];
    institutions: string[];
    positions: string[];
  };
}

export function MentorDiscoveryToolbar({
  projectId,
  filters,
  showAdvanced,
  onToggleAdvanced,
  onChangeFilter,
  onClearFilters,
  projectAreas,
  otherAreas,
  knownFacets,
}: MentorDiscoveryToolbarProps) {
  const { t, language } = useI18n();
  const isVi = language === "vi";
  const anchorRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef(onToggleAdvanced);
  toggleRef.current = onToggleAdvanced;

  useEffect(() => {
    if (!showAdvanced) return;
    const onPointerDown = (event: MouseEvent) => {
      if (anchorRef.current && !anchorRef.current.contains(event.target as Node)) {
        toggleRef.current();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") toggleRef.current();
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [showAdvanced]);

  const secondaryFilterCount = [
    filters.area,
    filters.specialization,
    filters.technology,
    filters.interest,
    filters.institution,
    filters.position,
  ].filter(Boolean).length;

  const extraFilterCount = [filters.specialization, filters.interest, filters.position].filter(Boolean).length;

  const onlyAccepting = filters.availability !== "all";
  const showingAllEligible = filters.availability === "all";

  const activeFilterChips: Array<{ key: keyof AcademicSearch; label: string; value: string; resetValue?: string }> = [
    ...(filters.q?.trim()
      ? [{ key: "q" as const, label: isVi ? "Từ khóa" : "Keyword", value: filters.q.trim() }]
      : []),
    ...(showingAllEligible
      ? [
        {
          key: "availability" as const,
          label: isVi ? "Phạm vi" : "Scope",
          value: isVi ? "Tất cả cố vấn đủ điều kiện" : "All eligible lecturers",
          resetValue: "accepting",
        },
      ]
      : []),
    ...(filters.area
      ? [{ key: "area" as const, label: isVi ? "Lĩnh vực" : "Field", value: filters.area }]
      : []),
    ...(filters.specialization
      ? [
        {
          key: "specialization" as const,
          label: isVi ? "Chuyên ngành" : t("Research Specializations"),
          value: filters.specialization,
        },
      ]
      : []),
    ...(filters.technology
      ? [{ key: "technology" as const, label: isVi ? "Kỹ năng / phương pháp" : "Skill or method", value: filters.technology }]
      : []),
    ...(filters.interest
      ? [{ key: "interest" as const, label: isVi ? "Hướng nghiên cứu" : "Research Interest", value: filters.interest }]
      : []),
    ...(filters.institution
      ? [{ key: "institution" as const, label: isVi ? "Đơn vị" : "Institution", value: filters.institution }]
      : []),
    ...(filters.position
      ? [{ key: "position" as const, label: isVi ? "Chức danh" : "Position", value: filters.position }]
      : []),
  ];

  const hasFilters = activeFilterChips.length > 0;
  const resetSecondaryFilters = () => {
    for (const key of ["area", "specialization", "technology", "interest", "institution", "position"] as const) {
      if (filters[key]) onChangeFilter(key, "");
    }
  };
  const fieldActiveClass = (value?: string) =>
    value?.trim() ? "border-primary/45 bg-primary/[0.03]" : "";

  return (
    <div className="mentor-toolbar" role="search" aria-label={isVi ? "Tìm kiếm và lọc giảng viên" : "Search and filter lecturers"} data-no-i18n>
      <div className="mentor-toolbar-row">
        <div className="mentor-toolbar-search">
          <Search
            className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <Input
            aria-label={t("Search available mentors")}
            placeholder={
              isVi
                ? "Tìm theo tên, lĩnh vực, từ khóa hoặc đơn vị..."
                : "Search by name, field, keyword, or institution..."
            }
            maxLength={160}
            className="mentor-toolbar-input"
            value={filters.q ?? ""}
            onChange={e => onChangeFilter("q", e.target.value)}
          />
          {filters.q && (
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label={t("Clear search")}
              className="h-7 w-7 absolute right-1.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              onClick={() => onChangeFilter("q", "")}
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          )}
        </div>

        <div className="mentor-toolbar-controls">
          <Button
            type="button"
            variant={onlyAccepting ? "secondary" : "outline"}
            size="sm"
            aria-pressed={onlyAccepting}
            title={
              onlyAccepting
                ? (isVi ? "Đang lọc cố vấn có thể nhận lời mời mới. Nhấn để xem tất cả cố vấn đủ điều kiện công khai." : "Showing lecturers who can accept new invitations. Click to view all publicly eligible lecturers.")
                : (isVi ? "Đang hiển thị tất cả cố vấn đủ điều kiện công khai (kể cả người đã đủ chỉ tiêu). Nhấn để chỉ xem người đang nhận nhóm." : "Showing all publicly eligible lecturers (including capacity-reached). Click to show only those accepting teams.")
            }
            className={`mentor-toolbar-pill ${onlyAccepting ? "is-accepting-active" : ""}`}
            onClick={() => onChangeFilter("availability", onlyAccepting ? "all" : "accepting")}
          >
            <span
              className={`h-2 w-2 rounded-full ${onlyAccepting ? "bg-emerald-500" : "bg-muted-foreground/45"}`}
              aria-hidden="true"
            />
            <span>
              {onlyAccepting
                ? (isVi ? "Đang nhận nhóm" : "Accepting teams")
                : (isVi ? "Tất cả đủ điều kiện" : "All eligible")}
            </span>
          </Button>

          <div ref={anchorRef} className="mentor-filter-anchor">
            <Button
              type="button"
              variant={showAdvanced || secondaryFilterCount > 0 ? "secondary" : "outline"}
              size="sm"
              className={`mentor-toolbar-pill ${showAdvanced || secondaryFilterCount > 0 ? "is-filter-active" : ""}`}
              aria-expanded={showAdvanced}
              aria-controls={`mentor-filters-${projectId}`}
              onClick={onToggleAdvanced}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isVi ? "Bộ lọc" : "Filters"}</span>
              {secondaryFilterCount > 0 && (
                <span className="mentor-filter-badge tabular-nums">
                  {secondaryFilterCount}
                </span>
              )}
              <ChevronDown
                className={`h-3.5 w-3.5 text-muted-foreground transition-transform duration-150 ${showAdvanced ? "rotate-180" : ""}`}
                aria-hidden="true"
              />
            </Button>

            {/* Compact floating filter popover: 3 core filters + collapsible extra filters */}
            {showAdvanced && (
              <div id={`mentor-filters-${projectId}`} className="mentor-toolbar-advanced" role="region" aria-label={isVi ? "Bộ lọc giảng viên" : "Lecturer filters"}>
                <div className="mentor-filter-header">
                  <span className="text-[13px] font-semibold text-foreground">
                    {isVi ? "Bộ lọc" : "Filters"}
                  </span>
                  <div className="flex items-center gap-1">
                    {secondaryFilterCount > 0 && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-6 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
                        onClick={resetSecondaryFilters}
                      >
                        <RotateCcw className="h-3 w-3" aria-hidden="true" />
                        <span>{isVi ? "Đặt lại" : "Reset"}</span>
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label={isVi ? "Đóng bộ lọc" : "Close filters"}
                      className="h-6 w-6 text-muted-foreground hover:text-foreground"
                      onClick={onToggleAdvanced}
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                </div>

                {/* 3 core filters */}
                <div className="space-y-2.5">
                  <label className="mentor-filter-field">
                    <span className="mentor-filter-label">{isVi ? "Lĩnh vực" : t("Research Area")}</span>
                    <select
                      aria-label={t("Research Area")}
                      value={filters.area ?? ""}
                      onChange={e => onChangeFilter("area", e.target.value)}
                      className={`mentor-toolbar-select-full ${fieldActiveClass(filters.area)}`}
                    >
                      <option value="">{isVi ? "Tất cả lĩnh vực" : "All research fields"}</option>
                      {projectAreas.length > 0 && (
                        <optgroup label={isVi ? "Lĩnh vực của đề tài" : "Project fields"}>
                          {projectAreas.map(area => (
                            <option key={area} value={area}>
                              {area}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      {otherAreas.length > 0 && (
                        <optgroup
                          label={
                            projectAreas.length > 0
                              ? (isVi ? "Lĩnh vực khác" : "Other fields")
                              : (isVi ? "Lĩnh vực chuyên môn" : "Research fields")
                          }
                        >
                          {otherAreas.map(area => (
                            <option key={area} value={area}>
                              {area}
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                  </label>

                  <label className="mentor-filter-field">
                    <span className="mentor-filter-label">{isVi ? "Kỹ năng hoặc phương pháp" : "Skill or method"}</span>
                    <div className="relative">
                      <Input
                        aria-label={isVi ? "Kỹ năng hoặc phương pháp" : "Skill or method"}
                        className={`mentor-filter-input pr-8 ${fieldActiveClass(filters.technology)}`}
                        value={filters.technology ?? ""}
                        list={`mentor-skill-options-${projectId}`}
                        maxLength={120}
                        placeholder={isVi ? "VD: PyTorch, R, SPSS..." : "e.g. PyTorch, R, SPSS..."}
                        onChange={event => onChangeFilter("technology", event.target.value)}
                      />
                      {filters.technology && (
                        <button
                          type="button"
                          aria-label={isVi ? "Xóa lọc kỹ năng" : "Clear skill filter"}
                          onClick={() => onChangeFilter("technology", "")}
                          className="mentor-filter-clear-btn"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </label>

                  <label className="mentor-filter-field">
                    <span className="mentor-filter-label">{isVi ? "Đơn vị công tác" : t("Institution")}</span>
                    <div className="relative">
                      <Input
                        aria-label={t("Institution")}
                        value={filters.institution ?? ""}
                        list={`mentor-institution-options-${projectId}`}
                        placeholder={isVi ? "VD: ĐH FPT, ĐH Bách Khoa..." : "e.g. FPT University..."}
                        maxLength={200}
                        className={`mentor-filter-input pr-8 ${fieldActiveClass(filters.institution)}`}
                        onChange={e => onChangeFilter("institution", e.target.value)}
                      />
                      {filters.institution && (
                        <button
                          type="button"
                          aria-label={isVi ? "Xóa lọc đơn vị công tác" : "Clear institution filter"}
                          onClick={() => onChangeFilter("institution", "")}
                          className="mentor-filter-clear-btn"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </label>
                </div>

                {/* 3 secondary filters tucked neatly away unless needed */}
                <details className="mentor-filter-more" open={extraFilterCount > 0}>
                  <summary className="mentor-filter-more-summary">
                    <span>{isVi ? "Lọc nâng cao (Chuyên ngành, Hướng nghiên cứu, Chức danh)" : "More filters (Specialization, Interest, Position)"}</span>
                    {extraFilterCount > 0 && (
                      <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[10.5px] font-semibold text-primary tabular-nums">
                        {extraFilterCount}
                      </span>
                    )}
                  </summary>
                  <div className="space-y-2.5 pt-2.5">
                    <label className="mentor-filter-field">
                      <span className="mentor-filter-label">{isVi ? "Chuyên ngành" : t("Research Specializations")}</span>
                      <div className="relative">
                        <Input
                          aria-label={t("Research Specializations")}
                          className={`mentor-filter-input pr-8 ${fieldActiveClass(filters.specialization)}`}
                          value={filters.specialization ?? ""}
                          list={`mentor-specialization-options-${projectId}`}
                          maxLength={120}
                          placeholder={isVi ? "VD: Computer Vision, BioNLP..." : "e.g. Computer Vision, BioNLP..."}
                          onChange={event => onChangeFilter("specialization", event.target.value)}
                        />
                        {filters.specialization && (
                          <button
                            type="button"
                            aria-label={isVi ? "Xóa lọc chuyên ngành" : "Clear specialization filter"}
                            onClick={() => onChangeFilter("specialization", "")}
                            className="mentor-filter-clear-btn"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </label>

                    <label className="mentor-filter-field">
                      <span className="mentor-filter-label">{isVi ? "Hướng nghiên cứu" : t("Research Interest")}</span>
                      <div className="relative">
                        <Input
                          aria-label={t("Research Interest")}
                          value={filters.interest ?? ""}
                          list={`mentor-interest-options-${projectId}`}
                          placeholder={isVi ? "VD: Machine Learning, NLP..." : "e.g. Machine Learning, NLP..."}
                          maxLength={120}
                          className={`mentor-filter-input pr-8 ${fieldActiveClass(filters.interest)}`}
                          onChange={e => onChangeFilter("interest", e.target.value)}
                        />
                        {filters.interest && (
                          <button
                            type="button"
                            aria-label={isVi ? "Xóa lọc hướng nghiên cứu" : "Clear interest filter"}
                            onClick={() => onChangeFilter("interest", "")}
                            className="mentor-filter-clear-btn"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </label>

                    <label className="mentor-filter-field">
                      <span className="mentor-filter-label">{isVi ? "Chức danh" : t("Current Position")}</span>
                      <div className="relative">
                        <Input
                          aria-label={t("Current Position")}
                          value={filters.position ?? ""}
                          list={`mentor-position-options-${projectId}`}
                          placeholder={isVi ? "VD: Giảng viên, PGS.TS..." : "e.g. Lecturer, Assoc. Prof..."}
                          maxLength={120}
                          className={`mentor-filter-input pr-8 ${fieldActiveClass(filters.position)}`}
                          onChange={e => onChangeFilter("position", e.target.value)}
                        />
                        {filters.position && (
                          <button
                            type="button"
                            aria-label={isVi ? "Xóa lọc chức danh" : "Clear position filter"}
                            onClick={() => onChangeFilter("position", "")}
                            className="mentor-filter-clear-btn"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </label>
                  </div>
                </details>

                <datalist id={`mentor-interest-options-${projectId}`}>
                  {knownFacets.interests.map(item => (
                    <option key={item} value={item} />
                  ))}
                </datalist>
                <datalist id={`mentor-specialization-options-${projectId}`}>
                  {knownFacets.specializations.map(item => <option key={item} value={item} />)}
                </datalist>
                <datalist id={`mentor-skill-options-${projectId}`}>
                  {TECHNICAL_SKILLS.map(skill => <option key={skill.id} value={skill.label} />)}
                </datalist>
                <datalist id={`mentor-institution-options-${projectId}`}>
                  {knownFacets.institutions.map(item => (
                    <option key={item} value={item} />
                  ))}
                </datalist>
                <datalist id={`mentor-position-options-${projectId}`}>
                  {knownFacets.positions.map(item => (
                    <option key={item} value={item} />
                  ))}
                </datalist>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Active Filter Summary */}
      {hasFilters && (
        <div className="mentor-toolbar-active">
          <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-0">
            {activeFilterChips.map(chip => (
              <button
                key={chip.key}
                type="button"
                onClick={() => onChangeFilter(chip.key, chip.resetValue ?? "")}
                aria-label={`${t("Remove filter")}: ${chip.value}`}
                className="mentor-active-chip"
              >
                <span className="text-muted-foreground">{chip.label}:</span>
                <span className="max-w-[220px] truncate font-medium text-foreground">{chip.value}</span>
                <X className="h-3 w-3 shrink-0 opacity-70" aria-hidden="true" />
              </button>
            ))}
          </div>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 px-2 text-xs font-medium text-muted-foreground hover:text-foreground shrink-0"
            onClick={onClearFilters}
          >
            {t("Clear filters")}
          </Button>
        </div>
      )}
    </div>
  );
}
