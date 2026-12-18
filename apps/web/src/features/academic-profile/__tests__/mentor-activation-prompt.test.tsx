// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MentorActivationPrompt } from "../components/mentor-activation-prompt";
vi.mock("@/i18n", () => ({ useI18n: () => ({ language: "vi" }) }));
let root: Root, host: HTMLDivElement;
beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
it.each([
  ["NOT_SUBMITTED", "Đăng ký trở thành Mentor"],
  ["PENDING", "Theo dõi đăng ký Mentor"],
  ["NEEDS_MORE_INFORMATION", "Bổ sung xác minh"],
  ["REJECTED", "Đăng ký lại Mentor"],
  ["INVALIDATED", "Xác minh lại để làm Mentor"],
  ["EXPIRED", "Xác minh lại để làm Mentor"],
])("provides the existing activation route for %s without submitting a request", async (status, label) => {
  const fetchSpy = vi.fn(); vi.stubGlobal("fetch", fetchSpy);
  await act(async () => root.render(<MemoryRouter><MentorActivationPrompt status={status} /></MemoryRouter>));
  const link = host.querySelector("a");
  expect(link?.textContent).toBe(label); expect(link?.getAttribute("href")).toBe("/settings/verification/lecturer");
  expect(host.querySelector("form")).toBeNull(); expect(fetchSpy).not.toHaveBeenCalled();
});
