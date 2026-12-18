import { describe, expect, it } from "vitest";
import { manuscriptAiSchema } from "../dto/manuscript-ai.schema.js";

// Stable Report 5 IDs link these regression checks to the unit-test workbook.
// N: normal, A: abnormal, B: boundary. Expected values are part of the test specification.

describe("Report 5 FN-021: manuscriptAiSchema — Writing assistance", () => {
  // Match the selection to the source text and require an instruction for custom edits.
  // Select “data” at offsets 0 to 4 in a saved file and request a rewrite.
  it("UT-098 [N] Rewrite the selected text.", () => {
    expect(manuscriptAiSchema.safeParse({ fileId: "781b1e98-053d-4ea9-b734-38153e4b9472", original: "data", action: "rewrite", from: 0, to: 4 })).toMatchObject({ success: true });
  });

  it("UT-099 [A] The range ends at 3.", () => {
    expect(manuscriptAiSchema.safeParse({ fileId: "781b1e98-053d-4ea9-b734-38153e4b9472", original: "data", action: "rewrite", from: 0, to: 3 })).toMatchObject({ success: false });
  });

  it("UT-100 [A] The range runs backwards.", () => {
    expect(manuscriptAiSchema.safeParse({ fileId: "781b1e98-053d-4ea9-b734-38153e4b9472", original: "data", action: "rewrite", from: 5, to: 4 })).toMatchObject({ success: false });
  });

  it("UT-101 [B] Rewrite an empty selection.", () => {
    expect(manuscriptAiSchema.safeParse({ fileId: "781b1e98-053d-4ea9-b734-38153e4b9472", original: "", action: "rewrite", from: 0, to: 0 })).toMatchObject({ success: false });
  });

  it("UT-102 [B] Continue at the cursor.", () => {
    expect(manuscriptAiSchema.safeParse({ fileId: "781b1e98-053d-4ea9-b734-38153e4b9472", original: "", action: "continue", from: 0, to: 0 })).toMatchObject({ success: true });
  });

  it("UT-103 [A] Custom edit without instructions.", () => {
    expect(manuscriptAiSchema.safeParse({ fileId: "781b1e98-053d-4ea9-b734-38153e4b9472", original: "data", action: "custom", from: 0, to: 4 })).toMatchObject({ success: false });
  });

  it("UT-104 [N] Custom edit with instructions.", () => {
    expect(manuscriptAiSchema.safeParse({
      fileId: "781b1e98-053d-4ea9-b734-38153e4b9472",
      original: "data",
      action: "custom",
      from: 0,
      to: 4,
      instruction: "Use past tense.",
    })).toMatchObject({ success: true });
  });
});
