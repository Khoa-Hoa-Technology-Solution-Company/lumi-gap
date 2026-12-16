import { describe, expect, it } from "vitest";
import { resolveReportCreditCost, getAiActionCost } from "../credit-policy.js";

// Stable Report 5 IDs link these regression checks to the unit-test workbook.
// N: normal, A: abnormal, B: boundary. Expected values are part of the test specification.

describe("Report 5 FN-044: resolveReportCreditCost — Report pricing", () => {
  // Apply the rate for the selected report mode. Deep analysis takes priority.
  // Select report options before charging the wallet.
  it("UT-205 [N] Standard report", () => {
    expect(resolveReportCreditCost({}).cost).toBe(50);
  });

  it("UT-206 [N] Fast report", () => {
    expect(resolveReportCreditCost({ fast: true }).cost).toBe(20);
  });

  it("UT-207 [N] Deep analysis", () => {
    expect(resolveReportCreditCost({ deepAnalysis: true }).cost).toBe(100);
  });

  it("UT-208 [B] Both fast and deep selected", () => {
    expect(resolveReportCreditCost({ deepAnalysis: true, fast: true }).cost).toBe(100);
  });
});

describe("Report 5 FN-045: getAiActionCost — Credit charges", () => {
  // Return the configured number of credits for each action.
  // Read the charge without writing to the wallet.
  it("UT-209 [B] Semantic search", () => {
    expect(getAiActionCost("semantic_search")).toBe(0);
  });

  it("UT-210 [N] AI ranking", () => {
    expect(getAiActionCost("search_rerank")).toBe(5);
  });

  it("UT-211 [N] Gap generation", () => {
    expect(getAiActionCost("generate_gaps")).toBe(30);
  });

  it("UT-212 [N] Gap closure check", () => {
    expect(getAiActionCost("gap_closure_check")).toBe(10);
  });

  it("UT-213 [N] Project chat message", () => {
    expect(getAiActionCost("project_chat_message")).toBe(1);
  });

  it("UT-214 [N] Paper request", () => {
    expect(getAiActionCost("paper_request")).toBe(100);
  });
});
