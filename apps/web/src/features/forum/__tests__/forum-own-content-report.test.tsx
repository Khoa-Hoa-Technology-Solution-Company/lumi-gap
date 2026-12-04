// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ForumResponseItem } from "../components/forum-response-item";
import type { ForumCommentView } from "../api/forum.api";

vi.mock("@/i18n", () => ({ useI18n: () => ({ t: (key: string) => key, language: "en" }) }));

const comment: ForumCommentView = { id: "response", postId: "topic", content: "A methodological response", createdAt: "2026-10-01T00:00:00Z", author: { id: "researcher", fullName: "Researcher" }, status: "active", isAccepted: false, helpfulCount: 0, voteScore: 0, viewerVote: 0, references: [] };
const defaults = { comment, isQuestion: false, isPostOwner: false, isCommentOwner: false, isAuthed: true, canReply: true, ordinal: 2, onReviewCitation: vi.fn(), onReply: vi.fn(), onEdit: vi.fn(), onDelete: vi.fn(), onReport: vi.fn(), onAccept: vi.fn() };

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

type Props = Partial<typeof defaults & { readOnly: boolean; onModerate: (id: string) => void }>;
const trigger = () => container.querySelector<HTMLButtonElement>('button[aria-label="More response actions"]');

/** Renders a response and opens its actions menu, if it has one. Returns the menu item labels. */
async function menuItems(props: Props = {}): Promise<string[] | null> {
  await act(async () => root.render(<ForumResponseItem {...defaults} {...props} />));
  const button = trigger();
  if (!button) return null;
  await act(async () => { button.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
  return [...document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent?.trim() ?? "");
}

describe("a response's actions menu never offers to report one's own response", () => {
  it("another member's response can be reported", async () => {
    expect(await menuItems()).toEqual(["Report response"]);
  });

  it("one's own response offers edit and delete, not report", async () => {
    expect(await menuItems({ isCommentOwner: true })).toEqual(["Edit response", "Delete response"]);
  });

  it("one's own response in a locked discussion has no empty menu", async () => {
    expect(await menuItems({ isCommentOwner: true, readOnly: true })).toBeNull();
  });

  it("a moderator still hides their own response in a locked discussion", async () => {
    expect(await menuItems({ isCommentOwner: true, readOnly: true, onModerate: vi.fn() })).toEqual(["Hide response"]);
  });
});
