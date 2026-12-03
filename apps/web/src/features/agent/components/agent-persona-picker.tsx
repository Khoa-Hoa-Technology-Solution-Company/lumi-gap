import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AgentPersona, AgentSettings } from "@trend/shared-types";
import { useI18n } from "@/i18n";
import { cn } from "@/utils/cn";
import { agentApi, agentErrorMessage, agentKeys } from "../api/agent.api";
import { AGENT_PERSONA_OPTIONS } from "../personas";

/**
 * Picks the agent persona (saved in the user's agent settings, used from the next message on).
 * "compact" is a small segmented control for chat headers; "cards" shows each persona with its description.
 */
export function AgentPersonaPicker({ variant = "compact", className, onSaved }: { variant?: "compact" | "cards"; className?: string; onSaved?: () => void }) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const settings = useQuery({ queryKey: agentKeys.settings, queryFn: agentApi.settings, staleTime: 60_000 });
  const save = useMutation({
    mutationFn: (persona: AgentPersona) => agentApi.updateSettings({ persona }),
    onMutate: async (persona) => {
      await queryClient.cancelQueries({ queryKey: agentKeys.settings });
      const previous = queryClient.getQueryData<AgentSettings>(agentKeys.settings);
      if (previous) queryClient.setQueryData<AgentSettings>(agentKeys.settings, { ...previous, persona });
      return { previous };
    },
    onError: (_error, _persona, context) => { if (context?.previous) queryClient.setQueryData(agentKeys.settings, context.previous); },
    onSuccess: (data) => { queryClient.setQueryData(agentKeys.settings, data); onSaved?.(); },
  });
  const current = settings.data?.persona ?? "assistant";
  const disabled = !settings.data || save.isPending;

  if (variant === "cards") {
    return (
      <div className={cn("space-y-2", className)}>
        <div role="radiogroup" aria-label={t("Agent persona")} className="grid gap-2 sm:grid-cols-3">
          {AGENT_PERSONA_OPTIONS.map(({ id, label, description, icon: Icon }) => (
            <button key={id} type="button" role="radio" aria-checked={current === id} disabled={disabled} onClick={() => current !== id && save.mutate(id)}
              className={cn("flex flex-col gap-1.5 rounded-xl border p-3 text-left transition disabled:cursor-not-allowed",
                current === id ? "border-primary bg-primary/5 ring-1 ring-primary" : "hover:border-primary/50")}>
              <span className="flex items-center gap-2 text-sm font-medium"><Icon className="h-4 w-4 text-primary" aria-hidden="true" />{t(label)}</span>
              <span className="text-xs text-muted-foreground">{t(description)}</span>
            </button>
          ))}
        </div>
        {save.isError && <p role="alert" className="text-xs text-destructive">{agentErrorMessage(save.error)}</p>}
      </div>
    );
  }

  return (
    <div role="radiogroup" aria-label={t("Agent persona")} className={cn("inline-flex items-center gap-0.5 rounded-full border bg-background p-0.5", className)}>
      {AGENT_PERSONA_OPTIONS.map(({ id, label, description, icon: Icon }) => (
        <button key={id} type="button" role="radio" aria-checked={current === id} disabled={disabled} title={t(description)}
          onClick={() => current !== id && save.mutate(id)}
          className={cn("flex h-7 items-center gap-1 rounded-full px-2.5 text-xs transition disabled:cursor-not-allowed",
            current === id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>
          <Icon className="h-3.5 w-3.5" aria-hidden="true" />{t(label)}
        </button>
      ))}
    </div>
  );
}
