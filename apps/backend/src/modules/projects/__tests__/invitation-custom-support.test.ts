import { describe, expect, it } from "vitest";
import { MENTOR_SUPPORT_AREAS } from "@trend/shared-types";
import { officialInvitationDossierSchema } from "../mentorship-dossier.js";
import { needScopeConfirmationSchema } from "../project-mentorship.controller.js";
import { canConfirmSharedMentorScope } from "../project-mentorship.rules.js";

const brief = (supportAreas: string[]) => ({ presentation: "BRIEF", researchSummary: "Study clinical AI.", sharingConfirmed: true, expectations: { supportAreas } });
describe("custom support in mentor invitations", () => {
  it("accepts eight predefined areas and one trimmed custom request without changing the brief contract", () => {
    const areas = MENTOR_SUPPORT_AREAS.map(area => area.id);
    expect(officialInvitationDossierSchema.parse(brief([...areas, "  Góp ý hồ sơ đạo đức nghiên cứu  "])).expectations?.supportAreas).toEqual([...areas, "Góp ý hồ sơ đạo đức nghiên cứu"]);
    expect(officialInvitationDossierSchema.parse(brief([])).expectations?.supportAreas).toEqual([]);
  });
  it.each([["   "], ["test"], ["123456"], ["a".repeat(81)], ["Custom research support", "Another research request"], ["DATA_ANALYSIS", "DATA_ANALYSIS"]].map(support => ({ support })))("rejects invalid or excessive custom content $support", ({ support }) => {
    expect(officialInvitationDossierSchema.safeParse(brief(support)).success).toBe(false);
  });
  it("accepts a long shared custom confirmation but never lets another actor or unshared content claim support", () => {
    const area = "Discuss the study ethics application and informed consent for participants";
    expect(area.length).toBeLessThanOrEqual(80);
    const confirmation = needScopeConfirmationSchema.parse({ needId: `support-${area.toLowerCase()}`, needTitle: area, response: "NEEDS_DISCUSSION" });
    const input = { actorId: "lecturer", mentorUserId: "lecturer", action: "ACCEPTED", sharedSupportAreas: [area], confirmations: [confirmation] };
    expect(canConfirmSharedMentorScope(input)).toBe(true);
    expect(canConfirmSharedMentorScope({ ...input, actorId: "owner" })).toBe(false);
    expect(canConfirmSharedMentorScope({ ...input, sharedSupportAreas: ["DATA_ANALYSIS"] })).toBe(false);
  });
});
