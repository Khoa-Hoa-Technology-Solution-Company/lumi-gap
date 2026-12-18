// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { identityFixture } from "../../../../../../tests/fixtures/academic-profile";
import { AcademicIdentitySummary, profileIdentity } from "../components/academic-identity-summary";
import { InstitutionBrand } from "../components/institution-brand";
import { resolveAcademicIdentity } from "../utils/academic-identity-presentation";
import { FPT_UNIVERSITY_INSTITUTION_ID, FPT_UNIVERSITY_ROR_ID, resolveFptAffiliationKind, resolveInstitutionBrand } from "../utils/institution-branding";

vi.mock("@/i18n", () => ({ useI18n: () => ({ t: (key: string) => key, language: "en" }) }));
let root: Root;
let container: HTMLDivElement;
beforeEach(() => { Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); container = document.createElement("div"); document.body.append(container); root = createRoot(container); });
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });
async function render(node: ReactNode) { await act(async () => root.render(node)); }

describe("institution matching uses canonical identifiers only", () => {
  it("matches FPT University by canonical slug even when the environment issued a different id", () => {
    expect(resolveInstitutionBrand({ institutionSlug: "fpt-university", institutionId: "7d1c2a54-0000-4000-8000-00000000abcd" })?.key).toBe("fpt-university");
    expect(resolveInstitutionBrand({ institutionSlug: "fpt-university-fake" })).toBeNull();
  });
  it("matches FPT University by institution id or ROR id, in any accepted form", () => {
    expect(resolveInstitutionBrand({ institutionId: FPT_UNIVERSITY_INSTITUTION_ID })?.key).toBe("fpt-university");
    expect(resolveInstitutionBrand({ institutionId: ` ${FPT_UNIVERSITY_INSTITUTION_ID.toUpperCase()} ` })?.key).toBe("fpt-university");
    expect(resolveInstitutionBrand({ rorId: FPT_UNIVERSITY_ROR_ID })?.key).toBe("fpt-university");
    expect(resolveInstitutionBrand({ rorId: `https://ror.org/${FPT_UNIVERSITY_ROR_ID}/` })?.key).toBe("fpt-university");
  });

  it.each([
    ["no identifiers", {}],
    ["a different institution id", { institutionId: "00000000-0000-4000-8000-0000000000ff" }],
    ["a different ROR id", { rorId: "https://ror.org/01ej9dk98" }],
    ["empty identifiers", { institutionId: "  ", rorId: "" }],
  ])("does not brand %s", (_label, ref) => {
    expect(resolveInstitutionBrand(ref)).toBeNull();
  });

  it("never matches by display name, even an exact FPT University name", async () => {
    const profile = identityFixture();
    expect(profile.affiliation.institutionName).toBe("FPT University");
    expect(profile.affiliation.institutionId).toBeUndefined();
    await render(<InstitutionBrand name="FPT University" institution={profile.affiliation} />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("[data-institution-brand]")?.getAttribute("data-institution-brand")).toBe("generic");
  });

  it("distinguishes the FPT Education host affiliation from FPT University", () => {
    expect(resolveFptAffiliationKind({ institutionId: FPT_UNIVERSITY_INSTITUTION_ID, hostInstitution: true })).toBe("FPT_UNIVERSITY");
    expect(resolveFptAffiliationKind({ institutionId: "00000000-0000-4000-8000-0000000000aa", hostInstitution: true })).toBe("FPT_EDUCATION");
    expect(resolveFptAffiliationKind({ institutionId: "00000000-0000-4000-8000-0000000000aa", hostInstitution: false })).toBeNull();
    // The host flag alone must not earn the FPT University logo.
    expect(resolveInstitutionBrand({ hostInstitution: true })).toBeNull();
  });
});

describe("institution branding never changes verification", () => {
  it("renders the official logo and FPT accent with accessible light and dark colours", async () => {
    await render(<InstitutionBrand name="FPT University" institution={{ institutionId: FPT_UNIVERSITY_INSTITUTION_ID }} />);
    const logo = container.querySelector("img")!;
    expect(logo.getAttribute("src")).toBe("/institutions/fpt-university-mark.png");
    expect(logo.getAttribute("alt")).toBe("");
    const name = container.querySelector("[data-institution-brand]")!.lastElementChild!;
    expect(name.className).toContain("text-[#B34700]");
    expect(name.className).toContain("dark:text-[#FF9A5C]");
  });

  it.each(["PENDING", "NOT_SUBMITTED", "REJECTED", "UNVERIFIED"] as const)("keeps an unverified (%s) branded institution unverified", status => {
    const profile = identityFixture();
    profile.affiliation.institutionId = FPT_UNIVERSITY_INSTITUTION_ID;
    profile.affiliation.hostInstitution = true;
    profile.affiliation.affiliationVerificationStatus = status;
    expect(resolveInstitutionBrand(profile.affiliation)).not.toBeNull();
    expect(resolveAcademicIdentity(profile).scopes).toEqual([]);
    expect(resolveAcademicIdentity(profile).affiliationVerified).toBe(false);
  });

  it("keeps the blue verification badge separate from the logo and does not render it for a branded unverified profile", async () => {
    const unverified = identityFixture();
    unverified.affiliation.institutionId = FPT_UNIVERSITY_INSTITUTION_ID;
    unverified.affiliation.affiliationVerificationStatus = "PENDING";
    await render(<AcademicIdentitySummary identity={profileIdentity(unverified)} />);
    expect(container.querySelector("img")?.getAttribute("src")).toBe("/institutions/fpt-university-mark.png");
    expect(container.querySelector("button")).toBeNull();

    const verified = identityFixture();
    verified.affiliation.institutionId = FPT_UNIVERSITY_INSTITUTION_ID;
    verified.affiliation.affiliationVerificationStatus = "VERIFIED";
    await render(<AcademicIdentitySummary identity={profileIdentity(verified)} />);
    expect(container.querySelector("img")?.getAttribute("src")).toBe("/institutions/fpt-university-mark.png");
    expect(container.querySelectorAll("button")).toHaveLength(1);
    expect(container.querySelector("button")?.getAttribute("class")).toContain("text-primary");
  });

  it("does not verify a logo-less institution that only claims to be FPT", () => {
    const profile = identityFixture("unverified");
    profile.affiliation.institutionName = "FPT University";
    expect(resolveAcademicIdentity(profile).scopes).toEqual([]);
  });
});

describe("logo fallback and compact responsive layout", () => {
  it("falls back to the generic university icon when the logo fails to load", async () => {
    await render(<InstitutionBrand name="FPT University" institution={{ rorId: FPT_UNIVERSITY_ROR_ID }} />);
    expect(container.querySelector("img")).not.toBeNull();
    await act(async () => { container.querySelector("img")!.dispatchEvent(new Event("error")); });
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    expect(container.textContent).toBe("FPT University");
  });

  it("uses the generic icon and neutral text for unregistered institutions", async () => {
    await render(<InstitutionBrand name="University of Melbourne" institution={{ institutionId: "00000000-0000-4000-8000-0000000000bb" }} />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("svg")).not.toBeNull();
    const name = container.querySelector("[data-institution-brand]")!.lastElementChild!;
    expect(name.className).not.toContain("B34700");
  });

  it("adds motion only as a safe, reducible enhancement", async () => {
    await render(<InstitutionBrand name="FPT University" institution={{ institutionSlug: "fpt-university" }} />);
    const wrapper = container.querySelector("[data-institution-brand]")!;
    expect(wrapper.className).toContain("group");
    expect(wrapper.className).toContain("motion-reduce:transition-none");
    const sweep = wrapper.firstElementChild!;
    expect(sweep.getAttribute("aria-hidden")).toBe("true");
    expect(sweep.className).toContain("group-hover:translate-x-full");
    expect(sweep.className).toContain("motion-reduce:hidden");
    expect(wrapper.textContent).toBe("FPT University");
  });

  it("stays compact: fixed small logo, wrapping name, shrinkable container", async () => {
    await render(<InstitutionBrand name="Very Long Institution Name For Narrow Mobile Screens" institution={{ institutionId: FPT_UNIVERSITY_INSTITUTION_ID }} />);
    const wrapper = container.querySelector("[data-institution-brand]")!;
    expect(wrapper.className).toContain("inline-flex");
    expect(wrapper.className).toContain("min-w-0");
    expect(wrapper.className).toContain("max-w-full");
    const logo = container.querySelector("img")!;
    expect(logo.className).toContain("w-5");
    expect(logo.className).toContain("shrink-0");
    expect(logo.className).toContain("max-w-full");
    expect(logo.parentElement!.className).toContain("w-8");
    expect(wrapper.className).toContain("rounded-2xl");
    const name = wrapper.lastElementChild!;
    expect(name.className).toContain("min-w-0");
    expect(name.className).toContain("break-words");
  });
});
