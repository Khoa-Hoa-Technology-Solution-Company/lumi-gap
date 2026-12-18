import { describe, expect, it } from "vitest";
import {
  validateResearchOutputUpload,
  validateSafeExternalUrl,
} from "../src/modules/projects/research-output.service.js";
import { comparePublishedAuthorsWithAttribution } from "../src/modules/projects/research-publication-outcome.service.js";

describe("Research Output Upload Security & Validation", () => {
  it("accepts valid CSV and JSON files and computes SHA-256", () => {
    const csv = Buffer.from("epoch,loss,acc\n1,0.52,0.84\n2,0.31,0.91\n", "utf8");
    const res = validateResearchOutputUpload(csv, "experiment-results.csv");
    expect(res.ext).toBe(".csv");
    expect(res.normalizedContentType).toBe("text/csv");
    expect(res.checksumSha256).toHaveLength(64);

    const json = Buffer.from(JSON.stringify({ f1: 0.92, dataset: "v1" }), "utf8");
    const jsonRes = validateResearchOutputUpload(json, "metrics.json");
    expect(jsonRes.normalizedContentType).toBe("application/json");
  });

  it("rejects unsafe executables, scripts, HTML, SVG, and macro-enabled office files", () => {
    const payload = Buffer.from("echo hacked", "utf8");
    for (const bad of ["run.sh", "script.exe", "page.html", "vector.svg", "macro.xlsm"]) {
      expect(() => validateResearchOutputUpload(payload, bad)).toThrow(/unsupported or unsafe/i);
    }
  });

  it("rejects spoofed PDF files lacking %PDF magic signature and binary payloads disguised as CSV", () => {
    expect(() =>
      validateResearchOutputUpload(Buffer.from("not a real pdf", "utf8"), "fake.pdf"),
    ).toThrow(/invalid pdf/i);

    expect(() =>
      validateResearchOutputUpload(Buffer.from([0x4d, 0x5a, 0x00, 0x01, 0x02]), "binary.csv"),
    ).toThrow(/binary data/i);
  });

  it("rejects oversized files (>25MB) and guides users toward external repositories", () => {
    const huge = Buffer.alloc(26 * 1024 * 1024, 0x61);
    expect(() => validateResearchOutputUpload(huge, "huge.csv")).toThrow(/zenodo/i);
  });
});

describe("External Research Output URL & GitHub Versioning", () => {
  it("blocks localhost and private/metadata IPs to prevent SSRF", () => {
    for (const url of [
      "http://localhost:8080/secret",
      "http://127.0.0.1/admin",
      "http://169.254.169.254/latest/meta-data/",
      "http://192.168.1.5/file.csv",
      "ftp://example.com/data.csv",
    ]) {
      expect(() => validateSafeExternalUrl(url)).toThrow();
    }
  });

  it("distinguishes immutable GitHub commit SHA / release tag from mutable main branch", () => {
    const mainBranch = validateSafeExternalUrl("https://github.com/lumigap/exp-code/tree/main");
    expect(mainBranch.isImmutableRef).toBe(false);
    expect(mainBranch.githubRepo?.owner).toBe("lumigap");
    expect(mainBranch.githubRepo?.repo).toBe("exp-code");
    expect(mainBranch.githubRepo?.branch).toBe("main");

    const commitRef = validateSafeExternalUrl(
      "https://github.com/lumigap/exp-code/commit/35f914281fad1908ffbced0f7aa13ce2ffa7f383",
    );
    expect(commitRef.isImmutableRef).toBe(true);
    expect(commitRef.githubRepo?.commitSha).toBe("35f914281fad1908ffbced0f7aa13ce2ffa7f383");

    const releaseRef = validateSafeExternalUrl(
      "https://github.com/lumigap/exp-code/releases/tag/v1.0.0",
    );
    expect(releaseRef.isImmutableRef).toBe(true);
    expect(releaseRef.githubRepo?.releaseTag).toBe("v1.0.0");
  });

  it("marks Zenodo DOI links as immutable references", () => {
    const zenodo = validateSafeExternalUrl("https://doi.org/10.5281/zenodo.1234567");
    expect(zenodo.isImmutableRef).toBe(true);
  });
});

describe("Publication Authorship Consistency Comparison", () => {
  it("returns MATCHED when published authors match confirmed attribution including diacritics", () => {
    const res = comparePublishedAuthorsWithAttribution(
      ["Nguyễn Văn An", "TS. Lê Minh Quân"],
      ["Nguyen Van An", "Le Minh Quan"],
    );
    expect(res.status).toBe("MATCHED");
    expect(res.missingDeclaredAuthors).toEqual([]);
    expect(res.unlistedPublishedAuthors).toEqual([]);
  });

  it("returns MISMATCH without auto-concluding misconduct when an attributed author is omitted", () => {
    const res = comparePublishedAuthorsWithAttribution(
      ["Nguyễn Văn An", "TS. Lê Minh Quân"],
      ["Nguyen Van An", "External Unlisted Person"],
    );
    expect(res.status).toBe("MISMATCH");
    expect(res.missingDeclaredAuthors).toContain("TS. Lê Minh Quân");
    expect(res.unlistedPublishedAuthors).toContain("External Unlisted Person");
    expect(res.summary).toMatch(/clarification\/review/i);
  });
});
