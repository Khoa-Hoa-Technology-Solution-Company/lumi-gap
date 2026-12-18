import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, Loader2, Settings2 } from "lucide-react";
import type { AgentPersona, AgentSettings } from "@trend/shared-types";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useI18n } from "@/i18n";
import { cn } from "@/utils/cn";
import { agentApi, agentErrorMessage, agentKeys } from "../api/agent.api";
import { useAgentMascotStore } from "../hooks/use-agent-mascot";
import { AGENT_PERSONA_OPTIONS } from "../personas";
import { LumiCrocMascot, type LumiMascotVariant } from "./lumi-croc-mascot";
import { LumiOwlMascot } from "./lumi-owl-mascot";

export interface AgentPersonaPickerProps {
  /**
   * - "dropdown": compact pill trigger + rich Radix menu with descriptions (for chat composers & headers)
   * - "cards": 3-column radio cards (for Settings → Assistant)
   * - "compact": alias for "dropdown" so existing callers automatically get the refined menu
   */
  variant?: "dropdown" | "compact" | "cards";
  align?: "start" | "end";
  side?: "top" | "bottom";
  showSettingsLink?: boolean;
  mascot?: LumiMascotVariant;
  onNavigate?: () => void;
  className?: string;
  onSaved?: () => void;
}

/**
 * Picks the agent persona (saved in the user's agent settings, used from the next message on).
 */
export function AgentPersonaPicker({
  variant = "dropdown",
  align = "start",
  side = "top",
  showSettingsLink = false,
  mascot = "owl",
  onNavigate,
  className,
  onSaved,
}: AgentPersonaPickerProps) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const mascotAnimated = useAgentMascotStore((state) => state.animated);
  const toggleMascotAnimated = useAgentMascotStore((state) => state.toggleAnimated);
  const settings = useQuery({ queryKey: agentKeys.settings, queryFn: agentApi.settings, staleTime: 60_000 });
  const save = useMutation({
    mutationFn: (persona: AgentPersona) => agentApi.updateSettings({ persona }),
    onMutate: async (persona) => {
      await queryClient.cancelQueries({ queryKey: agentKeys.settings });
      const previous = queryClient.getQueryData<AgentSettings>(agentKeys.settings);
      if (previous) queryClient.setQueryData<AgentSettings>(agentKeys.settings, { ...previous, persona });
      return { previous };
    },
    onError: (_error, _persona, context) => {
      if (context?.previous) queryClient.setQueryData(agentKeys.settings, context.previous);
    },
    onSuccess: (data) => {
      queryClient.setQueryData(agentKeys.settings, data);
      onSaved?.();
    },
  });

  const current = settings.data?.persona ?? "assistant";
  const currentOption = AGENT_PERSONA_OPTIONS.find((option) => option.id === current) ?? AGENT_PERSONA_OPTIONS[0]!;
  const CurrentIcon = currentOption.icon;
  const disabled = !settings.data || save.isPending;

  if (variant === "cards") {
    return (
      <div className={cn("space-y-2", className)}>
        <div role="radiogroup" aria-label={t("Agent persona")} className="grid gap-2.5 sm:grid-cols-3">
          {AGENT_PERSONA_OPTIONS.map(({ id, label, description, icon: Icon }) => {
            const active = current === id;
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={disabled}
                onClick={() => !active && save.mutate(id)}
                className={cn(
                  "flex flex-col gap-1.5 rounded-xl border p-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:cursor-not-allowed disabled:opacity-60",
                  active
                    ? "border-primary bg-primary-soft/60 ring-1 ring-primary/40"
                    : "border-border bg-card hover:border-border-strong hover:bg-surface-2",
                )}
              >
                <span className="flex items-center justify-between gap-2 text-sm font-semibold text-foreground">
                  <span className="flex items-center gap-2">
                    <span
                      className={cn(
                        "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg",
                        active ? "bg-primary text-primary-foreground" : "bg-surface-3 text-muted-foreground",
                      )}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                    {t(label)}
                  </span>
                  {active && <Check className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />}
                </span>
                <span className="text-xs leading-relaxed text-muted-foreground">{t(description)}</span>
              </button>
            );
          })}
        </div>
        {save.isError && <p role="alert" className="text-xs text-destructive">{agentErrorMessage(save.error)}</p>}
      </div>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          aria-label={`${t("Conversation mode")}: ${t(currentOption.label)}`}
          className={cn(
            "inline-flex h-8 max-w-[196px] items-center gap-1.5 rounded-lg border border-border bg-surface-2 px-2.5 text-xs font-medium text-foreground-2 transition-colors",
            "hover:border-border-strong hover:bg-surface-3/70 hover:text-foreground",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
            "data-[state=open]:border-primary/40 data-[state=open]:bg-primary-soft/60 data-[state=open]:text-foreground",
            "disabled:cursor-not-allowed disabled:opacity-55",
            className,
          )}
        >
          {save.isPending ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-primary" aria-hidden="true" />
          ) : (
            <CurrentIcon className="h-3.5 w-3.5 shrink-0 text-teal" aria-hidden="true" />
          )}
          <span className="truncate">{t(currentOption.label)}</span>
          <ChevronDown className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align={align}
        side={side}
        sideOffset={8}
        className="w-[292px] border-border bg-popover p-1.5 shadow-float"
      >
        <DropdownMenuLabel className="px-2.5 py-1.5">
          <div className="text-xs font-semibold text-foreground">{t("Conversation mode")}</div>
          <p className="mt-0.5 text-[11px] font-normal text-muted-foreground">{t("Applies from your next message")}</p>
        </DropdownMenuLabel>
        <DropdownMenuSeparator className="my-1" />
        <DropdownMenuRadioGroup
          value={current}
          onValueChange={(value) => {
            const next = value as AgentPersona;
            if (next !== current) save.mutate(next);
          }}
        >
          {AGENT_PERSONA_OPTIONS.map(({ id, label, description, icon: Icon }) => {
            const active = current === id;
            return (
              <DropdownMenuRadioItem
                key={id}
                value={id}
                className={cn(
                  "flex cursor-pointer items-start gap-2.5 rounded-lg px-2.5 py-2 pl-2.5 [&>span:first-child]:hidden",
                  active ? "bg-primary-soft/75 text-foreground focus:bg-primary-soft" : "text-foreground",
                )}
              >
                <span
                  className={cn(
                    "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition-colors",
                    active
                      ? "border-primary/25 bg-primary text-primary-foreground"
                      : "border-border bg-surface-2 text-muted-foreground",
                  )}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold leading-snug text-foreground">{t(label)}</span>
                    {active && <Check className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />}
                  </div>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">{t(description)}</p>
                </div>
              </DropdownMenuRadioItem>
            );
          })}
        </DropdownMenuRadioGroup>
        {save.isError && (
          <p role="alert" className="px-2.5 py-1.5 text-[11px] text-destructive">
            {agentErrorMessage(save.error)}
          </p>
        )}
        <DropdownMenuSeparator className="my-1" />
        <DropdownMenuItem
          onSelect={(event) => {
            event.preventDefault();
            toggleMascotAnimated();
          }}
          className="cursor-pointer justify-between rounded-lg px-2.5 py-2 text-xs text-foreground-2 focus:text-foreground"
        >
          <span className="flex items-center gap-2">
            {mascot === "croc" ? (
              <LumiCrocMascot size="xs" staticOnly className="h-4 w-4" />
            ) : (
              <LumiOwlMascot size="xs" staticOnly className="h-4 w-4" />
            )}
            <span>{t("Owl animations")}</span>
          </span>
          <span
            className={cn(
              "rounded-full px-2 py-0.5 text-[10.5px] font-semibold transition-colors",
              mascotAnimated
                ? "bg-teal-soft text-teal"
                : "bg-surface-3 text-muted-foreground",
            )}
          >
            {t(mascotAnimated ? "On" : "Off")}
          </span>
        </DropdownMenuItem>
        {showSettingsLink && (
          <DropdownMenuItem asChild className="cursor-pointer rounded-lg px-2.5 py-2 text-xs text-muted-foreground focus:text-foreground">
            <Link to="/settings/assistant" onClick={onNavigate}>
              <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("Rules & memory")}</span>
            </Link>
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
