import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowUpRight,
  BookOpen,
  Check,
  CheckCircle2,
  Compass,
  FileCode2,
  FileText,
  Filter,
  FolderKanban,
  GitCompare,
  HelpCircle,
  Layers,
  MoreHorizontal,
  Scale,
  Search,
  ShieldAlert,
  Tag,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { researchApi } from "../api/project-research.api";
import { useResearchCommand, useResearchResource } from "../hooks/use-project-research";
import { WorkspaceError, WorkspaceLoading } from "./workspace-common";

type GroupByMode = "topic" | "methodology" | "question" | "tag";

interface EnrichedPaperItem {
  paperId: string;
  title: string;
  doi: string | null;
  publicationYear: number | null;
  journalName: string | null;
  authors: string[];
  abstractText: string | null;
  paperUpdatedAt?: string;
  tags: string[];
  collectionName: string | null;
  themes: string[];
  methodologies: string[];
  populations: string[];
  claims: string[];
  results: string[];
  limitations: string[];
  questions: Array<{ id: string; text: string }>;
  verifiedCount: number;
  extractionCount: number;
  hasFullTextEvidence: boolean;
  aiProfile?: {
    summary: string | null;
    methods: string[];
    dataset: string[];
    findings: string[];
    limitations: string[];
    sourceKind: string | null;
  };
}

function buildCitationKey(title: string, authors?: string[], year?: number | null): string {
  const firstAuthor = authors?.[0]
    ? authors[0]
      .trim()
      .split(/\s+/)
      .slice(-1)[0]
      ?.replace(/[^a-zA-Z0-9]/g, "")
      .toLowerCase() || "author"
    : "paper";
  const y = year ? String(year) : "nd";
  const firstWord =
    title
      .trim()
      .split(/\s+/)[0]
      ?.replace(/[^a-zA-Z0-9]/g, "")
      .toLowerCase() || "work";
  return `${firstAuthor}${y}${firstWord}`;
}

export function LiteratureTopicClustersView({
  projectId,
  readOnly,
  onOpenPaper,
}: {
  projectId: string;
  readOnly: boolean;
  onOpenPaper?: (paperId: string) => void;
}) {
  const [searchParams] = useSearchParams();
  const initialCompareId = searchParams.get("compare");

  const [searchQuery, setSearchQuery] = useState("");
  const [groupBy, setGroupBy] = useState<GroupByMode>("topic");
  const [selectedTopic, setSelectedTopic] = useState<string>("ALL");
  const [selectedMethod, setSelectedMethod] = useState<string>("ALL");
  const [selectedQuestionId, setSelectedQuestionId] = useState<string>("ALL");
  const [selectedTag, setSelectedTag] = useState<string>("ALL");
  const [selectedPaperIds, setSelectedPaperIds] = useState<string[]>(
    initialCompareId ? [initialCompareId] : []
  );
  const [copiedCiteId, setCopiedCiteId] = useState<string | null>(null);
  const [editingTagsPaperId, setEditingTagsPaperId] = useState<string | null>(null);
  const [tagDraft, setTagDraft] = useState("");
  const [collectionDraft, setCollectionDraft] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterPopoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!filtersOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (filterPopoverRef.current && !filterPopoverRef.current.contains(event.target as Node)) {
        setFiltersOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setFiltersOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [filtersOpen]);

  const workspaceQuery = useResearchResource(
    projectId,
    ["evidence-workspace-clusters"],
    async () => {
      const params = { page: 1, pageSize: 50, eligibility: "ELIGIBLE", view: "CLUSTERS" };
      const first = await researchApi.evidenceWorkspace(projectId, params);
      const items = new Map(first.items.map(paper => [paper.paperId, paper]));
      let page = first;
      const MAX_CLUSTER_PAGES = 20;
      let loadedPages = 1;
      while (page.hasNext && loadedPages < MAX_CLUSTER_PAGES) {
        page = await researchApi.evidenceWorkspace(projectId, { ...params, page: page.page + 1 });
        for (const paper of page.items) items.set(paper.paperId, paper);
        loadedPages += 1;
      }
      return { items: [...items.values()], questions: first.questions };
    }
  );
  const questionsQuery = useResearchResource(
    projectId,
    ["questions"],
    () => researchApi.questions(projectId)
  );
  const command = useResearchCommand(projectId);

  const papers: EnrichedPaperItem[] = useMemo(() =>
    (workspaceQuery.data?.items ?? []).filter(paper => paper.eligible).map(paper => {
      const details = paper.clusterDetails;
      const evidence = details?.evidence ?? [];
      const values = (key: "methodology" | "population" | "claim" | "results" | "limitations") =>
        [...new Set(evidence.map(item => item[key]).filter(Boolean))];
      return {
        paperId: paper.paperId,
        title: paper.title,
        doi: paper.doi,
        publicationYear: paper.publicationYear,
        journalName: paper.journalName ?? null,
        authors: paper.authors ?? [],
        abstractText: paper.abstractText ?? null,
        paperUpdatedAt: paper.paperUpdatedAt,
        tags: details?.tags ?? [],
        collectionName: details?.collectionName ?? null,
        themes: [...new Set([...paper.themes, ...(details?.collectionName ? [details.collectionName] : [])])],
        methodologies: values("methodology"),
        populations: values("population"),
        claims: values("claim"),
        results: values("results"),
        limitations: values("limitations"),
        questions: paper.questions,
        verifiedCount: paper.verifiedCount,
        extractionCount: paper.extractionCount,
        hasFullTextEvidence: Boolean(details?.hasProjectFile || evidence.some(item => item.sourceScope === "FULL_TEXT")),
        aiProfile: details?.aiProfile,
      };
    }), [workspaceQuery.data]);

  const allTopics = useMemo(() => {
    const set = new Set<string>();
    for (const p of papers) {
      for (const t of p.themes) if (t.trim()) set.add(t.trim());
      if (p.collectionName?.trim()) set.add(p.collectionName.trim());
    }
    return Array.from(set).sort();
  }, [papers]);

  const allMethods = useMemo(() => {
    const set = new Set<string>();
    for (const p of papers) {
      for (const m of p.methodologies) if (m.trim()) set.add(m.trim());
    }
    return Array.from(set).sort();
  }, [papers]);

  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const p of papers) {
      for (const tag of p.tags) if (tag.trim()) set.add(tag.trim());
    }
    return Array.from(set).sort();
  }, [papers]);

  const allQuestions = useMemo(() => {
    const map = new Map<string, string>();
    for (const q of questionsQuery.data ?? []) map.set(q.id, q.text);
    for (const q of workspaceQuery.data?.questions ?? []) map.set(q.id, q.text);
    for (const p of papers) {
      for (const q of p.questions) map.set(q.id, q.text);
    }
    return Array.from(map.entries()).map(([id, text]) => ({ id, text }));
  }, [questionsQuery.data, workspaceQuery.data, papers]);

  const filteredPapers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return papers.filter((p) => {
      if (selectedTopic !== "ALL" && !p.themes.includes(selectedTopic) && p.collectionName !== selectedTopic) {
        return false;
      }
      if (selectedMethod !== "ALL" && !p.methodologies.includes(selectedMethod)) {
        return false;
      }
      if (selectedQuestionId !== "ALL" && !p.questions.some((rq) => rq.id === selectedQuestionId)) {
        return false;
      }
      if (selectedTag !== "ALL" && !p.tags.includes(selectedTag)) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        p.title,
        p.journalName ?? "",
        p.authors.join(" "),
        p.tags.join(" "),
        p.themes.join(" "),
        p.methodologies.join(" "),
        p.claims.join(" "),
        p.limitations.join(" "),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [papers, searchQuery, selectedTopic, selectedMethod, selectedQuestionId, selectedTag]);

  // Topic Clusters / Literature Map — assign each paper to ONE primary cluster
  // so multi-topic papers never duplicate into multiple identical cards.
  const clusters = useMemo(() => {
    const UNCAT_KEYS = new Set([
      "__uncategorized_topic__",
      "__uncategorized_method__",
      "__uncategorized_rq__",
      "__uncategorized_tag__",
    ]);
    const groups = new Map<string, { label: string; papers: EnrichedPaperItem[] }>();
    const addPaperToCluster = (key: string, label: string, paper: EnrichedPaperItem) => {
      const existing = groups.get(key);
      if (existing) {
        if (!existing.papers.some((item) => item.paperId === paper.paperId)) {
          existing.papers.push(paper);
        }
      } else {
        groups.set(key, { label, papers: [paper] });
      }
    };

    const freq = new Map<string, number>();
    const bump = (keys: string[]) => {
      for (const key of new Set(keys)) {
        freq.set(key, (freq.get(key) ?? 0) + 1);
      }
    };
    for (const p of filteredPapers) {
      if (groupBy === "topic") {
        bump(p.collectionName?.trim() ? [p.collectionName.trim()] : p.themes);
      } else if (groupBy === "methodology") {
        bump(p.methodologies);
      } else if (groupBy === "question") {
        bump(p.questions.map((rq) => rq.id));
      } else {
        bump(p.tags);
      }
    }

    const pickPrimary = <T,>(items: T[], getKey: (item: T) => string): T => {
      let best = items[0]!;
      let bestCount = freq.get(getKey(best)) ?? 0;
      for (let i = 1; i < items.length; i++) {
        const item = items[i]!;
        const count = freq.get(getKey(item)) ?? 0;
        if (count > bestCount) {
          best = item;
          bestCount = count;
        }
      }
      return best;
    };

    for (const p of filteredPapers) {
      if (groupBy === "topic") {
        if (selectedTopic !== "ALL" && (p.themes.includes(selectedTopic) || p.collectionName === selectedTopic)) {
          addPaperToCluster(selectedTopic, selectedTopic, p);
        } else if (p.collectionName?.trim()) {
          const name = p.collectionName.trim();
          addPaperToCluster(name, name, p);
        } else if (p.themes.length > 0) {
          const primary = pickPrimary(p.themes, (t) => t);
          addPaperToCluster(primary, primary, p);
        } else {
          addPaperToCluster("__uncategorized_topic__", "Chưa gắn chủ đề", p);
        }
      } else if (groupBy === "methodology") {
        if (selectedMethod !== "ALL" && p.methodologies.includes(selectedMethod)) {
          addPaperToCluster(selectedMethod, selectedMethod, p);
        } else if (p.methodologies.length > 0) {
          const primary = pickPrimary(p.methodologies, (m) => m);
          addPaperToCluster(primary, primary, p);
        } else {
          addPaperToCluster("__uncategorized_method__", "Chưa trích xuất phương pháp", p);
        }
      } else if (groupBy === "question") {
        const matchedRq =
          selectedQuestionId !== "ALL"
            ? p.questions.find((rq) => rq.id === selectedQuestionId)
            : undefined;
        if (matchedRq) {
          addPaperToCluster(matchedRq.id, matchedRq.text, p);
        } else if (p.questions.length > 0) {
          const primary = pickPrimary(p.questions, (rq) => rq.id);
          addPaperToCluster(primary.id, primary.text, p);
        } else {
          addPaperToCluster("__uncategorized_rq__", "Chưa gắn câu hỏi nghiên cứu", p);
        }
      } else {
        if (selectedTag !== "ALL" && p.tags.includes(selectedTag)) {
          addPaperToCluster(selectedTag, `#${selectedTag}`, p);
        } else if (p.tags.length > 0) {
          const primary = pickPrimary(p.tags, (tag) => tag);
          addPaperToCluster(primary, `#${primary}`, p);
        } else {
          addPaperToCluster("__uncategorized_tag__", "Chưa gắn từ khóa", p);
        }
      }
    }

    return Array.from(groups.entries())
      .sort(([keyA, valA], [keyB, valB]) => {
        const uncatA = UNCAT_KEYS.has(keyA) ? 1 : 0;
        const uncatB = UNCAT_KEYS.has(keyB) ? 1 : 0;
        if (uncatA !== uncatB) return uncatA - uncatB;
        return valB.papers.length - valA.papers.length;
      })
      .map(([key, value]) => {
        const methodsSet = new Set<string>();
        const limitationsSet = new Set<string>();
        let verifiedCount = 0;
        for (const item of value.papers) {
          verifiedCount += item.verifiedCount;
          for (const m of item.methodologies) methodsSet.add(m);
          for (const lim of item.limitations) limitationsSet.add(lim);
        }
        return {
          key,
          label: value.label,
          papers: value.papers,
          verifiedCount,
          methods: Array.from(methodsSet),
          limitations: Array.from(limitationsSet),
        };
      });
  }, [filteredPapers, groupBy, selectedTopic, selectedMethod, selectedQuestionId, selectedTag]);

  const comparedPapers = useMemo(
    () => papers.filter((p) => selectedPaperIds.includes(p.paperId)),
    [papers, selectedPaperIds]
  );

  // Check comparability across selected papers
  const comparabilityNotice = useMemo(() => {
    if (comparedPapers.length < 2) return null;
    const distinctPopulations = new Set(
      comparedPapers.flatMap((p) => p.populations.map((pop) => pop.trim().toLowerCase())).filter(Boolean)
    );
    const distinctMethods = new Set(
      comparedPapers.flatMap((p) => p.methodologies.map((m) => m.trim().toLowerCase())).filter(Boolean)
    );
    const hasAbstractOnly = comparedPapers.some((p) => !p.hasFullTextEvidence);
    return {
      differentConditions: distinctPopulations.size > 1 || distinctMethods.size > 1,
      hasAbstractOnly,
      populationCount: distinctPopulations.size,
      methodCount: distinctMethods.size,
    };
  }, [comparedPapers]);

  const toggleComparePaper = (paperId: string) => {
    const current = comparedPapers.map(paper => paper.paperId);
    if (current.includes(paperId)) {
      setSelectedPaperIds(current.filter(id => id !== paperId));
    } else if (current.length >= 5) {
      toast.info("Chỉ có thể so sánh tối đa 5 tài liệu cùng lúc.");
    } else {
      setSelectedPaperIds([...current, paperId]);
    }
  };

  const copyCitation = async (paper: EnrichedPaperItem) => {
    const key = buildCitationKey(paper.title, paper.authors, paper.publicationYear);
    const latex = `\\cite{${key}}`;
    try {
      await navigator.clipboard.writeText(latex);
      setCopiedCiteId(paper.paperId);
      toast.success(`Đã sao chép ${latex} vào bộ nhớ tạm`);
      setTimeout(() => setCopiedCiteId(null), 2000);
    } catch {
      toast.error("Không thể sao chép trích dẫn");
    }
  };

  const savePaperOrganization = async (paper: EnrichedPaperItem) => {
    if (!paper.paperUpdatedAt) return;
    const tags = tagDraft
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      await command.mutateAsync(() =>
        researchApi.organize(projectId, paper.paperId, {
          expectedUpdatedAt: paper.paperUpdatedAt,
          tags,
          collectionName: collectionDraft.trim() || null,
        })
      );
      setEditingTagsPaperId(null);
    } catch {
      toast.error("Không thể lưu nhãn hoặc nhóm tài liệu. Vui lòng thử lại.");
    }
  };

  if (workspaceQuery.isLoading) return <WorkspaceLoading />;
  if (workspaceQuery.isError) {
    return <WorkspaceError error={workspaceQuery.error} retry={() => void workspaceQuery.refetch()} />;
  }

  const activeFilterCount =
    (selectedTopic !== "ALL" ? 1 : 0) +
    (selectedMethod !== "ALL" ? 1 : 0) +
    (selectedQuestionId !== "ALL" ? 1 : 0) +
    (selectedTag !== "ALL" ? 1 : 0);

  const hasActiveFilters = searchQuery.trim().length > 0 || activeFilterCount > 0;

  const clearFilters = () => {
    setSearchQuery("");
    setSelectedTopic("ALL");
    setSelectedMethod("ALL");
    setSelectedQuestionId("ALL");
    setSelectedTag("ALL");
  };

  const activeChips: Array<{ key: string; label: string; onClear: () => void }> = [];
  if (selectedTopic !== "ALL") activeChips.push({ key: "topic", label: `Chủ đề: ${selectedTopic}`, onClear: () => setSelectedTopic("ALL") });
  if (selectedMethod !== "ALL") activeChips.push({ key: "method", label: `Phương pháp: ${selectedMethod}`, onClear: () => setSelectedMethod("ALL") });
  if (selectedQuestionId !== "ALL") {
    const rqText = allQuestions.find(rq => rq.id === selectedQuestionId)?.text ?? selectedQuestionId;
    activeChips.push({ key: "question", label: `RQ: ${rqText.slice(0, 48)}`, onClear: () => setSelectedQuestionId("ALL") });
  }
  if (selectedTag !== "ALL") activeChips.push({ key: "tag", label: `#${selectedTag}`, onClear: () => setSelectedTag("ALL") });

  const renderPaperContent = (
    paper: EnrichedPaperItem,
    compactEmbedded = false,
    clusterLabel?: string
  ) => {
    const isSelected = selectedPaperIds.includes(paper.paperId);
    const citeKey = buildCitationKey(paper.title, paper.authors, paper.publicationYear);
    const isEditingTags = editingTagsPaperId === paper.paperId;
    const secondaryThemes =
      groupBy === "topic" && clusterLabel
        ? paper.themes.filter((th) => th !== clusterLabel)
        : paper.themes;

    const body = (
      <>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <button
              type="button"
              onClick={() => onOpenPaper?.(paper.paperId)}
              className="text-left text-[14px] font-semibold text-foreground hover:text-primary hover:underline leading-snug"
            >
              {paper.title}
            </button>
            <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
              {paper.authors.length > 0
                ? paper.authors.slice(0, 2).join(", ") +
                (paper.authors.length > 2 ? " et al." : "")
                : "Chưa rõ tác giả"}{" "}
              · {paper.publicationYear ?? "Không rõ năm"}
              {paper.journalName ? ` · ${paper.journalName}` : ""}
            </p>
          </div>

          <span
            className={`shrink-0 inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${paper.hasFullTextEvidence
                ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                : "border-amber-500/25 bg-amber-500/10 text-amber-800 dark:text-amber-300"
              }`}
          >
            {paper.hasFullTextEvidence ? "Có toàn văn" : "Chỉ có tóm tắt"}
          </span>
        </div>

        {/* Secondary Themes & Tags (clickable to filter) */}
        {(secondaryThemes.length > 0 || paper.tags.length > 0) && (
          <div className="flex flex-wrap items-center gap-1.5">
            {secondaryThemes.map((th) => (
              <button
                key={th}
                type="button"
                onClick={() => setSelectedTopic((curr) => (curr === th ? "ALL" : th))}
                title={`Lọc theo chủ đề: ${th}`}
                className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${selectedTopic === th
                    ? "border-primary/40 bg-primary/10 text-primary"
                    : "border-border/70 bg-muted/55 text-foreground/85 hover:border-border hover:bg-muted"
                  }`}
              >
                {th}
              </button>
            ))}
            {paper.tags.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => setSelectedTag((curr) => (curr === tag ? "ALL" : tag))}
                title={`Lọc theo từ khóa: #${tag}`}
                className={`rounded-md px-2 py-0.5 text-[11px] transition-colors ${selectedTag === tag
                    ? "bg-primary/10 text-primary font-medium"
                    : "bg-muted/40 text-muted-foreground hover:bg-muted hover:text-foreground"
                  }`}
              >
                #{tag}
              </button>
            ))}
          </div>
        )}

        {isEditingTags && !readOnly && (
          <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-2 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={collectionDraft}
                onChange={(e) => setCollectionDraft(e.target.value)}
                placeholder="Tên cụm chủ đề (vd: LLM Assessment)"
                className="h-8 rounded-md border border-border bg-background px-2.5 text-xs"
              />
              <input
                type="text"
                value={tagDraft}
                onChange={(e) => setTagDraft(e.target.value)}
                placeholder="Từ khóa cách nhau bởi dấu phẩy"
                className="h-8 rounded-md border border-border bg-background px-2.5 text-xs"
              />
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                className="h-7 text-xs"
                disabled={command.isPending}
                onClick={() => void savePaperOrganization(paper)}
              >
                Lưu chủ đề &amp; từ khóa
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 text-xs"
                onClick={() => setEditingTagsPaperId(null)}
              >
                Hủy
              </Button>
            </div>
          </div>
        )}

        {/* Extracted Methodology / Findings / Limitations Summary */}
        {(paper.methodologies.length > 0 ||
          paper.claims.length > 0 ||
          paper.limitations.length > 0) && (
            <div className="border-l-2 border-border/90 pl-3 py-0.5 text-xs space-y-1">
              {paper.methodologies[0] && (
                <p className="truncate">
                  <strong className="font-medium text-foreground">Phương pháp:</strong>{" "}
                  <span className="text-muted-foreground">{paper.methodologies[0]}</span>
                </p>
              )}
              {paper.claims[0] && (
                <p className="line-clamp-2 leading-relaxed">
                  <strong className="font-medium text-foreground">Phát hiện:</strong>{" "}
                  <span className="text-muted-foreground">{paper.claims[0]}</span>
                </p>
              )}
              {paper.limitations[0] && (
                <p className="line-clamp-1 text-amber-800 dark:text-amber-300">
                  <strong className="font-medium">Hạn chế:</strong> {paper.limitations[0]}
                </p>
              )}
            </div>
          )}

        {/* Actions Footer: pinned to card bottom for uniform alignment */}
        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-border/60">
          <Button
            type="button"
            size="sm"
            variant={isSelected ? "default" : "outline"}
            className="h-8 px-2.5 text-xs gap-1.5"
            onClick={() => toggleComparePaper(paper.paperId)}
          >
            <GitCompare className="h-3.5 w-3.5" />
            <span>{isSelected ? "Đang so sánh" : "So sánh"}</span>
          </Button>

          <div className="flex items-center gap-1">
            <Button size="sm" variant="ghost" className="h-8 px-2.5 text-xs" asChild>
              <Link
                to={`/projects/${encodeURIComponent(projectId)}?${new URLSearchParams(
                  readOnly || paper.extractionCount > 0
                    ? { tab: "papers", view: "evidence", paper: paper.paperId, from: "clusters" }
                    : { tab: "papers", view: "evidence", extract: paper.paperId, paper: paper.paperId, from: "clusters" },
                )}`}
              >
                {readOnly || paper.extractionCount > 0 ? "Minh chứng" : "Trích xuất"}
                <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
              </Link>
            </Button>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8 text-muted-foreground hover:text-foreground"
                  aria-label="Thao tác khác cho bài báo"
                >
                  <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                {onOpenPaper && (
                  <DropdownMenuItem onSelect={() => onOpenPaper(paper.paperId)}>
                    <BookOpen className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                    <span>Đọc bài báo</span>
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onSelect={() => void copyCitation(paper)}>
                  {copiedCiteId === paper.paperId ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <FileCode2 className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                  )}
                  <span className="truncate font-mono text-xs">\cite&#123;{citeKey}&#125;</span>
                </DropdownMenuItem>
                {!readOnly && (
                  <DropdownMenuItem
                    onSelect={() => {
                      setEditingTagsPaperId(isEditingTags ? null : paper.paperId);
                      setTagDraft(paper.tags.join(", "));
                      setCollectionDraft(paper.collectionName ?? "");
                    }}
                  >
                    <Tag className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                    <span>{isEditingTags ? "Đóng chỉnh sửa chủ đề" : "Chỉnh sửa chủ đề / từ khóa"}</span>
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </>
    );

    if (compactEmbedded) {
      return (
        <article
          key={paper.paperId}
          className="flex flex-1 flex-col gap-3 p-4 min-w-0"
        >
          {body}
        </article>
      );
    }

    return (
      <article
        key={paper.paperId}
        className={`flex flex-col gap-3 rounded-lg border p-4 min-w-0 transition-colors ${isSelected
            ? "border-primary bg-primary/[0.04] ring-1 ring-primary/25"
            : "border-border/80 bg-background hover:border-border"
          }`}
      >
        {body}
      </article>
    );
  };

  return (
    <div className="literature-clusters-root space-y-4 min-w-0" data-no-i18n>
      {/* Compact Single-Row Toolbar + Collapsible Filter Popover */}
      <header className="literature-clusters-toolbar rounded-lg border border-border bg-[var(--pw-sidebar,hsl(var(--muted)/0.35))] px-3.5 py-2.5 space-y-2.5">
        <div className="literature-clusters-filters flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5 font-semibold text-foreground tabular-nums">
              <FolderKanban className="h-3.5 w-3.5 text-primary shrink-0" />
              {hasActiveFilters
                ? `${filteredPapers.length}/${papers.length} tài liệu đã chấp nhận`
                : `${papers.length} tài liệu đã chấp nhận`}
              <span className="text-muted-foreground font-normal">· {clusters.length} cụm</span>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 flex-1 sm:flex-initial justify-end min-w-0">
            <div className="relative flex-1 sm:flex-initial sm:w-72 md:w-80 min-w-[220px]">
              <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm tiêu đề, tác giả, phương pháp…"
                className="h-9 w-full rounded-lg border border-border bg-background pl-8 pr-3 text-xs text-foreground placeholder:text-muted-foreground"
                aria-label="Tìm kiếm trong phân tích tài liệu"
              />
            </div>

            <div className="literature-clusters-groupby inline-flex items-center gap-1.5 shrink-0">
              <label
                htmlFor={`clusters-groupby-${projectId}`}
                className="text-xs text-muted-foreground whitespace-nowrap font-medium"
              >
                Nhóm theo:
              </label>
              <select
                id={`clusters-groupby-${projectId}`}
                value={groupBy}
                onChange={(e) => setGroupBy(e.target.value as GroupByMode)}
                className="h-9 rounded-lg border border-border bg-background pl-2.5 pr-7 text-xs font-medium text-foreground"
                aria-label="Nhóm tài liệu theo"
              >
                <option value="topic">Chủ đề</option>
                <option value="methodology">Phương pháp</option>
                <option value="question">Câu hỏi NC</option>
                <option value="tag">Từ khóa / Tag</option>
              </select>
            </div>

            <div className="relative" ref={filterPopoverRef}>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9 gap-1.5 px-3 text-xs font-medium bg-background"
                aria-expanded={filtersOpen}
                aria-haspopup="dialog"
                onClick={() => setFiltersOpen(open => !open)}
              >
                <Filter className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                <span>Bộ lọc</span>
                {activeFilterCount > 0 && (
                  <span className="inline-flex min-w-[18px] h-[18px] items-center justify-center rounded-full bg-primary px-1 text-[11px] font-semibold text-primary-foreground tabular-nums">
                    {activeFilterCount}
                  </span>
                )}
              </Button>

              {filtersOpen && (
                <div
                  role="dialog"
                  aria-label="Lọc cụm tài liệu"
                  className="absolute right-0 top-[calc(100%+6px)] z-40 w-[min(19rem,calc(100vw-2rem))] rounded-xl border border-border bg-popover p-3.5 text-popover-foreground shadow-float space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-foreground">Lọc tài liệu</span>
                    {activeFilterCount > 0 && (
                      <button
                        type="button"
                        onClick={clearFilters}
                        className="text-xs font-medium text-primary hover:underline"
                      >
                        Đặt lại
                      </button>
                    )}
                  </div>

                  <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                    <span>Chủ đề</span>
                    <select
                      value={selectedTopic}
                      onChange={(e) => setSelectedTopic(e.target.value)}
                      className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs font-normal text-foreground"
                      aria-label="Lọc theo chủ đề"
                    >
                      <option value="ALL">Tất cả chủ đề ({allTopics.length})</option>
                      {allTopics.map((topic) => (
                        <option key={topic} value={topic}>{topic}</option>
                      ))}
                    </select>
                  </label>

                  <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                    <span>Phương pháp</span>
                    <select
                      value={selectedMethod}
                      onChange={(e) => setSelectedMethod(e.target.value)}
                      className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs font-normal text-foreground"
                      aria-label="Lọc theo phương pháp"
                    >
                      <option value="ALL">Tất cả phương pháp ({allMethods.length})</option>
                      {allMethods.map((method) => (
                        <option key={method} value={method}>{method}</option>
                      ))}
                    </select>
                  </label>

                  <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                    <span>Câu hỏi nghiên cứu</span>
                    <select
                      value={selectedQuestionId}
                      onChange={(e) => setSelectedQuestionId(e.target.value)}
                      className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs font-normal text-foreground"
                      aria-label="Lọc theo câu hỏi nghiên cứu"
                    >
                      <option value="ALL">Tất cả câu hỏi ({allQuestions.length})</option>
                      {allQuestions.map((rq) => (
                        <option key={rq.id} value={rq.id}>{rq.text.slice(0, 60)}</option>
                      ))}
                    </select>
                  </label>

                  {allTags.length > 0 && (
                    <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                      <span>Từ khóa / Tag</span>
                      <select
                        value={selectedTag}
                        onChange={(e) => setSelectedTag(e.target.value)}
                        className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs font-normal text-foreground"
                        aria-label="Lọc theo từ khóa"
                      >
                        <option value="ALL">Tất cả từ khóa ({allTags.length})</option>
                        {allTags.map((tag) => (
                          <option key={tag} value={tag}>#{tag}</option>
                        ))}
                      </select>
                    </label>
                  )}

                  <div className="flex justify-end pt-1">
                    <Button type="button" size="sm" className="h-8 px-3 text-xs" onClick={() => setFiltersOpen(false)}>
                      Xong
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {activeChips.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-border/60 text-xs">
            {activeChips.map(chip => (
              <button
                key={chip.key}
                type="button"
                onClick={chip.onClear}
                className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-0.5 text-xs text-foreground hover:bg-muted"
              >
                <span>{chip.label}</span>
                <X className="h-3 w-3 shrink-0" aria-hidden="true" />
              </button>
            ))}
            {activeChips.length > 1 && (
              <button
                type="button"
                onClick={clearFilters}
                className="ml-1 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
              >
                Xóa bộ lọc
              </button>
            )}
          </div>
        )}
      </header>

      {/* Side-by-Side Paper Comparison Panel */}
      {comparedPapers.length > 0 && (
        <section
          className="rounded-lg border border-primary/35 bg-[hsl(var(--content-bg))] p-4 space-y-3.5"
          aria-label="So sánh đối chiếu tài liệu"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <GitCompare className="h-4 w-4 text-primary" />
              <h3 className="text-sm font-semibold text-foreground">
                So sánh đối chiếu tài liệu ({comparedPapers.length}/5 đã chọn)
              </h3>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 text-xs"
                onClick={() => setSelectedPaperIds([])}
              >
                Xóa so sánh
              </Button>
            </div>
          </div>

          {/* Methodological Comparability Guardrail */}
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/[0.06] px-3.5 py-2.5 text-xs text-amber-950 dark:text-amber-200 flex items-start gap-2.5">
            <Scale className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="font-semibold">
                Lưu ý tính tương đương phương pháp &amp; dữ liệu
              </p>
              <p className="leading-relaxed">
                {comparabilityNotice?.differentConditions
                  ? `Các nghiên cứu đang chọn có ${comparabilityNotice.methodCount || "nhiều"} mô tả phương pháp và ${comparabilityNotice.populationCount || "nhiều"} tập dữ liệu/đối tượng khác nhau. Không nên kết luận một phương pháp vượt trội tuyệt đối khi dữ liệu đánh giá, cỡ mẫu hoặc điều kiện thực nghiệm không tương đương.`
                  : "Khi đối chiếu kết quả giữa các nghiên cứu, cần kiểm tra bộ dữ liệu đánh giá, cỡ mẫu và thước đo có tương đương nhau trước khi so sánh xếp hạng."}
                {comparabilityNotice?.hasAbstractOnly
                  ? " Lưu ý: Ít nhất một tài liệu hiện mới dựa trên tóm tắt và chưa có bằng chứng toàn văn."
                  : ""}
              </p>
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-border/80">
            <table className="w-full min-w-[720px] border-collapse text-xs">
              <thead>
                <tr className="border-b border-border/80 bg-muted/40 text-left">
                  <th className="w-40 p-3 font-semibold text-muted-foreground">
                    Tiêu chí
                  </th>
                  {comparedPapers.map((p) => {
                    const citeKey = buildCitationKey(p.title, p.authors, p.publicationYear);
                    return (
                      <th key={p.paperId} className="p-3 align-top min-w-[220px] border-l border-border/60">
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => onOpenPaper?.(p.paperId)}
                            className="text-left font-semibold text-foreground hover:text-primary hover:underline line-clamp-2"
                          >
                            {p.title}
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleComparePaper(p.paperId)}
                            className="text-[11px] text-muted-foreground hover:text-destructive shrink-0"
                            title="Bỏ khỏi so sánh"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] font-normal text-muted-foreground">
                          <span>{p.publicationYear ?? "Không rõ năm"}</span>
                          {p.journalName && <span>· {p.journalName}</span>}
                          <code className="rounded bg-muted px-1 py-0.5 text-[10px] font-mono text-primary">
                            \cite&#123;{citeKey}&#125;
                          </code>
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                <tr>
                  <td className="p-3 font-semibold text-muted-foreground align-top">
                    Phạm vi bằng chứng
                  </td>
                  {comparedPapers.map((p) => {
                    const aiReadPdf = !p.hasFullTextEvidence && (p.aiProfile?.sourceKind === "open_access_pdf" || p.aiProfile?.sourceKind === "uploaded_pdf");
                    return (
                      <td key={p.paperId} className="p-3 align-top border-l border-border/60">
                        <span
                          className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium ${p.hasFullTextEvidence
                              ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                              : aiReadPdf
                                ? "bg-blue-500/12 text-blue-700 dark:text-blue-300"
                                : "bg-amber-500/15 text-amber-800 dark:text-amber-300"
                            }`}
                        >
                          {p.hasFullTextEvidence ? (
                            <CheckCircle2 className="h-3 w-3" />
                          ) : (
                            <ShieldAlert className="h-3 w-3" />
                          )}
                          {p.hasFullTextEvidence
                            ? "Bằng chứng toàn văn"
                            : aiReadPdf
                              ? "AI đọc từ PDF · Chưa kiểm chứng"
                              : "Chỉ từ tóm tắt"}
                        </span>
                        <span className="ml-2 text-[11px] text-muted-foreground tabular-nums">
                          ({p.verifiedCount}/{p.extractionCount} đã kiểm chứng)
                        </span>
                      </td>
                    );
                  })}
                </tr>
                <tr>
                  <td className="p-3 font-semibold text-muted-foreground align-top">
                    Vấn đề &amp; Luận điểm chính
                  </td>
                  {comparedPapers.map((p) => (
                    <td key={p.paperId} className="p-3 align-top border-l border-border/60">
                      {p.claims.length > 0 ? (
                        <ul className="list-disc pl-4 space-y-1 text-foreground">
                          {p.claims.map((c, idx) => (
                            <li key={idx}>{c}</li>
                          ))}
                        </ul>
                      ) : p.aiProfile?.summary ? (
                        <div className="space-y-1">
                          <span className="block text-[10.5px] font-medium text-amber-700 dark:text-amber-400">
                            Tham khảo AI · Chưa kiểm chứng
                          </span>
                          <p className="leading-relaxed text-foreground/90">{p.aiProfile.summary}</p>
                        </div>
                      ) : (
                        <p className="text-muted-foreground italic line-clamp-4">
                          {p.abstractText || "Chưa có luận điểm nào được trích xuất."}
                        </p>
                      )}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="p-3 font-semibold text-muted-foreground align-top">
                    Phương pháp
                  </td>
                  {comparedPapers.map((p) => (
                    <td key={p.paperId} className="p-3 align-top border-l border-border/60">
                      {p.methodologies.length > 0 ? (
                        <ul className="list-disc pl-4 space-y-1 text-foreground">
                          {p.methodologies.map((m, idx) => (
                            <li key={idx}>{m}</li>
                          ))}
                        </ul>
                      ) : p.aiProfile && p.aiProfile.methods.length > 0 ? (
                        <div className="space-y-1">
                          <span className="block text-[10.5px] font-medium text-amber-700 dark:text-amber-400">
                            Tham khảo AI · Chưa kiểm chứng
                          </span>
                          <ul className="list-disc pl-4 space-y-1 text-foreground/85">
                            {p.aiProfile.methods.map((m, idx) => (
                              <li key={idx}>{m}</li>
                            ))}
                          </ul>
                        </div>
                      ) : (
                        <span className="text-muted-foreground italic">Chưa trích xuất</span>
                      )}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="p-3 font-semibold text-muted-foreground align-top">
                    Bộ dữ liệu / Đối tượng
                  </td>
                  {comparedPapers.map((p) => (
                    <td key={p.paperId} className="p-3 align-top border-l border-border/60">
                      {p.populations.length > 0 ? (
                        <ul className="list-disc pl-4 space-y-1 text-foreground">
                          {p.populations.map((pop, idx) => (
                            <li key={idx}>{pop}</li>
                          ))}
                        </ul>
                      ) : p.aiProfile && p.aiProfile.dataset.length > 0 ? (
                        <div className="space-y-1">
                          <span className="block text-[10.5px] font-medium text-amber-700 dark:text-amber-400">
                            Tham khảo AI · Chưa kiểm chứng
                          </span>
                          <ul className="list-disc pl-4 space-y-1 text-foreground/85">
                            {p.aiProfile.dataset.map((d, idx) => (
                              <li key={idx}>{d}</li>
                            ))}
                          </ul>
                        </div>
                      ) : (
                        <span className="text-muted-foreground italic">Chưa ghi nhận trong trích xuất</span>
                      )}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="p-3 font-semibold text-muted-foreground align-top">
                    Kết quả &amp; Phát hiện chính
                  </td>
                  {comparedPapers.map((p) => (
                    <td key={p.paperId} className="p-3 align-top border-l border-border/60">
                      {p.results.length > 0 ? (
                        <ul className="list-disc pl-4 space-y-1 text-foreground">
                          {p.results.map((r, idx) => (
                            <li key={idx}>{r}</li>
                          ))}
                        </ul>
                      ) : p.aiProfile && p.aiProfile.findings.length > 0 ? (
                        <div className="space-y-1">
                          <span className="block text-[10.5px] font-medium text-amber-700 dark:text-amber-400">
                            Tham khảo AI · Chưa kiểm chứng
                          </span>
                          <ul className="list-disc pl-4 space-y-1 text-foreground/85">
                            {p.aiProfile.findings.map((f, idx) => (
                              <li key={idx}>{f}</li>
                            ))}
                          </ul>
                        </div>
                      ) : (
                        <span className="text-muted-foreground italic">Trích xuất minh chứng để đối chiếu kết quả</span>
                      )}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="p-3 font-semibold text-muted-foreground align-top">
                    Hạn chế &amp; Khoảng trống
                  </td>
                  {comparedPapers.map((p) => (
                    <td key={p.paperId} className="p-3 align-top border-l border-border/60">
                      {p.limitations.length > 0 ? (
                        <ul className="list-disc pl-4 space-y-1 text-amber-800 dark:text-amber-300">
                          {p.limitations.map((lim, idx) => (
                            <li key={idx}>{lim}</li>
                          ))}
                        </ul>
                      ) : p.aiProfile && p.aiProfile.limitations.length > 0 ? (
                        <div className="space-y-1">
                          <span className="block text-[10.5px] font-medium text-amber-700 dark:text-amber-400">
                            Tham khảo AI · Chưa kiểm chứng
                          </span>
                          <ul className="list-disc pl-4 space-y-1 text-amber-800/90 dark:text-amber-300/90">
                            {p.aiProfile.limitations.map((lim, idx) => (
                              <li key={idx}>{lim}</li>
                            ))}
                          </ul>
                        </div>
                      ) : (
                        <span className="text-muted-foreground italic">Chưa ghi nhận</span>
                      )}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="p-3 font-semibold text-muted-foreground align-top">
                    Thao tác truy vết
                  </td>
                  {comparedPapers.map((p) => (
                    <td key={p.paperId} className="p-3 align-top border-l border-border/60">
                      <div className="flex flex-wrap gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-[11px]"
                          onClick={() => void copyCitation(p)}
                        >
                          <FileCode2 className="mr-1 h-3 w-3" />
                          {copiedCiteId === p.paperId ? "Đã sao chép" : "Sao chép \\cite"}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-[11px]"
                          asChild
                        >
                          <Link
                            to={`/projects/${encodeURIComponent(projectId)}?${new URLSearchParams(
                              readOnly || p.extractionCount > 0
                                ? { tab: "papers", view: "evidence", paper: p.paperId, from: "clusters" }
                                : { tab: "papers", view: "evidence", extract: p.paperId, paper: p.paperId, from: "clusters" },
                            )}`}
                          >
                            <FileText className="mr-1 h-3 w-3" />
                            {readOnly || p.extractionCount > 0 ? "Xem minh chứng" : "Trích xuất minh chứng"}
                          </Link>
                        </Button>
                      </div>
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Contextual Empty Evidence Guidance */}
      {papers.length > 0 && papers.every(item => item.verifiedCount === 0) && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/[0.06] px-3.5 py-2.5 text-xs"
        >
          <p className="text-foreground">
            Chưa có bằng chứng đã kiểm chứng. Hãy hoàn thành trích xuất và kiểm chứng tài liệu trước khi so sánh.
          </p>
          <Button size="sm" variant="outline" className="h-8 shrink-0 bg-background text-xs" asChild>
            <Link to={`/projects/${encodeURIComponent(projectId)}?tab=gaps&research=evidence`}>
              <FileText className="mr-1.5 h-3.5 w-3.5" />
              Đi tới trích xuất &amp; kiểm chứng
            </Link>
          </Button>
        </div>
      )}

      {/* Topic Clusters Grid */}
      {papers.length === 0 ? (
        <div className="mx-auto max-w-lg rounded-lg border border-dashed border-border bg-[hsl(var(--content-bg))] p-8 text-center space-y-3">
          <BookOpen className="h-7 w-7 text-muted-foreground mx-auto" />
          <h3 className="text-sm font-semibold text-foreground">
            Chưa có tài liệu được chấp nhận
          </h3>
          <p className="text-xs text-muted-foreground">Hoàn tất sàng lọc để đưa tài liệu vào phân tích.</p>
          <Button size="sm" variant="outline" asChild>
            <Link to={`/projects/${encodeURIComponent(projectId)}?tab=papers&view=queue`}>
              <BookOpen className="mr-1.5 h-3.5 w-3.5" />
              Mở hàng đợi đánh giá
            </Link>
          </Button>
        </div>
      ) : clusters.length === 0 ? (
        <div className="mx-auto max-w-lg rounded-lg border border-dashed border-border bg-[hsl(var(--content-bg))] p-8 text-center space-y-2">
          <BookOpen className="h-7 w-7 text-muted-foreground mx-auto" />
          <h3 className="text-sm font-semibold text-foreground">Không có tài liệu phù hợp</h3>
          <p className="text-xs text-muted-foreground">
            Thử đổi từ khóa hoặc xóa bộ lọc để xem các tài liệu đã được chấp nhận.
          </p>
        </div>
      ) : (
        (() => {
          const singlePaperClusterCount = clusters.filter((c) => c.papers.length === 1).length;
          return (
            <div
              className={`literature-clusters-grid ${clusters.length === 1 ? "literature-clusters-grid--single" : ""
                }`}
            >
              {clusters.map((cluster) => {
                const singlePaper = cluster.papers.length === 1 ? cluster.papers[0] : undefined;
                const isSinglePaper = Boolean(singlePaper);
                const isWideCluster = !isSinglePaper || singlePaperClusterCount === 1;
                const singleSelected = singlePaper && selectedPaperIds.includes(singlePaper.paperId);

                return (
                  <section
                    key={cluster.key}
                    className={`literature-cluster-panel flex flex-col rounded-[10px] border bg-[hsl(var(--content-bg))] overflow-hidden min-w-0 transition-colors ${isWideCluster ? "literature-cluster-panel--wide" : ""
                      } ${singleSelected
                        ? "border-primary bg-primary/[0.025] ring-1 ring-primary/25"
                        : "border-border"
                      }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border/70 bg-[var(--pw-sidebar,hsl(var(--muted)/0.35))] px-4 py-2.5">
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="inline-flex items-center gap-1.5 rounded-md bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
                            {groupBy === "topic" && <Layers className="h-3.5 w-3.5 shrink-0" />}
                            {groupBy === "methodology" && <Compass className="h-3.5 w-3.5 shrink-0" />}
                            {groupBy === "question" && <HelpCircle className="h-3.5 w-3.5 shrink-0" />}
                            {groupBy === "tag" && <Tag className="h-3.5 w-3.5 shrink-0" />}
                            <span className="truncate max-w-[36ch]">{cluster.label}</span>
                          </span>
                          <span className="text-xs text-muted-foreground tabular-nums">
                            {cluster.papers.length} tài liệu · {cluster.verifiedCount} bằng chứng đã kiểm chứng
                          </span>
                        </div>
                        {cluster.methods.length > 0 && (
                          <p className="text-xs text-muted-foreground">
                            <strong className="font-medium text-foreground">Phương pháp trong cụm:</strong>{" "}
                            {cluster.methods.slice(0, 4).join(" · ")}
                          </p>
                        )}
                      </div>

                      {cluster.papers.length >= 2 && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 shrink-0 bg-background text-xs gap-1.5"
                          onClick={() =>
                            setSelectedPaperIds(cluster.papers.slice(0, 5).map((p) => p.paperId))
                          }
                        >
                          <GitCompare className="h-3.5 w-3.5 text-primary" />
                          So sánh cụm ({Math.min(cluster.papers.length, 5)})
                        </Button>
                      )}
                    </div>

                    {/* Papers inside this Cluster */}
                    {singlePaper ? (
                      renderPaperContent(singlePaper, true, cluster.label)
                    ) : (
                      <div className="literature-cluster-papers p-4">
                        {cluster.papers.map((paper) => renderPaperContent(paper, false, cluster.label))}
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
          );
        })()
      )}
    </div>
  );
}
