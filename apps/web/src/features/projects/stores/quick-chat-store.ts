import { create } from "zustand";
import type { ProjectChatReference } from "@trend/shared-types";

export type QuickChatChannel = "team" | "mentors";

interface QuickChatState {
  isOpen: boolean;
  activeProjectId: string | null;
  activeChannel: QuickChatChannel;
  pendingReference: ProjectChatReference | null;
  openChat: (projectId: string, reference?: ProjectChatReference, channel?: QuickChatChannel) => void;
  closeChat: () => void;
  toggleChat: (projectId: string) => void;
  setChannel: (channel: QuickChatChannel) => void;
  clearPendingReference: () => void;
}

export const useQuickChatStore = create<QuickChatState>((set) => ({
  isOpen: false,
  activeProjectId: null,
  activeChannel: "team",
  pendingReference: null,
  openChat: (projectId: string, reference?: ProjectChatReference, channel?: QuickChatChannel) =>
    set((state) => ({
      isOpen: true,
      activeProjectId: projectId,
      activeChannel: channel ?? (reference ? "team" : state.activeProjectId === projectId ? state.activeChannel : "team"),
      pendingReference: reference ?? (state.activeProjectId === projectId ? state.pendingReference : null),
    })),
  closeChat: () => set({ isOpen: false, pendingReference: null }),
  toggleChat: (projectId: string) =>
    set((state) => {
      const sameProject = state.activeProjectId === projectId;
      const nextOpen = !state.isOpen || !sameProject;
      return {
        isOpen: nextOpen,
        activeProjectId: projectId,
        activeChannel: sameProject ? state.activeChannel : "team",
        pendingReference: sameProject && nextOpen ? state.pendingReference : null,
      };
    }),
  setChannel: (channel: QuickChatChannel) => set({ activeChannel: channel }),
  clearPendingReference: () => set({ pendingReference: null }),
}));
