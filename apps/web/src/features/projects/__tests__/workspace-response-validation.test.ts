import { expect, it, vi } from "vitest";
import { projectChatApi } from "../api/project-chat.api";
import { contributionsApi } from "../api/contributions.api";

const get = vi.hoisted(() => vi.fn());
vi.mock("@/services/api-client", () => ({ api: { get } }));

it("rejects malformed responses before the chat or contribution list tries to render them", async () => {
  get.mockResolvedValue({ data: { data: [] } });
  await expect(projectChatApi.listHistory("p")).rejects.toThrow("Invalid project chat history");
  await expect(projectChatApi.getSources("p")).rejects.toThrow("Invalid project chat sources");
  await expect(contributionsApi.research("p", {})).rejects.toThrow("Invalid project contribution page");
  await expect(contributionsApi.work("p", {})).rejects.toThrow("Invalid project contribution page");
});

it("accepts a valid empty conversation and contribution page", async () => {
  get.mockResolvedValueOnce({ data: { data: { messages: [] } } })
    .mockResolvedValueOnce({ data: { data: { items: [], total: 0 } } });
  await expect(projectChatApi.listHistory("p")).resolves.toEqual([]);
  await expect(contributionsApi.research("p", {})).resolves.toEqual({ items: [], total: 0 });
});
