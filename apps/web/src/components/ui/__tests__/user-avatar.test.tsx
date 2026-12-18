// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { AvatarImage } from "../user-avatar";

vi.mock("@/features/academic-profile/hooks/use-academic-profile", () => ({
  useAcademicAvatar: (url?: string | null) => {
    if (!url) return null;
    if (url.startsWith("/academic-profiles/")) return `blob:resolved:${url}`;
    return url;
  },
}));

describe("AvatarImage", () => {
  it("resolves managed academic avatar paths and retries cleanly on src change after error", () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    try {
      act(() => {
        root.render(<AvatarImage src="/academic-profiles/u1/avatar?v=1" fallback={<span>TN</span>} />);
      });
      const img = container.querySelector("img");
      expect(img?.getAttribute("src")).toBe("blob:resolved:/academic-profiles/u1/avatar?v=1");
      expect(img?.getAttribute("referrerpolicy")).toBe("no-referrer");

      act(() => {
        img?.dispatchEvent(new Event("error"));
      });
      expect(container.querySelector("img")).toBeNull();
      expect(container.textContent).toBe("TN");

      act(() => {
        root.render(<AvatarImage src="/academic-profiles/u1/avatar?v=2" fallback={<span>TN</span>} />);
      });
      expect(container.querySelector("img")?.getAttribute("src")).toBe("blob:resolved:/academic-profiles/u1/avatar?v=2");
    } finally {
      act(() => root.unmount());
    }
  });
});
