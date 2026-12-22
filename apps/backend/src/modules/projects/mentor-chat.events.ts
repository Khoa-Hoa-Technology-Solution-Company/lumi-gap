export interface MentorChatStreamEvent {
  type: "ready" | "message.created" | "read.updated";
  projectId: string;
  mentorUserId?: string;
  accessId?: string;
  messageId?: string;
  occurredAt: string;
}

type MentorChatListener = (event: MentorChatStreamEvent) => void;

export class MentorChatEventHub {
  private readonly listenersByProject = new Map<string, Set<MentorChatListener>>();

  subscribe(projectId: string, listener: MentorChatListener): () => void {
    const listeners = this.listenersByProject.get(projectId) ?? new Set<MentorChatListener>();
    listeners.add(listener);
    this.listenersByProject.set(projectId, listeners);

    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) {
        this.listenersByProject.delete(projectId);
      }
    };
  }

  publish(event: MentorChatStreamEvent): void {
    const listeners = this.listenersByProject.get(event.projectId);
    if (!listeners) return;
    for (const listener of listeners) {
      listener(event);
    }
  }
}

export const mentorChatEventHub = new MentorChatEventHub();
