import type { MentorChatInbox, MentorChatInboxQuery, MentorWorkQuery, MentorWorkspaceData } from "@trend/shared-types";
import { api } from "@/services/api-client";

export const mentorWorkspaceApi = {
  async messages(params: MentorChatInboxQuery, signal?: AbortSignal): Promise<MentorChatInbox> {
    return (await api.get("/projects/academic-support/messages", { params, signal })).data.data;
  },
  async read(params: MentorWorkQuery): Promise<MentorWorkspaceData> {
    return (await api.get("/projects/academic-support/workspace", { params })).data.data;
  },
};
