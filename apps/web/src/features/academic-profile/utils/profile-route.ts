import type { EditSection } from "../components/academic-profile-inline-editor";

const EDIT_SECTIONS: readonly EditSection[] = [
  "basic",
  "academic",
  "research",
  "links",
  "works",
  "availability",
  "cover",
  "intro",
  "affiliation",
  "link",
];

export function resolveAcademicProfilePath(profile: {
  userId: string;
  publicHandle?: string | null;
}): string {
  const handle = profile.publicHandle?.trim();
  return handle
    ? `/u/${encodeURIComponent(handle)}`
    : `/academics/${encodeURIComponent(profile.userId)}`;
}

export function resolveProfileEditSection(raw: string | null): EditSection | null {
  if (raw === "1" || raw === "about") return "basic";
  return EDIT_SECTIONS.find(section => section === raw) ?? null;
}
