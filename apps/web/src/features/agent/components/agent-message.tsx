import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ArrowUpRight, Bot, Brain, Check, FileText, Loader2 } from "lucide-react";
import type { AgentAction, AgentMessage } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { cn } from "@/utils/cn";
import { useI18n } from "@/i18n";
import { agentApi, agentErrorMessage, agentKeys } from "../api/agent.api";

/** Starter questions shown before the first message. */
export const AGENT_SUGGESTIONS = [
  "What is trending in large language models?",
  "Find recent papers on federated learning",
  "Summarize my Library",
  "Create a project on Vietnamese RAG and add 3 relevant papers",
  "How do I find research gaps?",
];

function ActionCard({ action, conversationId }: { action: AgentAction; conversationId: string }) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [error, setError] = useState("");
  const resolve = useMutation({
    mutationFn: (decision: "confirm" | "reject") => (decision === "confirm" ? agentApi.confirm(action.id) : agentApi.reject(action.id)),
    onSuccess: () => { setError(""); void queryClient.invalidateQueries({ queryKey: agentKeys.conversation(conversationId) }); },
    onError: (err) => setError(agentErrorMessage(err)),
  });
  const pending = action.status === "PENDING";
  const tone = action.status === "CONFIRMED" ? "border-emerald-300 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/40"
    : action.status === "FAILED" ? "border-destructive/40 bg-destructive/5"
    : pending ? "border-blue-300 bg-blue-50/70 dark:border-blue-900 dark:bg-blue-950/40" : "border-border bg-muted/40";
  const statusLabel: Record<AgentAction["status"], string> = { PENDING: "Waiting for your confirmation", CONFIRMED: "Done", REJECTED: "Cancelled", FAILED: "Failed", EXPIRED: "Expired" };
  return (
    <div className={cn("mt-2 rounded-xl border p-3 text-sm", tone)}>
      <p className="font-medium text-foreground">{action.summary}</p>
      <p className="mt-0.5 text-xs text-muted-foreground">{t(statusLabel[action.status])}{action.resultMessage ? ` · ${action.resultMessage}` : ""}</p>
      {error && <p role="alert" className="mt-1 text-xs text-destructive">{error}</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        {pending && <>
          <Button size="sm" className="h-8" disabled={resolve.isPending} onClick={() => resolve.mutate("confirm")}>
            {resolve.isPending && resolve.variables === "confirm" ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Check className="mr-1.5 h-3.5 w-3.5" />}{t("Confirm")}
          </Button>
          <Button size="sm" variant="ghost" className="h-8" disabled={resolve.isPending} onClick={() => resolve.mutate("reject")}>{t("Cancel")}</Button>
        </>}
        {action.status === "CONFIRMED" && action.resultPath && <Button size="sm" variant="outline" className="h-8" onClick={() => navigate(action.resultPath!)}>{t("Open")}<ArrowUpRight className="ml-1 h-3.5 w-3.5" /></Button>}
      </div>
    </div>
  );
}

export function MessageBubble({ message, onNavigate }: { message: AgentMessage; onNavigate: () => void }) {
  const { t } = useI18n();
  if (message.role === "user") {
    return <div className="flex justify-end"><div className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-blue-600 px-3.5 py-2 text-sm text-white" data-no-i18n>{message.content}</div></div>;
  }
  const metadata = message.metadata;
  return (
    <div className="flex gap-2.5">
      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-blue-600 to-indigo-500 text-white"><Bot className="h-4 w-4" /></span>
      <div className="min-w-0 max-w-[88%] flex-1">
        <div className="project-ai-prose break-words rounded-2xl rounded-tl-md bg-muted/70 px-3.5 py-2 text-sm leading-relaxed [&_a]:text-blue-600 [&_a]:underline [&_ol]:list-decimal [&_ol]:pl-5 [&_p+p]:mt-2 [&_ul]:list-disc [&_ul]:pl-5" data-no-i18n>
          <Markdown remarkPlugins={[remarkGfm]} components={{ a: ({ href, children }) => href?.startsWith("/") ? <Link to={href} onClick={onNavigate}>{children}</Link> : <a href={href} target="_blank" rel="noreferrer noopener">{children}</a> }}>{message.content}</Markdown>
        </div>
        {!!metadata?.papers?.length && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {metadata.papers.slice(0, 6).map((paper) => (
              <Link key={paper.id} to={`/papers/${paper.id}`} onClick={onNavigate} className="inline-flex max-w-full items-center gap-1 rounded-full border bg-background px-2.5 py-1 text-xs hover:border-blue-400 hover:text-blue-700" title={paper.title} data-no-i18n>
                <FileText className="h-3 w-3 shrink-0" /><span className="truncate">{paper.title}</span>{paper.year ? <span className="shrink-0 text-muted-foreground">· {paper.year}</span> : null}
              </Link>
            ))}
          </div>
        )}
        {!!metadata?.navigation?.length && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {metadata.navigation.map((link) => (
              <Link key={link.path} to={link.path} onClick={onNavigate} className="inline-flex items-center gap-1 rounded-lg bg-blue-600/10 px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-600/20 dark:text-blue-300" data-no-i18n>
                {link.label}<ArrowUpRight className="h-3 w-3" />
              </Link>
            ))}
          </div>
        )}
        {message.actions.map((action) => <ActionCard key={action.id} action={action} conversationId={message.conversationId} />)}
        {!!metadata?.memoriesUsed && <p className="mt-1 flex items-center gap-1 text-[11px] text-muted-foreground"><Brain className="h-3 w-3" />{t("Personalized with your memory")}</p>}
      </div>
    </div>
  );
}
