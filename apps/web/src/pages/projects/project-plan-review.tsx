import { Navigate, useLocation, useParams } from "react-router-dom";
import { mentorWorkspaceDestination } from "@/features/projects/utils/mentor-workspace-navigation";

export function ProjectPlanReviewPage() {
  const { id } = useParams();
  const { pathname, search, hash } = useLocation();
  if (!id) return null;
  return <Navigate replace to={mentorWorkspaceDestination(pathname + search + hash)} />;
}
