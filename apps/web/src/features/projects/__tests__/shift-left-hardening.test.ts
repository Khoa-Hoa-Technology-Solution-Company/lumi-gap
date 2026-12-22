import { describe, expect, it } from "vitest";
import { safeDoiUrl, safeHttpUrl } from "../utils/safe-url";
import { isProjectDetailQuery, projectDetailKey } from "../utils/project-workspace-navigation";
import { useQuickChatStore } from "../stores/quick-chat-store";
import { isNonRetryableSseError, nextSseReconnectDelay, SseStreamError } from "../utils/sse-stream";

describe("Shift-Left hardening utilities", () => {
  describe("safeHttpUrl / safeDoiUrl", () => {
    it("allows valid http and https URLs", () => {
      expect(safeHttpUrl("https://arxiv.org/abs/2401.00001")).toBe("https://arxiv.org/abs/2401.00001");
      expect(safeHttpUrl("  http://example.edu/paper.pdf  ")).toBe("http://example.edu/paper.pdf");
    });

    it("rejects dangerous schemes, credentials, and malformed inputs", () => {
      expect(safeHttpUrl("javascript:alert(1)")).toBeNull();
      expect(safeHttpUrl("JAVASCRIPT:alert(1)")).toBeNull();
      expect(safeHttpUrl("data:text/html,<script>alert(1)</script>")).toBeNull();
      expect(safeHttpUrl("vbscript:msgbox(1)")).toBeNull();
      const credentialUrl = new URL("https://example.com/paper.pdf");
      credentialUrl.username = "fixture-user";
      credentialUrl.password = "sample value";
      expect(safeHttpUrl(credentialUrl.href)).toBeNull();
      expect(safeHttpUrl("not a url")).toBeNull();
      expect(safeHttpUrl("")).toBeNull();
      expect(safeHttpUrl(null)).toBeNull();
    });

    it("builds safe https://doi.org URLs only for valid DOI identifiers", () => {
      expect(safeDoiUrl("10.1000/xyz123")).toBe("https://doi.org/10.1000%2Fxyz123");
      expect(safeDoiUrl("https://doi.org/10.1145/3544548.3581234")).toBe(
        "https://doi.org/10.1145%2F3544548.3581234",
      );
      expect(safeDoiUrl("javascript:alert(1)")).toBeNull();
      expect(safeDoiUrl("not-a-doi")).toBeNull();
      expect(safeDoiUrl(undefined)).toBeNull();
    });
  });

  describe("isProjectDetailQuery", () => {
    it("matches actor-scoped project detail keys and ignores other projects", () => {
      const key = projectDetailKey("user-1", "proj-1");
      const previewKey = projectDetailKey("user-1", "proj-1", "public");
      const otherKey = projectDetailKey("user-1", "proj-2");

      expect(isProjectDetailQuery({ queryKey: key }, "proj-1")).toBe(true);
      expect(isProjectDetailQuery({ queryKey: previewKey }, "proj-1")).toBe(true);
      expect(isProjectDetailQuery({ queryKey: ["project", "proj-1"] }, "proj-1")).toBe(true);
      expect(isProjectDetailQuery({ queryKey: otherKey }, "proj-1")).toBe(false);
      expect(isProjectDetailQuery({ queryKey: ["projects", "user-1"] }, "proj-1")).toBe(false);
    });
  });

  describe("useQuickChatStore project isolation", () => {
    it("clears pendingReference on closeChat and when switching projects", () => {
      const ref = { kind: "PAPER" as const, id: "paper-1" };
      useQuickChatStore.setState({ isOpen: false, activeProjectId: null, activeChannel: "team", pendingReference: null });

      useQuickChatStore.getState().openChat("proj-1", ref);
      expect(useQuickChatStore.getState().pendingReference).toEqual(ref);

      // Switching to another project via openChat without a new reference clears stale reference
      useQuickChatStore.getState().openChat("proj-2");
      expect(useQuickChatStore.getState().activeProjectId).toBe("proj-2");
      expect(useQuickChatStore.getState().pendingReference).toBeNull();

      // Closing clears pending reference
      useQuickChatStore.getState().openChat("proj-2", ref);
      useQuickChatStore.getState().closeChat();
      expect(useQuickChatStore.getState().isOpen).toBe(false);
      expect(useQuickChatStore.getState().pendingReference).toBeNull();

      // Toggling onto a different project clears stale reference and resets channel to team
      useQuickChatStore.setState({ isOpen: true, activeProjectId: "proj-1", activeChannel: "mentors", pendingReference: ref });
      useQuickChatStore.getState().toggleChat("proj-2");
      expect(useQuickChatStore.getState().isOpen).toBe(true);
      expect(useQuickChatStore.getState().activeProjectId).toBe("proj-2");
      expect(useQuickChatStore.getState().activeChannel).toBe("team");
      expect(useQuickChatStore.getState().pendingReference).toBeNull();
    });
  });

  describe("SSE stream backoff and retry classification", () => {
    it("marks 401/403/404 as non-retryable and 5xx as retryable", () => {
      expect(isNonRetryableSseError(new SseStreamError("unauth", 401))).toBe(true);
      expect(isNonRetryableSseError(new SseStreamError("forbidden", 403))).toBe(true);
      expect(isNonRetryableSseError(new SseStreamError("missing", 404))).toBe(true);
      expect(isNonRetryableSseError(new SseStreamError("unavailable", 503))).toBe(false);
      expect(isNonRetryableSseError(new Error("network drop"))).toBe(false);
    });

    it("applies bounded exponential backoff", () => {
      expect(nextSseReconnectDelay(0, 3000)).toBe(3000);
      expect(nextSseReconnectDelay(1, 3000)).toBe(6000);
      expect(nextSseReconnectDelay(2, 3000)).toBe(12000);
      expect(nextSseReconnectDelay(3, 3000)).toBe(24000);
      expect(nextSseReconnectDelay(4, 3000)).toBe(30000);
      expect(nextSseReconnectDelay(10, 3000)).toBe(30000);
    });
  });
});
