import { Link, useSearchParams } from "react-router-dom";
import { useI18n } from "@/i18n";
import { ResearchOutputsPanel } from "./research-outputs-panel";
import { PublicationAttemptsPanel } from "./publication-attempts-panel";
import { canLeaveWorkspace } from "./workspace-common";

export function ProjectOutcomesWorkspace({ projectId, canEdit, isOwner }: {
  projectId: string; canEdit: boolean; isOwner: boolean;
}) {
  const { language } = useI18n();
  const vi = language === "vi";
  const [params, setParams] = useSearchParams();
  const current = (params.get("outcomeTab") ?? params.get("outcome")) === "publications" ? "publications" : "outputs";
  const sections = [
    { key: "outputs", label: vi ? "Sản phẩm nghiên cứu" : "Research outputs" },
    { key: "publications", label: vi ? "Công bố khoa học" : "Publications" },
  ] as const;

  async function select(key: typeof current) {
    if (current === key || !await canLeaveWorkspace()) return;
    setParams(params => {
      const next = new URLSearchParams(params);
      next.set("outcomeTab", key);
      next.delete("outcome");
      next.delete("output");
      return next;
    });
  }

  return <div className="mx-auto max-w-5xl space-y-5" data-no-i18n>
    <header className="space-y-3 border-b border-border">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-xl font-semibold tracking-tight">{vi ? "Kết quả nghiên cứu" : "Research outcomes"}</h2>
        {isOwner && <Link to={`/projects/${projectId}?tab=members&team=settings&section=privacy`}
          className="text-sm font-medium text-primary hover:underline">{vi ? "Cài đặt trang công khai" : "Public page settings"}</Link>}
      </div>
      <nav className="flex flex-wrap gap-x-5" aria-label={vi ? "Kết quả nghiên cứu" : "Research outcomes"}>
        {sections.map(section => <button key={section.key} type="button" aria-current={current === section.key ? "page" : undefined}
          className="border-b-2 border-transparent py-2 text-sm text-muted-foreground aria-[current=page]:border-primary aria-[current=page]:font-medium aria-[current=page]:text-foreground"
          onClick={() => void select(section.key)}>{section.label}</button>)}
      </nav>
    </header>
    {current === "outputs"
      ? <ResearchOutputsPanel key={projectId} projectId={projectId} canEdit={canEdit} isOwner={isOwner} />
      : <PublicationAttemptsPanel key={projectId} projectId={projectId} isOwner={isOwner} />}
  </div>;
}
