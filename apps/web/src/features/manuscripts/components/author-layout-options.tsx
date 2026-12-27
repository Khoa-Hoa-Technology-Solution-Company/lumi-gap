import { AUTHOR_LAYOUT_MODES, type AuthorLayoutMode } from "@trend/shared-types";

export function AuthorLayoutOptions({ vi, mode, onChange, name, includeTitlePage = false }: {
  name: string; vi: boolean; mode: AuthorLayoutMode; onChange: (mode: AuthorLayoutMode) => void; includeTitlePage?: boolean;
}) {
  const labels = vi
    ? { identified: "Có tên tác giả", anonymous: "Phản biện ẩn danh", separate: "Trang tiêu đề riêng" }
    : { identified: "Identified", anonymous: "Anonymous review", separate: "Separate title page" };

  return <>
    <legend className="text-sm font-medium">{vi ? "Hình thức nộp" : "Submission format"}</legend>
    <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
      {AUTHOR_LAYOUT_MODES.map(key => key === "separate" && !includeTitlePage ? null : (
        <label key={key} className="inline-flex cursor-pointer items-center gap-2">
          <input type="radio" name={name} checked={mode === key} onChange={() => onChange(key)} />
          {labels[key]}
        </label>
      ))}
    </div>
  </>;
}
