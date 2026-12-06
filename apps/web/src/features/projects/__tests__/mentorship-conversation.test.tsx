// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MentorshipRequest, MentorshipRequestMessageItem } from "@trend/shared-types";
import { MentorshipConversation } from "../components/mentorship-conversation";

const api = vi.hoisted(() => ({ messagePage: vi.fn(), sendMessage: vi.fn() }));
const auth = vi.hoisted(() => ({ user: { id: "owner" } as { id: string } | null }));
vi.mock("../api/academic-support.api", () => ({ academicSupportApi: api }));
vi.mock("@/stores/auth-store", () => ({ useAuthStore: Object.assign((select: (s: typeof auth) => unknown) => select(auth), { getState: () => auth }) }));
vi.mock("@/i18n", () => ({ useI18n: () => ({ language: "vi", t: (key: string) => key }) }));
const item = { kind: "REQUEST", id: "request-a", projectId: "project-a", viewer: "SENDER", direction: "PROJECT_TO_LECTURER", status: "PENDING", mentorUser: { _id: "mentor", fullName: "Giảng viên" }, requestedBy: { _id: "owner", fullName: "Đại diện nhóm" }, actions: { clarify: true }, createdAt: "2026-12-01T10:00:00Z", updatedAt: "2026-12-01T10:00:00Z" } as MentorshipRequest;
let root: Root, host: HTMLDivElement, client: QueryClient, messages: MentorshipRequestMessageItem[];
const message = (index: number): MentorshipRequestMessageItem => ({ id: `message-${index}`, requestId: item.id, authorId: index % 2 ? "owner" : "mentor", authorName: index % 2 ? "Đại diện nhóm" : "Giảng viên", authorRole: index % 2 ? "OWNER" : "LECTURER", body: `Trao đổi tiếng Việt ${index}`, createdAt: new Date(Date.UTC(2026, 11, 1, 0, index)).toISOString() });
async function tick() { await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); }); }
async function mount(value = item, active = true) { await act(async () => root.render(<QueryClientProvider client={client}><MemoryRouter><MentorshipConversation item={value} active={active} /></MemoryRouter></QueryClientProvider>)); await tick(); }
async function fill(value: string) { const input = host.querySelector("textarea")!; await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); }); }
async function send() { await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))); await tick(); }
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); vi.resetAllMocks(); auth.user = { id: "owner" }; sessionStorage.clear(); messages = [];
  api.messagePage.mockImplementation(async (_p, _r, before) => { const end = before ? messages.findIndex(msg => msg.id === before) : messages.length; const start = Math.max(0, end - 30); return { items: messages.slice(start, end), total: messages.length, nextCursor: start ? messages[start]!.id : null, latestRequestId: item.id }; });
  api.sendMessage.mockImplementation(async (_p, _r, input) => { const msg = { ...message(messages.length), id: crypto.randomUUID(), authorId: "owner", body: input.body }; messages.push(msg); return msg; });
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } }); host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); client.clear(); host.remove(); vi.unstubAllGlobals(); });

it.each([0, 2, 30, 100])("loads %s messages with bounded pages and distinct sender/recipient bubbles", async count => {
  messages = Array.from({ length: count }, (_, index) => message(index)); await mount();
  while ([...host.querySelectorAll("button")].some(button => button.textContent === "Tải tin nhắn cũ hơn")) { await act(async () => [...host.querySelectorAll("button")].find(button => button.textContent === "Tải tin nhắn cũ hơn")!.click()); await tick(); }
  expect(host.querySelectorAll(".miv-message-bubble")).toHaveLength(count);
  if (count) { expect(host.querySelector('.miv-message[data-own="true"]')).not.toBeNull(); expect(host.querySelector('.miv-message[data-own="false"]')).not.toBeNull(); }
  else expect(host.textContent).toContain("Chưa có trao đổi");
  expect(api.sendMessage).not.toHaveBeenCalled();
});

it.each([
  { viewer: "SENDER", actor: "507f1f77bcf86cd799439011", ownText: "Trao đổi tiếng Việt 1", otherAuthor: "Giảng viên" },
  { viewer: "RECIPIENT", actor: "0a6bf997-f562-44dc-92bc-112233445566", ownText: "Trao đổi tiếng Việt 0", otherAuthor: "Đại diện nhóm" },
] as const)("identifies and labels the current viewer's messages for $viewer", async ({ viewer, actor, ownText, otherAuthor }) => {
  auth.user = { id: actor };
  messages = [
    { ...message(0), authorId: "0a6bf997-f562-44dc-92bc-112233445566" },
    { ...message(1), authorId: "507f1f77bcf86cd799439011" },
  ];
  await mount({ ...item, viewer });

  const own = host.querySelector('.miv-message[data-own="true"]');
  expect(own?.querySelector(".miv-message-author")?.textContent).toBe("Bạn");
  expect(own?.querySelector(".miv-message-bubble")?.textContent).toBe(ownText);
  const other = host.querySelector('.miv-message[data-own="false"]');
  expect(other?.querySelector(".miv-message-author")?.textContent).toBe(otherAuthor);
  expect(other?.querySelector(".miv-message-avatar")).not.toBeNull();
});

it("sends one-character messages once, clears on success and preserves Vietnamese newlines", async () => {
  await mount(); await fill("Ừ");
  await act(async () => { const input = host.querySelector("textarea")!; input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); }); await tick();
  expect(api.sendMessage).toHaveBeenCalledTimes(1); expect(api.sendMessage.mock.calls[0]![2].body).toBe("Ừ"); expect(host.querySelector("textarea")!.value).toBe("");
  expect(host.querySelector('.miv-message[data-own="true"] .miv-message-bubble')?.textContent).toBe("Ừ");
  await fill("Thảo luận\nphương pháp nghiên cứu"); await send(); expect(messages.at(-1)?.body).toBe("Thảo luận\nphương pháp nghiên cứu");
});
it("does not submit Shift+Enter or IME composition events", async () => {
  await mount(); await fill("Đang gõ tiếng Việt");
  await act(async () => { const input = host.querySelector("textarea")!; input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", shiftKey: true, bubbles: true })); input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true })); input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true })); input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); input.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true })); });
  expect(api.sendMessage).not.toHaveBeenCalled();
});
it("keeps drafts across tabs and refresh, but isolates accounts and request IDs", async () => {
  await mount(); await fill("Draft riêng của nhóm"); await mount(item, false); await mount(); expect(host.querySelector("textarea")!.value).toBe("Draft riêng của nhóm");
  await act(async () => root.render(null)); await mount(); expect(host.querySelector("textarea")!.value).toBe("Draft riêng của nhóm");
  await mount({ ...item, id: "request-b" }); expect(host.querySelector("textarea")!.value).toBe("");
  auth.user = { id: "mentor" }; await mount(); expect(host.querySelector("textarea")!.value).toBe("");
});
it("retains failed text and reuses its retry key after refresh, while editing creates a new key", async () => {
  api.sendMessage.mockRejectedValueOnce(Error("Offline")); await mount(); await fill("Giữ lại nội dung"); await send();
  expect(host.querySelector("textarea")!.value).toBe("Giữ lại nội dung"); expect(host.querySelector('[role="alert"]')).not.toBeNull();
  const key = api.sendMessage.mock.calls[0]![2].clientKey;
  await act(async () => root.render(null)); await mount(); await send(); expect(api.sendMessage.mock.calls[1]![2].clientKey).toBe(key);
  await fill("Nội dung khác"); api.sendMessage.mockRejectedValueOnce(Error("Lost response")); await send(); const previousKey = api.sendMessage.mock.lastCall![2].clientKey;
  await fill("Nội dung sửa sau lỗi"); await send(); expect(api.sendMessage.mock.lastCall![2].clientKey).not.toBe(previousKey);
});
it("does not move the reader's scroll when new messages arrive away from the bottom", async () => {
  messages = [message(0), message(1)]; await mount(); const timeline = host.querySelector<HTMLDivElement>('[role="log"]')!;
  Object.defineProperty(timeline, "scrollHeight", { configurable: true, get: () => 2000 }); Object.defineProperty(timeline, "clientHeight", { configurable: true, get: () => 300 });
  await act(async () => { timeline.scrollTop = 0; timeline.dispatchEvent(new Event("scroll")); messages.push(message(2)); await client.invalidateQueries({ queryKey: ["academic-support"] }); }); await tick();
  expect(timeline.scrollTop).toBe(0);
  await act(async () => { timeline.scrollTop = 1700; timeline.dispatchEvent(new Event("scroll")); messages.push(message(3)); await client.invalidateQueries({ queryKey: ["academic-support"] }); }); await tick(); expect(timeline.scrollTop).toBe(2000);
});
it.each(["ACCEPTED", "DECLINED", "CANCELED_BY_PROJECT", "EXPIRED"] as const)("keeps %s history readable without a composer", async status => {
  messages = [message(0)]; await mount({ ...item, status }); expect(host.textContent).toContain("Trao đổi tiếng Việt 0"); expect(host.textContent).toContain("Cuộc trao đổi đã kết thúc"); expect(host.querySelector("textarea")).toBeNull();
});
it("hides private content and the composer after authorization is revoked", async () => {
  messages = [message(0)]; await mount(); api.messagePage.mockRejectedValue({ response: { status: 403, data: { error: { message: "Not authorized" } } } });
  await act(async () => { await client.invalidateQueries({ queryKey: ["academic-support"] }); }); await tick();
  expect(host.querySelectorAll(".miv-message-bubble")).toHaveLength(0); expect(host.querySelector("textarea")).toBeNull();
});
it("does not fetch messages for ordinary project members or inactive tabs", async () => {
  await mount({ ...item, viewer: "TEAM" }); expect(api.messagePage).not.toHaveBeenCalled(); expect(host.textContent).toBe("");
  await mount(item, false); expect(api.messagePage).not.toHaveBeenCalled();
});
