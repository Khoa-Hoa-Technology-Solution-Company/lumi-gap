// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AcademicVerificationBadge } from "../components/academic-verification-badge";
import { OrcidIdentityLink } from "../components/orcid-identity-link";
import { ResearchAvailabilityIndicator } from "../components/research-availability-indicator";

vi.mock("@/i18n", () => ({ useI18n: () => ({ t: (key: string) => key, language: "en" }) }));
let root: Root;
let container: HTMLDivElement;
beforeEach(() => { Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); container = document.createElement("div"); document.body.append(container); root = createRoot(container); });
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });
async function render(node: ReactNode) { await act(async () => root.render(node)); }

describe("scoped academic identity components", () => {
  it("has a single accessible trigger for multiple verified scopes and reveals only projected public facts", async () => {
    await render(<AcademicVerificationBadge scopes={[{ kind: "affiliation", value: "University of Melbourne" }, { kind: "position", value: "Lecturer" }]} />);
    const buttons = container.querySelectorAll("button");
    expect(buttons).toHaveLength(1);
    expect(buttons[0]?.getAttribute("aria-label")).toBe("academicIdentity.verification");
    await act(async () => buttons[0]!.click());
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("University of Melbourne");
    expect(dialog.textContent).toContain("Lecturer");
    expect(dialog.textContent).toContain("academicIdentity.scopeDisclaimer");
    expect(dialog.querySelectorAll("dd")).toHaveLength(2);
    expect(dialog.textContent).not.toMatch(/@|student.id|OAuth|token|reviewer.note/i);
  });
  it("does not render verification for an empty scope list", async () => {
    await render(<AcademicVerificationBadge scopes={[]} />);
    expect(container.querySelector("button")).toBeNull();
  });
  it("explains institutional email ownership without exposing an email address or certifying enrollment", async () => {
    await render(<AcademicVerificationBadge scopes={[{ kind: "email", value: "FPT University" }]} />);
    await act(async () => container.querySelector("button")!.click());
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("academicIdentity.scope.email");
    expect(dialog.textContent).toContain("FPT University");
    expect(dialog.textContent).toContain("academicIdentity.emailDisclaimer");
    expect(dialog.textContent).not.toContain("academicIdentity.scope.position");
    expect(dialog.textContent).not.toContain("@");
  });
  it("supports descriptive identity inside an existing author popover without nesting another interaction", async () => {
    await render(<AcademicVerificationBadge scopes={[{ kind: "affiliation", value: "FPT University" }]} interactive={false} compact />);
    expect(container.querySelector("button")).toBeNull();
    expect(container.textContent).toContain("FPT University");
    expect(container.textContent).toContain("academicIdentity.scope.affiliation");
  });
  it("discloses synthetic verification inside the demo details", async () => {
    await render(<AcademicVerificationBadge scopes={[{ kind: "position", value: "Lecturer" }]} demo />);
    await act(async () => container.querySelector("button")!.click());
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("academicIdentity.demo");
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("academicIdentity.synthetic");
  });
  it.each([true, false])("uses the official icon and explicit authentication state: %s", async authenticated => {
    await render(<OrcidIdentityLink identity={{ identifier: "0000-0002-1825-0097", href: "https://orcid.org/0000-0002-1825-0097", authenticated, sandbox: false, visibility: "PUBLIC" }} />);
    expect(container.querySelector("a")?.href).toBe("https://orcid.org/0000-0002-1825-0097");
    expect(container.querySelector("img")?.getAttribute("src")).toBe(authenticated ? "/orcid/id-authenticated.png" : "/orcid/id-unauthenticated.png");
    expect(container.textContent?.includes("academicIdentity.unauthenticated")).toBe(!authenticated);
    expect(container.textContent?.includes("academicIdentity.orcidAuthenticated")).toBe(authenticated);
  });
  it("limits the header to two relevant availability states and keeps color accompanied by text", async () => {
    await render(<ResearchAvailabilityIndicator role="LECTURER" collaboration mentoring review />);
    expect(container.textContent).toContain("academicIdentity.availability.mentoring");
    expect(container.textContent).toContain("academicIdentity.availability.review");
    expect(container.textContent).not.toContain("academicIdentity.availability.collaboration");
    expect(container.querySelectorAll('[aria-hidden="true"]')).toHaveLength(2);
    expect(container.textContent).not.toMatch(/online|verified/i);
  });
  it("states explicitly when requests are closed", async () => {
    await render(<ResearchAvailabilityIndicator role="STUDENT" collaboration={false} mentoring={false} review={false} />);
    expect(container.textContent).toBe("academicIdentity.availability.closed");
  });
});
