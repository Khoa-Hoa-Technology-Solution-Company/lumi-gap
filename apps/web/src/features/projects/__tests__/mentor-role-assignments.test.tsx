// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { MentorRoleAssignments } from "../components/mentor-role-assignments";
it("retires role assignment controls without sending requests", () => {
  expect(renderToStaticMarkup(<MentorRoleAssignments projectId="project" />)).toBe("");
});
