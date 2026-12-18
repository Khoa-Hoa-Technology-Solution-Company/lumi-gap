// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ explainForecast: vi.fn() }));
vi.mock("../api/trends.api", () => ({ trendsApi: api }));

import { useExplainForecastTopic } from "../hooks/use-trends";

it("fills the explanation into every loaded forecast of that run and language only", async () => {
  const explanation = { language: "vi", summary: "Mới" };
  api.explainForecast.mockResolvedValue(explanation);
  const client = new QueryClient();
  const forecast = (runId: string) => ({ runId, topics: [{ topicId: "T1", explanation: null }, { topicId: "T2", explanation: null }], highlights: [{ field: "AI", topics: [{ topicId: "T2", explanation: null }] }] });
  client.setQueryData(["trendForecast", "vi", "mine", ""], forecast("run"));
  client.setQueryData(["trendForecast", "vi", "all", ""], forecast("older"));
  client.setQueryData(["trendForecast", "en", "mine", ""], forecast("run"));
  let mutate!: ReturnType<typeof useExplainForecastTopic>["mutateAsync"];
  const Probe = () => { mutate = useExplainForecastTopic().mutateAsync; return null; };
  const root = createRoot(document.createElement("div"));
  act(() => root.render(<QueryClientProvider client={client}><Probe /></QueryClientProvider>));
  await act(async () => { await mutate({ runId: "run", topicId: "T2", lang: "vi" }); });

  const filled = client.getQueryData<ReturnType<typeof forecast>>(["trendForecast", "vi", "mine", ""])!;
  expect(filled.topics.map((topic) => topic.explanation)).toEqual([null, explanation]);
  expect(filled.highlights[0]!.topics[0]!.explanation).toEqual(explanation);
  expect(client.getQueryData(["trendForecast", "vi", "all", ""])).toEqual(forecast("older"));
  expect(client.getQueryData(["trendForecast", "en", "mine", ""])).toEqual(forecast("run"));
  act(() => root.unmount());
});
