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
      ...(reference ? { pendingReference: reference } : {}),
    })),
  closeChat: () => set({ isOpen: false }),
  toggleChat: (projectId: string) =>
    set((state) => ({
      isOpen: !state.isOpen || state.activeProjectId !== projectId,
      activeProjectId: projectId,
      activeChannel: state.activeProjectId === projectId ? state.activeChannel : "team",
    })),
  setChannel: (channel: QuickChatChannel) => set({ activeChannel: channel }),
  clearPendingReference: () => set({ pendingReference: null }),
}));
