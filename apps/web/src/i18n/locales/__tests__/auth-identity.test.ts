import { describe, expect, it } from "vitest";
import { en } from "../en";
import { vi } from "../vi";
import { authIdentityEn, authIdentityVi } from "../auth-identity";

describe("unified identity dictionary composition", () => {
  it("retains every Vietnamese identity translation after the English fallback", () => {
    for (const key of Object.keys(authIdentityEn) as Array<keyof typeof authIdentityEn>) {
      expect(en[key]).toBe(authIdentityEn[key]);
      expect(vi[key]).toBe(authIdentityVi[key]);
    }
  });
});
