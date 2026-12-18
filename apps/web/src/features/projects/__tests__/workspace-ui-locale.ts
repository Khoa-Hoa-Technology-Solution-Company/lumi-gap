import { projectWorkspaceVi } from "@/i18n/locales/project-workspace";

export function vietnameseWorkspaceI18n(overrides?: Record<string, string>) {
  const dictionary: Record<string, string> = {
    ...projectWorkspaceVi,
    "Add paper": "Thêm bài báo",
    Close: "Đóng",
    Previous: "Trước",
    Next: "Tiếp",
    ...overrides,
  };
  return {
    language: "vi" as const,
    t: (key: string, values?: Record<string, string | number>) =>
      (dictionary[key] ?? key).replace(/\{\{(\w+)\}\}/g, (match, name: string) => String(values?.[name] ?? match)),
  };
}
