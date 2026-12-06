import { queryOptions } from "@tanstack/react-query";
import { emptyResearchClassification, TECHNICAL_SKILLS, type ResearchClassificationInput } from "@trend/shared-types";
import { api } from "@/services/api-client";

export type ResearchCatalogOption = { id: string; name: string; context: string; contextVi?: string; source: string; labelVi?: string | null };

export function selectedResearchCatalogOptions(level: string, ids: string[]) {
  return queryOptions({
    queryKey: ["research-catalog", "selected", level, ids],
    queryFn: async (): Promise<ResearchCatalogOption[]> => level === "skill"
      ? TECHNICAL_SKILLS.map(skill => ({ id: skill.id, name: skill.label, context: skill.kind, source: "LUMIGAP" }))
      : (await api.get<{ data: ResearchCatalogOption[] }>("/research-catalog", { params: { level, ids: ids.join(",") } })).data.data,
    enabled: ids.length > 0,
    staleTime: 300_000,
  });
}

/** Recover optional local drafts without trusting their object shape. Server validation stays authoritative. */
export function classificationInput(value?: ResearchClassificationInput): ResearchClassificationInput {
  if (!value || typeof value !== "object") return emptyResearchClassification();
  const ids = (values: unknown, max: number) => Array.isArray(values) ? [...new Set(values.filter((id): id is string => typeof id === "string" && id.length > 0 && id.length <= 120))].slice(0, max) : [];
  return { nodeIds: ids(value.nodeIds, 20), keywordIds: ids(value.keywordIds, 30), skillIds: ids(value.skillIds, 30) };
}
