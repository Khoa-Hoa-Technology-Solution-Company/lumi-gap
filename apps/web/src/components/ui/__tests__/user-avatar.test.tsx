import { describe, expect, it } from "vitest";
import { getAvatarToneClass, getUserInitials } from "../user-avatar";

describe("getUserInitials", () => {
  it("strips Vietnamese and English academic titles as well as parenthetical tags", () => {
    expect(getUserInitials("TS. Phạm Bảo Ngọc (Demo)")).toBe("BN");
    expect(getUserInitials("PGS.TS. Trần Mai Phương (Demo)")).toBe("MP");
    expect(getUserInitials("TS. Phạm Bảo Ngọc (Work Queue Demo)")).toBe("BN");
    expect(getUserInitials("TS. Lê Đức Hưng (Demo)")).toBe("ĐH");
    expect(getUserInitials("TS. Nguyễn Quang Minh (Demo)")).toBe("QM");
    expect(getUserInitials("Dr. Assoc. Prof. John Smith")).toBe("JS");
  });

  it("extracts last-two-word Vietnamese initials consistently for regular users", () => {
    expect(getUserInitials("Nguyễn Đình Thanh")).toBe("ĐT");
    expect(getUserInitials("Nguyen Dinh Thanh (K18 HCM)")).toBe("DT");
    expect(getUserInitials("Giảng viên (Demo 0ab991)")).toBe("GV");
    expect(getUserInitials("An")).toBe("AN");
    expect(getUserInitials("")).toBe("?");
    expect(getUserInitials(null)).toBe("?");
  });

  it("returns deterministic avatar tone classes for the same seed", () => {
    const a = getAvatarToneClass("user-123");
    const b = getAvatarToneClass("user-123");
    expect(a).toBe(b);
    expect(getAvatarToneClass("")).toContain("bg-muted");
  });
});
