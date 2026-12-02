import { Link } from "react-router-dom";
import { FileCheck2, FileText, MessageSquare, MessagesSquare, Sparkles, TrendingUp, type LucideIcon } from "lucide-react";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { useI18n } from "@/i18n";

const TOOLS: ReadonlyArray<{ to: string; icon: LucideIcon; label: string }> = [
  { to: "/trends", icon: TrendingUp, label: "Explore publication trends" },
  { to: "/papers/review", icon: FileCheck2, label: "AI paper review" },
  { to: "/papers/format-check", icon: FileText, label: "Check paper format" },
  { to: "/reports", icon: FileText, label: "View your reports" },
  { to: "/communities", icon: MessageSquare, label: "Explore research communities" },
  { to: "/forum", icon: MessagesSquare, label: "Visit the Research Forum" },
];

/** Focuses the search composer when the hash link targets it. */
function focusComposer(event: React.MouseEvent<HTMLAnchorElement>) {
  const target = document.getElementById("home-research-heading");
  if (!target) return;
  event.preventDefault();
  target.scrollIntoView({ behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
  target.querySelector<HTMLInputElement>('input[type="search"]')?.focus({ preventScroll: true });
}

/** Shortcuts to the research tools around a paper. */
export function HomeTools() {
  const { t } = useI18n();
  return <Panel aria-labelledby="home-tools-heading">
    <PanelHeader title={<span id="home-tools-heading">{t("Research tools")}</span>} />
    <ul className="px-2 pb-2">
      <li><a href="#home-research-heading" onClick={focusComposer} className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13.5px] font-medium text-foreground transition-colors hover:bg-surface-2 [&_svg]:size-4 [&_svg]:text-teal"><Sparkles aria-hidden="true" />{t("Start with a question")}</a></li>
      {TOOLS.map(({ to, icon: Icon, label }) => <li key={to}><Link to={to} className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13.5px] font-medium text-foreground transition-colors hover:bg-surface-2 [&_svg]:size-4 [&_svg]:text-muted-foreground"><Icon aria-hidden="true" />{t(label)}</Link></li>)}
    </ul>
  </Panel>;
}
