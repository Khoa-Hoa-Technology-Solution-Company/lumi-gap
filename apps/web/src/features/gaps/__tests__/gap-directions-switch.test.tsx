// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GapDirections } from "@trend/shared-types";
import { GapDirectionsPanel } from "../components/gap-directions";

const mocks = vi.hoisted(() => ({ getDirections: vi.fn(), generateDirections: vi.fn() }));
vi.mock("@/features/gaps/api/gaps.api", () => ({ gapsApi: { getDirections: mocks.getDirections, generateDirections: mocks.generateDirections } }));
vi.mock("@/i18n", () => ({ useI18n: () => ({ t: (key: string) => key, language: "en" }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const directions = (gapId: string, title: string): GapDirections => ({ gapId, model: "test", updatedAt: "2026-12-02T00:00:00Z", directions: [{ title, rationale: "", suggestedApproach: "", relatedPaperIds: [] }] });

let root: Root, container: HTMLDivElement;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  mocks.getDirections.mockReset(); mocks.generateDirections.mockReset();
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

async function show(gapId: string) {
  const client = new QueryClient();
  await act(async () => root.render(<QueryClientProvider client={client}><MemoryRouter><GapDirectionsPanel gapId={gapId} autoFetch /></MemoryRouter></QueryClientProvider>));
}

describe("research directions of the gap in the drawer", () => {
  it("drops the previous gap's directions when another gap is opened", async () => {
    mocks.getDirections.mockImplementation(async (gapId: string) => gapId === "gap-a" ? directions("gap-a", "Direction for A") : null);
    await show("gap-a");
    expect(container.textContent).toContain("Direction for A");
    await show("gap-b");
    expect(mocks.getDirections).toHaveBeenLastCalledWith("gap-b");
    expect(container.textContent).not.toContain("Direction for A");
  });

  it("ignores an answer for a gap that is no longer open", async () => {
    let resolveA!: (value: GapDirections) => void;
    mocks.getDirections.mockImplementation((gapId: string) => gapId === "gap-a"
      ? new Promise<GapDirections>((resolve) => { resolveA = resolve; })
      : Promise.resolve(directions("gap-b", "Direction for B")));
    await show("gap-a");
    await show("gap-b");
    await act(async () => resolveA(directions("gap-a", "Late direction for A")));
    expect(container.textContent).toContain("Direction for B");
    expect(container.textContent).not.toContain("Late direction for A");
  });
});
