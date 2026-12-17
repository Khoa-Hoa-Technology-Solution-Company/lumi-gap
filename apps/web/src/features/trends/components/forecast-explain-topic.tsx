import { useState } from "react";
import { isAxiosError } from "axios";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { TranslateForecast } from "@/i18n/locales/trend-forecast/en";

/** Asks for the AI explanation a forecast run did not write; the explanation replaces this once it arrives. */
export function ExplainForecastTopic({ topicName, t, onExplain }: { topicName: string; t: TranslateForecast; onExplain: () => Promise<void> }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<"forecast.explainFailed" | "forecast.explainLimit" | null>(null);
  const explain = async () => {
    setPending(true);
    setError(null);
    try {
      await onExplain();
    } catch (reason) {
      setError(isAxiosError(reason) && reason.response?.status === 429 ? "forecast.explainLimit" : "forecast.explainFailed");
    } finally {
      setPending(false);
    }
  };
  return (
    <div className="mt-2 flex flex-wrap items-center gap-3">
      <Button type="button" size="sm" variant="outline" disabled={pending} aria-label={`${t("forecast.explain")}: ${topicName}`} onClick={() => void explain()}>
        {pending && <Loader2 className="animate-spin" aria-hidden="true" />}
        {t("forecast.explain")}
      </Button>
      {pending && <span role="status" className="text-xs text-foreground-2">{t("forecast.explaining")}</span>}
      {error && <span role="alert" className="text-xs text-verdict-declining">{t(error)}</span>}
    </div>
  );
}
