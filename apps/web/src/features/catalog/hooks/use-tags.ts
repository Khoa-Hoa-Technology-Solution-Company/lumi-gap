import { useCallback, useEffect, useRef } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { TagRuleInput, TagSuggestionStatus } from "@trend/shared-types";
import {
  tagsApi,
  type CreateTagInput,
  type TagListParams,
  type TagPapersParams,
  type UpdateTagInput,
} from "../api/catalog.api";

export const tagKeys = {
  all: ["admin", "tags"] as const,
  list: (params: TagListParams) => ["admin", "tags", "list", params] as const,
  detail: (id?: string) => ["admin", "tags", "detail", id] as const,
  preview: (id?: string) => ["admin", "tags", "preview", id] as const,
  papers: (id: string | undefined, params: TagPapersParams) => ["admin", "tags", "papers", id, params] as const,
  suggestions: (status: TagSuggestionStatus) => ["admin", "tags", "suggestions", status] as const,
  deleteImpact: (id?: string) => ["admin", "tags", "delete-impact", id] as const,
};

export function useAdminTags(params: TagListParams) {
  return useQuery({
    queryKey: tagKeys.list(params),
    queryFn: () => tagsApi.list(params),
    placeholderData: keepPreviousData,
  });
}

export function useAdminTag(id?: string) {
  return useQuery({
    queryKey: tagKeys.detail(id),
    queryFn: () => tagsApi.get(id!),
    enabled: Boolean(id),
  });
}

export function useTagPreview(id?: string) {
  return useQuery({
    queryKey: tagKeys.preview(id),
    queryFn: () => tagsApi.preview(id!),
    enabled: Boolean(id),
  });
}

export function useTagPapers(id: string | undefined, params: TagPapersParams) {
  return useQuery({
    queryKey: tagKeys.papers(id, params),
    queryFn: () => tagsApi.papers(id!, params),
    enabled: Boolean(id),
    placeholderData: keepPreviousData,
  });
}

/** Tag state (paper counts, previews, member papers) changes after the background re-tagging job. */
function useInvalidateTags() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: tagKeys.all });
}

export function useCreateTag() {
  const invalidate = useInvalidateTags();
  return useMutation({
    mutationFn: (input: CreateTagInput) => tagsApi.create(input),
    onSuccess: invalidate,
  });
}

export function useUpdateTag() {
  const invalidate = useInvalidateTags();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateTagInput }) => tagsApi.update(id, input),
    onSuccess: invalidate,
  });
}

export function useReplaceTagRules() {
  const invalidate = useInvalidateTags();
  return useMutation({
    mutationFn: ({ id, rules }: { id: string; rules: TagRuleInput[] }) => tagsApi.replaceRules(id, rules),
    onSuccess: invalidate,
  });
}

export function useArchiveTag() {
  const invalidate = useInvalidateTags();
  return useMutation({ mutationFn: (id: string) => tagsApi.archive(id), onSuccess: invalidate });
}

/** What permanently deleting a tag would remove; loaded only while the delete dialog is open. */
export function useTagDeleteImpact(id: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: tagKeys.deleteImpact(id),
    queryFn: () => tagsApi.deleteImpact(id!),
    enabled: Boolean(id) && enabled,
    staleTime: 0,
  });
}

export function useDeleteTagPermanently() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, confirmName }: { id: string; confirmName: string }) => tagsApi.deletePermanently(id, confirmName),
    onSuccess: (_result, { id }) => {
      // Drop the deleted tag's own queries so nothing refetches a 404, then refresh lists and stats.
      qc.removeQueries({ queryKey: tagKeys.detail(id) });
      qc.removeQueries({ queryKey: tagKeys.preview(id) });
      qc.removeQueries({ queryKey: tagKeys.deleteImpact(id) });
      void qc.invalidateQueries({ queryKey: tagKeys.all });
      void qc.invalidateQueries({ queryKey: ["admin", "taxonomy"] });
    },
  });
}

export function useApplyTag() {
  const invalidate = useInvalidateTags();
  return useMutation({ mutationFn: (id: string) => tagsApi.apply(id), onSuccess: invalidate });
}

export function useApplyAllTags() {
  const invalidate = useInvalidateTags();
  return useMutation({ mutationFn: () => tagsApi.applyAll(), onSuccess: invalidate });
}

/** One tag per selected taxonomy node (step 1 of tag automation: no LLM, admin-picked). */
export function useCreateTagsFromTaxonomy() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (nodeIds: string[]) => tagsApi.createFromTaxonomy(nodeIds),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: tagKeys.all });
      void qc.invalidateQueries({ queryKey: ["admin", "taxonomy"] });
    },
  });
}

export function useTagSuggestions(status: TagSuggestionStatus = "pending") {
  return useQuery({ queryKey: tagKeys.suggestions(status), queryFn: () => tagsApi.suggestions(status) });
}

export function useRefreshTagSuggestions() {
  return useMutation({ mutationFn: () => tagsApi.refreshSuggestions() });
}

export function useAcceptTagSuggestion() {
  const invalidate = useInvalidateTags();
  return useMutation({
    mutationFn: ({ id, name }: { id: string; name?: string }) => tagsApi.acceptSuggestion(id, name),
    onSuccess: invalidate,
  });
}

export function useMergeTagSuggestion() {
  const invalidate = useInvalidateTags();
  return useMutation({
    mutationFn: ({ id, tagId }: { id: string; tagId: string }) => tagsApi.mergeSuggestion(id, tagId),
    onSuccess: invalidate,
  });
}

export function useDismissTagSuggestion() {
  const invalidate = useInvalidateTags();
  return useMutation({ mutationFn: (id: string) => tagsApi.dismissSuggestion(id), onSuccess: invalidate });
}

export function useRestoreTagSuggestion() {
  const invalidate = useInvalidateTags();
  return useMutation({ mutationFn: (id: string) => tagsApi.restoreSuggestion(id), onSuccess: invalidate });
}

export function useAddTagPapers() {
  const invalidate = useInvalidateTags();
  return useMutation({
    mutationFn: ({ id, paperIds }: { id: string; paperIds: string[] }) => tagsApi.addPapers(id, paperIds),
    onSuccess: invalidate,
  });
}

export function useRemoveTagPaper() {
  const invalidate = useInvalidateTags();
  return useMutation({
    mutationFn: ({ id, paperId }: { id: string; paperId: string }) => tagsApi.removePaper(id, paperId),
    onSuccess: invalidate,
  });
}

export function useUnblockTagPaper() {
  const invalidate = useInvalidateTags();
  return useMutation({
    mutationFn: ({ id, paperId }: { id: string; paperId: string }) => tagsApi.unblockPaper(id, paperId),
    onSuccess: invalidate,
  });
}

/**
 * Creating a tag, replacing rules or changing status re-tags papers in a background worker.
 * `schedule()` refetches every tag query once the worker has had a moment to finish.
 */
export function useDelayedTagRefresh(delayMs = 3000) {
  const qc = useQueryClient();
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach((timer) => window.clearTimeout(timer)), []);
  return useCallback(() => {
    timers.current.push(window.setTimeout(() => { void qc.invalidateQueries({ queryKey: tagKeys.all }); }, delayMs));
  }, [qc, delayMs]);
}
