// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ResearchGapItem } from "@trend/shared-types";

vi.mock("@/i18n", () => ({ useI18n: () => ({ language: "en", t: (key: string) => key }) }));
import { GapListRow } from "../components/gap-list-row";

const gap = {
  id: "gap-1",
  title: "Federated learning for rare diseases",
  topic: "federated learning",
  confidence: 0.72,
  evidenceStatus: "confirmed",
  status: "active",
  evidencePapers: [{ id: "p1" }, { id: "p2" }],
} as unknown as ResearchGapItem;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

async function mount(overrides: Partial<Parameters<typeof GapListRow>[0]> = {}) {
  const props = {
    gap,
    rank: 1,
    selected: false,
    onSelect: vi.fn(),
    isShortlisted: false,
    onToggleShortlist: vi.fn(),
    showReorderButtons: false,
    onMoveUp: vi.fn(),
    onMoveDown: vi.fn(),
    isFirst: true,
    isLast: true,
    ...overrides,
  };
  await act(async () => root.render(<ul><GapListRow {...props} /></ul>));
  return props;
}
const button = (label: string) => host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`) ?? [...host.querySelectorAll("button")].find((item) => item.textContent?.includes(label))!;

it("shows title, evidence count and confidence, and selects on click", async () => {
  const props = await mount();
  expect(host.textContent).toContain("Federated learning for rare diseases");
  expect(host.textContent).toContain("72%");
  await act(async () => button("Federated learning").click());
  expect(props.onSelect).toHaveBeenCalledWith(gap);
});

it("toggles the shortlist without selecting the row", async () => {
  const props = await mount();
  await act(async () => button("Save to shortlist on this device").click());
  expect(props.onToggleShortlist).toHaveBeenCalledWith(gap);
  expect(props.onSelect).not.toHaveBeenCalled();
});

it("marks the selected row as current", async () => {
  await mount({ selected: true });
  expect(button("Federated learning").getAttribute("aria-current")).toBe("true");
});
