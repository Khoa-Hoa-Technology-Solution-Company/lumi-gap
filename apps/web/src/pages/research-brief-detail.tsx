import { useParams } from "react-router-dom";
import { ResearchBriefDetail } from "@/features/research-briefs/components/research-brief-detail";

export function ResearchBriefDetailPage() {
  const { id } = useParams<{ id: string }>();
  return id ? <ResearchBriefDetail id={id} /> : null;
}
