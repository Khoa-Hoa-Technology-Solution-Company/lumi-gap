import type { QueryClient } from "@tanstack/react-query";

/** Eligibility decisions also change discovery, pending work and resource access. */
export function invalidateAcademicAccess(client: QueryClient) {
  return Promise.all(["academic-safety", "academic-profile", "academic-profiles", "academic-support", "mentor-workspace", "mentor-access", "project", "projects", "project-workspace", "review-center", "review-requests", "reviews", "review-opportunities", "submissions", "workspace-tasks", "project-research", "research-contributions", "current-user"].map(key => client.invalidateQueries({ queryKey: [key] })));
}
