import { useId, useState } from "react";
import type { PublicProjectSettings } from "@trend/shared-types";
import { useI18n } from "@/i18n";
import { researchOutcomesApi } from "../api/research-outcomes.api";
import { useWorkspaceResource } from "../hooks/use-workspace";

export const defaultPublicSettings: PublicProjectSettings = {
  keywords: [], objectives: [], questions: [], outcomes: "", showTeamCounts: false, outputs: [], publications: [],
};

export function ProjectPublicSettingsFields({ projectId, value, onChange }: {
  projectId: string;
  value: PublicProjectSettings;
  onChange: (value: PublicProjectSettings) => void;
}) {
  const { language } = useI18n();
  const vi = language === "vi";
  const id = useId();
  const [outputsOpen, setOutputsOpen] = useState(false);
  const [publicationsOpen, setPublicationsOpen] = useState(false);
  const outputs = useWorkspaceResource(projectId, "research-output-list", () => researchOutcomesApi.listOutputs(projectId), null, outputsOpen);
  const attempts = useWorkspaceResource(projectId, "publication-attempts", () => researchOutcomesApi.listAttempts(projectId), null, publicationsOpen);
  const eligibleOutputs = (outputs.data ?? []).filter(item => !item.archived && item.accessLevel !== "PROJECT_PRIVATE" && item.currentVersion.versionId);
  const eligiblePublications = (attempts.data ?? []).filter(item => item.status === "PUBLISHED" && item.version && item.publishedTitle && (item.publicationUrl || item.doi));

  return <div className="space-y-4 border-t border-border/70 pt-4">
    {([
      ["keywords", vi ? "Từ khóa công khai" : "Public keywords", 80],
      ["objectives", vi ? "Mục tiêu công khai" : "Public objectives", 300],
      ["questions", vi ? "Câu hỏi công khai" : "Public research questions", 300],
    ] as const).map(([key, label, max]) => <label key={key} htmlFor={id + key} className="block space-y-1 text-sm font-medium">
      <span>{label}</span>
      <textarea id={id + key} className="project-form-textarea" rows={2} value={value[key].join("\n")}
        onChange={event => onChange({ ...value, [key]: event.target.value.split("\n").slice(0, 10).map(line => line.slice(0, max)) })} />
      <span className="block text-xs font-normal text-muted-foreground">{vi ? "Mỗi dòng một mục, tối đa 10 mục." : "One item per line, up to 10 items."}</span>
    </label>)}
    <label className="block space-y-1 text-sm font-medium">
      <span>{vi ? "Tổng kết kết quả công khai" : "Public outcomes summary"}</span>
      <textarea className="project-form-textarea" rows={3} maxLength={2000} value={value.outcomes}
        onChange={event => onChange({ ...value, outcomes: event.target.value })} />
    </label>
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={value.showTeamCounts} onChange={event => onChange({ ...value, showTeamCounts: event.target.checked })} />
      {vi ? "Hiển thị số thành viên và cố vấn" : "Show member and mentor counts"}
    </label>
    <details className="space-y-2 border-t border-border/60 pt-3" onToggle={event => setOutputsOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer text-sm font-medium">{vi ? "Chọn sản phẩm công khai" : "Select public outputs"}</summary>
      <p className="text-xs text-muted-foreground">{vi ? "Chọn phiên bản hiện tại của sản phẩm đã cho phép chia sẻ thông tin hoặc liên kết ngoài." : "Select the current version of outputs that allow metadata sharing or external links."}</p>
      {outputs.isError ? <p role="alert" className="text-sm text-destructive">{vi ? "Không tải được sản phẩm." : "Could not load outputs."}</p>
        : outputs.isLoading ? <p role="status" className="text-sm text-muted-foreground">{vi ? "Đang tải sản phẩm…" : "Loading outputs…"}</p>
          : !eligibleOutputs.length && <p className="text-sm text-muted-foreground">{vi ? "Chưa có sản phẩm đủ điều kiện." : "No eligible outputs."}</p>}
      {eligibleOutputs.map(item => {
        const selection = value.outputs.find(row => row.id === item.id && row.versionId === item.currentVersion.versionId);
        const rest = value.outputs.filter(row => row.id !== item.id);
        return <div key={item.id} className="space-y-2 border-b border-border/60 py-2">
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={!!selection} onChange={event => onChange({
              ...value, outputs: event.target.checked ? [...rest, { id: item.id, versionId: item.currentVersion.versionId!, exposure: "METADATA", description: "" }] : rest,
            })} />
            <span>{item.title} · {item.currentVersion.versionLabel}</span>
          </label>
          {selection && <div className="space-y-2 pl-5">
            {item.accessLevel === "EXTERNAL_PUBLIC" && (item.currentVersion.externalUrl || item.currentVersion.doi) && <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={selection.exposure === "LINK"} onChange={event => onChange({ ...value,
                outputs: value.outputs.map(row => row.id === item.id ? { ...row, exposure: event.target.checked ? "LINK" : "METADATA" } : row),
              })} />{vi ? "Hiển thị liên kết ngoài" : "Show the external link"}
            </label>}
            <label className="flex flex-wrap items-center gap-2 text-sm">
              <span>{vi ? "Công khai từ ngày (UTC, tùy chọn)" : "Publish from (UTC, optional)"}</span>
              <input type="date" className="rounded-md border border-input bg-background px-2 py-1" value={selection.publishFrom ?? ""}
                onChange={event => onChange({ ...value, outputs: value.outputs.map(row => row.id === item.id
                  ? { ...row, publishFrom: event.target.value || undefined } : row) })} />
            </label>
            <label className="block space-y-1 text-sm">
              <span>{vi ? "Mô tả công khai (tùy chọn)" : "Public description (optional)"}</span>
              <textarea className="project-form-textarea" rows={2} maxLength={1000} value={selection.description} onChange={event => onChange({ ...value,
                outputs: value.outputs.map(row => row.id === item.id ? { ...row, description: event.target.value } : row),
              })} />
            </label>
          </div>}
        </div>;
      })}
      {outputs.isSuccess && value.outputs.filter(row => !eligibleOutputs.some(item => item.id === row.id && item.currentVersion.versionId === row.versionId)).map(row => (
        <button key={row.id} className="block py-1 text-sm text-primary hover:underline" type="button"
          onClick={() => onChange({ ...value, outputs: value.outputs.filter(item => item.id !== row.id) })}>
          {vi ? "Bỏ lựa chọn phiên bản cũ hoặc đã thu hồi" : "Clear outdated or revoked output selection"}
        </button>
      ))}
    </details>
    <details className="space-y-2 border-t border-border/60 pt-3" onToggle={event => setPublicationsOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer text-sm font-medium">{vi ? "Chọn công bố hiển thị" : "Select publications to display"}</summary>
      {attempts.isError ? <p role="alert" className="text-sm text-destructive">{vi ? "Không tải được công bố." : "Could not load publications."}</p>
        : attempts.isLoading ? <p role="status" className="text-sm text-muted-foreground">{vi ? "Đang tải công bố…" : "Loading publications…"}</p>
          : !eligiblePublications.length && <p className="text-sm text-muted-foreground">{vi ? "Chưa có bản ghi đã công bố." : "No published records."}</p>}
      {eligiblePublications.map(item => {
        const selection = value.publications.find(row => row.id === item.id && row.version === item.version);
        return <div key={item.id} className="space-y-2 border-b border-border/60 py-2 text-sm">
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={!!selection}
              onChange={event => {
                const rest = value.publications.filter(row => row.id !== item.id);
                onChange({ ...value, publications: event.target.checked ? [...rest, { id: item.id, version: item.version! }] : rest });
              }} />
            <span>{item.publishedTitle} · {item.venueName}</span>
          </label>
          {selection && <label className="flex flex-wrap items-center gap-2 pl-5">
            <span>{vi ? "Công khai từ ngày (UTC, tùy chọn)" : "Publish from (UTC, optional)"}</span>
            <input type="date" className="rounded-md border border-input bg-background px-2 py-1" value={selection.publishFrom ?? ""}
              onChange={event => onChange({ ...value, publications: value.publications.map(row => row.id === item.id
                ? { ...row, publishFrom: event.target.value || undefined } : row) })} />
          </label>}
        </div>;
      })}
      {attempts.isSuccess && value.publications.filter(row => !eligiblePublications.some(item => item.id === row.id && item.version === row.version)).map(row => (
        <button key={row.id} className="block py-1 text-sm text-primary hover:underline" type="button"
          onClick={() => onChange({ ...value, publications: value.publications.filter(item => item.id !== row.id) })}>
          {vi ? "Bỏ lựa chọn công bố đã thay đổi" : "Clear changed publication selection"}
        </button>
      ))}
    </details>
  </div>;
}
