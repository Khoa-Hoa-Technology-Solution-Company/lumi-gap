import { api } from "@/services/api-client";
import type { AssignMentorTaskInput, AssignMentorTaskResult, GuidanceTaskState, MentorGuidanceSection, ProjectChatReference, ProjectChatReferenceCard, ReviewMentorTaskResultInput } from "@trend/shared-types";
import type { AcceptMentorTaskProposalInput, AcceptMentorTaskProposalResult, MentorResourceInbox, MentorResourceInboxQuery, MentorPaperShareInput, MentorAssignedTask, MentorAccessWorkspace, MentorAccessPage, MentorSharedResource, MentorShareInput, MentorResourceKind, MentorPolicyInput, MentorFeedback, MentorAgreement, ProgressMetricsPreview, ProgressPeriodPreset, ReportMentorTaskResultInput } from "@trend/shared-types";
import { openAuthenticatedSseStream, resolveProjectApiUrl } from "../utils/sse-stream";

export interface MentorChatStreamEvent {
  type: "ready" | "message.created" | "read.updated";
  projectId: string;
  mentorUserId?: string;
  accessId?: string;
  messageId?: string;
  occurredAt: string;
}

function parseMentorSseFrame(frame: string): MentorChatStreamEvent | null {
  const dataLine = frame.split("\n").find(line => line.startsWith("data:"));
  if (!dataLine) return null;
  try {
    return JSON.parse(dataLine.slice("data:".length).trim()) as MentorChatStreamEvent;
  } catch {
    return null;
  }
}
const base = (id: string) => `/projects/${encodeURIComponent(id)}/mentor-access`;
const get = async <T>(id: string, suffix = "", params?: object, signal?: AbortSignal): Promise<T> => (await api.get(`${base(id)}${suffix}`, { params, signal })).data.data;
const send = async (id: string, suffix: string, body: unknown, method = "post") => (await api.request({ url: `${base(id)}${suffix}`, method, data: body })).data.data;
export const mentorAccessApi = {
  inbox: async (page = 1, query: MentorResourceInboxQuery = {}): Promise<MentorResourceInbox> => (await api.get("/projects/academic-support/resources", { params: { page, ...query }, timeout: 20000 })).data.data,
  sharePaper: (id: string, accessId: string, body: MentorPaperShareInput): Promise<MentorSharedResource> => send(id, `/${accessId}/shares`, body),
  paperShares: (id: string, paperId: string, page = 1) => get<MentorAccessPage<{ accessId: string; mentorName: string; resource: import("@trend/shared-types").MentorResourceSummary }>>(id, `/papers/${encodeURIComponent(paperId)}/shares`, { page }),
  tasks: (id: string, page = 1) => get<MentorAccessPage<MentorAssignedTask>>(id, "/tasks", { page }),
  progressMetrics: (id: string, query: { preset?: ProgressPeriodPreset; from?: string; to?: string; accessId?: string } = {}) => get<ProgressMetricsPreview>(id, "/progress-metrics", query),
  workspace: (id: string, page = 1, activeOnly = false, accessId?: string) => get<MentorAccessWorkspace>(id, "", { page, ...(activeOnly ? { activeOnly: "true" } : {}), ...(accessId ? { accessId } : {}) }),
  catalog: (id: string, kind: MentorResourceKind, page: number, q: string, resourceId?: string) => get<MentorAccessPage<MentorShareInput>>(id, "/catalog", { kind, page, q, ...(resourceId ? { resourceId } : {}) }),
  configure: (id: string, accessId: string, body: MentorPolicyInput & { expectedVersion: number; reason: string }) => send(id, `/${accessId}`, body, "put"),
  revoke: (id: string, accessId: string, body: object) => send(id, `/${accessId}/revoke`, body),
  share: (id: string, accessId: string, body: MentorShareInput & { expectedVersion: number }): Promise<MentorSharedResource> => send(id, `/${accessId}/shares`, body),
  resourcePdf: async (id: string, accessId: string, shareId: string, signal?: AbortSignal): Promise<Blob> => (await api.get(base(id)+`/${accessId}/shares/${shareId}/pdf`, {responseType:"blob",signal,timeout:30000})).data,
  resource: (id: string, accessId: string, shareId: string) => get<MentorSharedResource>(id, `/${accessId}/shares/${shareId}`),
  unshare: (id: string, accessId: string, shareId: string, body: object) => send(id, `/${accessId}/shares/${shareId}/revoke`, body),
  feedback: (id: string, accessId: string, page: number, shareId?: string, query: { guidanceOnly?: "true"; threadId?: string; section?: MentorGuidanceSection; assigneeId?: string; taskState?: GuidanceTaskState; resourcesOnly?: "true" } = {}, signal?: AbortSignal) => get<MentorAccessPage<MentorFeedback>>(id, `/${accessId}/feedback`, { page, ...(shareId ? { shareId } : {}), ...query }, signal),
  comment: (id: string, accessId: string, body: object) => send(id, `/${accessId}/feedback`, body),
  chatReferences: (id: string, accessId: string, kind: ProjectChatReference["kind"], q = "", page = 1) => get<ProjectChatReferenceCard[]>(id, `/${accessId}/chat-references`, { kind, q, page }),
  chatReference: (id: string, accessId: string, reference: ProjectChatReference) => get<ProjectChatReferenceCard>(id, `/${accessId}/chat-reference`, reference),
  markChatRead: (id: string, accessId: string, messageId: string) => send(id, `/${accessId}/chat-read`, { messageId }, "put"),
  async streamChatEvents(
    id: string,
    options: { signal: AbortSignal; onEvent: (event: MentorChatStreamEvent) => void; onOpen?: () => void },
  ): Promise<void> {
    const response = await openAuthenticatedSseStream(
      resolveProjectApiUrl(`${base(id)}/chat-events`),
      { signal: options.signal, label: "Mentor chat event stream" },
    );
    options.onOpen?.();
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) throw new Error("Mentor chat event stream closed");
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
      let frameEnd = buffer.indexOf("\n\n");
      while (frameEnd >= 0) {
        const frame = buffer.slice(0, frameEnd);
        buffer = buffer.slice(frameEnd + 2);
        const event = parseMentorSseFrame(frame);
        if (event) options.onEvent(event);
        frameEnd = buffer.indexOf("\n\n");
      }
    }
  },
  handle: (id: string, accessId: string, feedbackId: string, body: object) => send(id, `/${accessId}/feedback/${feedbackId}`, body, "put"),
  assignTask: (id: string, accessId: string, body: AssignMentorTaskInput): Promise<AssignMentorTaskResult> => send(id, `/${accessId}/assignments`, body),
  withdrawTask: (id: string, accessId: string, feedbackId: string, body: { expectedVersion: number; reason: string }): Promise<{ id: string }> => send(id, `/${accessId}/feedback/${feedbackId}/withdraw-assignment`, body),
  acceptTaskProposal: (id: string, accessId: string, feedbackId: string, body: AcceptMentorTaskProposalInput): Promise<AcceptMentorTaskProposalResult> => send(id, `/${accessId}/feedback/${feedbackId}/accept-task`, body),
  reportTaskResult: (id: string, accessId: string, feedbackId: string, body: ReportMentorTaskResultInput): Promise<{ id: string }> => send(id, `/${accessId}/feedback/${feedbackId}/result`, body),
  reviewTaskResult: (id: string, accessId: string, feedbackId: string, body: ReviewMentorTaskResultInput): Promise<{ id: string }> => send(id, `/${accessId}/feedback/${feedbackId}/result-review`, body),
  history: (id: string, accessId: string, page: number) => get<MentorAccessPage<{ id: string; type: string; actorId: string; actorName: string; createdAt: string; details: Record<string, unknown> }>>(id, `/${accessId}/history`, { page }),
  agreements: (id: string, accessId: string, page: number) => get<MentorAccessPage<MentorAgreement>>(id, `/${accessId}/agreements`, { page }),
  propose: (id: string, accessId: string, body: object) => send(id, `/${accessId}/agreements`, body),
  respond: (id: string, accessId: string, agreementId: string, status: string) => send(id, `/${accessId}/agreements/${agreementId}/respond`, { status, confirmed: true }),
};
