// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MentorReviewOutcome } from "../components/mentor-review-outcome";
import { internalAssessmentLabel } from "../scientific-review-model";
vi.mock("@/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
it("starts without an outcome, distinguishes a completed assessment from approval, and preserves existing revision assessments", async () => {
  const change = vi.fn();
  await act(async () => root.render(<MentorReviewOutcome canApprove={true} disabled={false} onChange={change} />));
  expect(host.querySelectorAll('input[type="radio"]')).toHaveLength(3);
  expect(host.querySelector('input:checked')).toBeNull(); expect(change).not.toHaveBeenCalled();
  await act(async () => host.querySelector<HTMLInputElement>('input[value="SEND_FEEDBACK"]')!.click());
  expect(change).toHaveBeenLastCalledWith("SEND_FEEDBACK");
  await act(async () => host.querySelector<HTMLInputElement>('input[value="REQUEST_RESUBMISSION"]')!.click());
  expect(change).toHaveBeenLastCalledWith("REQUEST_RESUBMISSION");
  await act(async () => host.querySelector<HTMLInputElement>('input[value="INTERNAL_APPROVAL"]')!.click());
  expect(change).toHaveBeenLastCalledWith("INTERNAL_APPROVAL");
  await act(async () => root.render(<MentorReviewOutcome canApprove={false} value="REQUEST_RESUBMISSION" disabled={false} onChange={change} />));
  expect(host.querySelector<HTMLInputElement>('input:checked')?.value).toBe("REQUEST_RESUBMISSION");
  expect(host.querySelector('input[value="INTERNAL_APPROVAL"]')).toBeNull();
});
it("labels a submitted comment without inventing a readiness assessment", () => {
  expect(internalAssessmentLabel(null, "SUBMITTED")).toBe("Comment only");
  expect(internalAssessmentLabel(undefined, "DRAFT")).toBe("");
  expect(internalAssessmentLabel("STRONG", "SUBMITTED")).toBe("Ready to advance internally");
});
