/**
 * Report 5 - system tests TC-WF01..TC-WF05 (manual run on seeded staging).
 *
 * Each test drives one committed workflow end to end through the public API as the real actors,
 * with the real workers and AI providers running. They are skipped unless E2E_REPORT5=1.
 *
 *   E2E_REPORT5=1 E2E_API_URL=https://<staging>/api/v1 pnpm exec playwright test tests/e2e/report5-workflows.spec.ts
 *
 * Accounts and fixtures come from the environment (never commit them):
 *   E2E_STUDENT, E2E_LOW_CREDIT, E2E_LECTURER, E2E_LECTURER2, E2E_ADMIN, E2E_NEW_LECTURER, E2E_NEW_LECTURER2
 *     each "email:password" of a seeded staging account
 *   E2E_GAP_PAPER_IDS   3+ comma-separated active paper ids for the gap analysis
 *   E2E_PROJECT_ID      project owned by E2E_STUDENT (WF-03)
 *   E2E_INSTITUTION_ID  institution of the new lecturers' institutional e-mail domain (WF-04)
 *   E2E_PAYOS_CHECKSUM  PayOS test checksum key of the staging backend (WF-05)
 */
import { createHmac } from "node:crypto";
import { expect, test, type APIRequestContext } from "@playwright/test";

const API = process.env.E2E_API_URL ?? "http://localhost:4000/api/v1";
const REPORT_QUERY = process.env.E2E_REPORT_QUERY ?? "code review";
const GAP_TOPIC = process.env.E2E_GAP_TOPIC ?? "code review tooling";
test.skip(process.env.E2E_REPORT5 !== "1", "Report 5 system tests run only on seeded staging (E2E_REPORT5=1)");
test.describe.configure({ mode: "default", timeout: 10 * 60_000 });

type Actor = { token: string; id: string };

async function login(request: APIRequestContext, envName: string): Promise<Actor> {
  const raw = process.env[envName];
  if (!raw) throw new Error(`${envName} is not set`);
  const [email, ...rest] = raw.split(":");
  const res = await request.post(`${API}/auth/login`, { data: { email, password: rest.join(":") } });
  expect(res.status(), `login ${envName}`).toBe(200);
  const body = await res.json();
  return { token: body.data.tokens.accessToken, id: body.data.user.id };
}

async function call(request: APIRequestContext, who: Actor | null, method: "GET" | "POST" | "PUT" | "PATCH", path: string, data?: unknown) {
  const res = await request.fetch(`${API}${path}`, { method, data: data ?? (method === "GET" ? undefined : {}), headers: who ? { Authorization: `Bearer ${who.token}` } : {} });
  const text = await res.text();
  const body = text ? JSON.parse(text) : undefined;
  return { status: res.status(), body, data: body?.data };
}

async function waitFor<T>(read: () => Promise<T>, done: (value: T) => boolean, timeoutMs = 5 * 60_000): Promise<T> {
  const started = Date.now();
  for (;;) {
    const value = await read();
    if (done(value)) return value;
    if (Date.now() - started > timeoutMs) throw new Error(`Timed out; last value ${JSON.stringify(value)}`);
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
}

const balance = async (request: APIRequestContext, who: Actor) => (await call(request, who, "GET", "/credits/balance")).data.credits as number;

test("TC-WF01 preview, create, generate and (exception) refund a report", async ({ request }) => {
  const student = await login(request, "E2E_STUDENT");
  const preview = await call(request, student, "POST", "/reports/evidence-preview", { query: REPORT_QUERY });
  expect(preview.status).toBe(200);
  const before = await balance(request, student);
  const created = await call(request, student, "POST", "/reports", { query: REPORT_QUERY });
  expect(created.status).toBe(202);
  const id = created.data.reportId ?? created.data.id;
  const ready = await waitFor(() => call(request, student, "GET", `/reports/${id}`), (r) => ["ready", "failed"].includes(r.data?.status));
  expect(ready.data.status).toBe("ready");
  expect(String(ready.data.markdown ?? "")).not.toBe("");
  expect(await balance(request, student)).toBe(before - 50);

  const nonsense = await call(request, student, "POST", "/reports", { query: "zxqv blorptastic quuxification" });
  if (nonsense.status === 202) {
    const nid = nonsense.data.reportId ?? nonsense.data.id;
    const failed = await waitFor(() => call(request, student, "GET", `/reports/${nid}`), (r) => ["ready", "failed"].includes(r.data?.status));
    expect(failed.data.status).toBe("failed");
    expect(failed.data.errorMessage).toMatch(/Not enough corpus data|No active evidence papers/);
  } else {
    expect(nonsense.status).toBe(400);
  }
  expect(await balance(request, student)).toBe(before - 50);
});

test("TC-WF02 analysis, ready gaps and an expert vote; exception: insufficient credits", async ({ request }) => {
  const student = await login(request, "E2E_STUDENT");
  const lecturer = await login(request, "E2E_LECTURER");
  const paperIds = (process.env.E2E_GAP_PAPER_IDS ?? "").split(",").filter(Boolean);
  const before = await balance(request, student);
  const started = await call(request, student, "POST", "/gaps/analyze", { topic: GAP_TOPIC, evidenceMode: "selected", selectedPaperIds: paperIds });
  expect(started.status).toBe(202);
  const analysisId = started.data.analysisId;
  const done = await waitFor(() => call(request, student, "GET", `/gaps/analyze/${analysisId}`), (r) => ["ready", "failed"].includes(r.data?.status));
  expect(done.data.status).toBe("ready");
  expect(await balance(request, student)).toBe(before - 30);
  const gaps = await call(request, student, "GET", `/gaps?analysisId=${analysisId}`);
  const gap = (gaps.data.items ?? gaps.data)[0];
  expect(gap).toBeTruthy();
  expect((await call(request, student, "POST", `/gaps/${gap.id}/request-validation`)).status).toBe(200);
  const vote = await call(request, lecturer, "POST", `/gaps/${gap.id}/validations`, { expectedVersion: gap.version ?? 1, action: "VALIDATE", comment: "Report 5 system test vote" });
  expect(vote.status).toBeLessThan(300);
  const validations = await call(request, student, "GET", `/gaps/${gap.id}/validations`);
  expect(validations.data).toHaveLength(1);

  const poor = await login(request, "E2E_LOW_CREDIT");
  const poorBefore = await balance(request, poor);
  const refused = await call(request, poor, "POST", "/gaps/analyze", { topic: GAP_TOPIC, evidenceMode: "selected", selectedPaperIds: paperIds });
  expect(refused.status).toBe(400);
  expect(refused.body.error.message).toMatch(/^Insufficient credits/);
  expect(await balance(request, poor)).toBe(poorBefore);
});

test("TC-WF03 submission, AI pre-review, review request, revision and resubmission; exception: decline", async ({ request }) => {
  const author = await login(request, "E2E_STUDENT");
  const L = await login(request, "E2E_LECTURER");
  const L2 = await login(request, "E2E_LECTURER2");
  const projectId = process.env.E2E_PROJECT_ID!;
  const pdf = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
  const createdRes = await request.post(`${API}/submissions`, { headers: { Authorization: `Bearer ${author.token}` }, multipart: { projectId, title: `Report 5 WF-03 ${Date.now()}`, submissionType: "RESEARCH_PAPER", pdf: { name: "wf03.pdf", mimeType: "application/pdf", buffer: pdf } } });
  expect(createdRes.status()).toBe(201);
  const created = (await createdRes.json()).data;
  const submissionId = (created.submission ?? created).id;
  expect((await call(request, author, "POST", `/submissions/${submissionId}/ai-pre-review`)).status).toBe(202);
  const pre = await waitFor(() => call(request, author, "GET", `/submissions/${submissionId}/ai-pre-reviews`), (r) => (r.data ?? []).some((p: { status: string }) => ["COMPLETED", "FAILED"].includes(p.status)), 3 * 60_000).catch(() => null);
  const preStatus = pre ? (pre.data as Array<{ status: string }>).find((p) => ["COMPLETED", "FAILED"].includes(p.status))!.status : "NOT_FINISHED_IN_3_MIN";
  test.info().annotations.push({ type: "ai-pre-review", description: preStatus });
  // A completed pre-review moves the submission to ready_for_review; a failed one leaves it submitted, which still accepts review requests.
  expect((await call(request, author, "GET", `/submissions/${submissionId}`)).data.status).toBe(preStatus === "COMPLETED" ? "ready_for_review" : "submitted");

  const templates = await call(request, author, "GET", "/review-templates");
  const templateVersionId = (templates.data.items ?? templates.data).find((t: { artifactType?: string; activeVersion?: { id: string } }) => t.artifactType === "RESEARCH_PAPER" && t.activeVersion)?.activeVersion.id;
  const dueAt = new Date(Date.now() + 7 * 86400000).toISOString();
  const req = await call(request, author, "POST", "/review-requests", { submissionId, reviewerId: L.id, templateVersionId, dueAt });
  expect(req.status, JSON.stringify(req.body)).toBe(201);
  expect((await call(request, author, "GET", `/submissions/${submissionId}`)).data.status).toBe("under_review");
  const accepted = await call(request, L, "POST", `/review-requests/${req.data.id}/accept`);
  expect(accepted.status, JSON.stringify(accepted.body)).toBe(204);
  const detail = await call(request, L, "GET", `/review-requests/${req.data.id}`);
  const assignmentId = detail.data.assignment?.id ?? detail.data.assignmentId;
  const workspace = await call(request, L, "GET", `/reviews/${assignmentId}`);
  const criteria = workspace.data.template?.criteria ?? workspace.data.templateVersion?.criteria ?? [];
  const review = { overallAssessment: "MINOR_REVISION", overallComment: "Sound study; the sampling method needs clarification.", responses: criteria.map((c: { key: string; levels: Array<{ id: string }> }) => ({ criterionKey: c.key, performanceLevelId: c.levels[c.levels.length - 1].id, comment: "Report 5 system test" })), requiredRevisions: [{ priority: "MINOR", description: "Clarify the sampling method" }], integrityChecks: Object.fromEntries(["authorship", "borrowing", "data", "sources", "conflicts", "ai_disclosure", "ethics", "confidentiality"].map((key) => [key, { status: "CHECKED" }])) };
  expect((await call(request, L, "PUT", `/reviews/${assignmentId}`, review)).status).toBe(200);
  const submitted = await call(request, L, "POST", `/reviews/${assignmentId}/submit`, review);
  expect(submitted.status, JSON.stringify(submitted.body)).toBe(200);
  const afterReview = await call(request, author, "GET", `/review-requests/${req.data.id}`);
  expect(afterReview.data.status).toBe("REVISION_REQUESTED");
  const history = await call(request, author, "GET", `/submissions/${submissionId}/history`);
  const version = await call(request, author, "POST", `/submissions/${submissionId}/versions`, { content: "# Revised manuscript", summary: "Sampling clarified", expectedRevisionNumber: history.data.currentRevisionNumber });
  const items = afterReview.data.reviews?.[0]?.requiredRevisions ?? [];
  expect((await call(request, author, "POST", `/review-requests/${req.data.id}/resubmit`, { revisionId: version.data.id, responses: items.map((i: { id: string }) => ({ revisionItemId: i.id, responseText: "Clarified in section 2" })) })).status).toBe(204);
  expect((await call(request, author, "GET", `/review-requests/${req.data.id}`)).data.status).toBe("RESUBMITTED");

  const second = await call(request, author, "POST", "/review-requests", { submissionId, reviewerId: L2.id, templateVersionId, dueAt });
  expect((await call(request, L2, "POST", `/review-requests/${second.data.id}/decline`, { reason: "No capacity" })).status).toBe(204);
  expect((await call(request, L2, "POST", `/review-requests/${second.data.id}/accept`)).status).toBe(409);
  expect((await call(request, author, "GET", `/review-requests/${second.data.id}`)).data.status).toBe("DECLINED");
});

test("TC-WF04 lecturer evidence approved by an admin; exception: second request and more_info", async ({ request }) => {
  const admin = await login(request, "E2E_ADMIN");
  // Manual path: two independent sources on the institution's approved website (main f6580fa7 needs a verified mailbox for STANDARD).
  const host = process.env.E2E_EVIDENCE_HOST ?? "staff.example.edu";
  const evidence = (tag: string) => ({ type: "POSITION", path: "MANUAL", institutionId: process.env.E2E_INSTITUTION_ID, evidenceType: "INSTITUTIONAL_PROFILE", primarySourceType: "OFFICIAL_FACULTY_PROFILE", reference: `https://${host}/giang-vien/${tag}-${Date.now()}`, additionalSourceType: "OFFICIAL_STAFF_DIRECTORY", additionalReference: `https://${host}/danh-ba/${tag}-${Date.now()}` });
  const pending = async (who: Actor) => (await call(request, who, "GET", "/academic-profiles/me/verification-status")).data.lecturer.currentRequestId as string;
  const sourcesOf = async (requestId: string) => ((await call(request, admin, "GET", `/admin/academic-verifications/${requestId}`)).data.request.sources as Array<{ id: string; slot: number }>).filter((s) => s.slot !== 0).map((s) => s.id);
  const review = (ids: string[]) => ({ note: "Report 5 system test", assessment: { institutionSourceIds: ids, applicantLink: "INSTITUTION_CONTACT", linkageReference: process.env.E2E_INSTITUTION_CONTACT ?? "", applicantLinked: true, currentLecturerClaimSupported: true, noMaterialContradiction: true, rationale: "Report 5 system test: both official sources checked." }, checklist: { identityMatches: true, institutionMatches: true, currentPositionConfirmed: true, institutionControlled: true, noConflicts: true, identityBound: true, independentEvidence: true }, evidenceChecks: ids.map((id) => ({ id, status: "VALID", note: "checked" })) });

  const lecturer = await login(request, "E2E_NEW_LECTURER");
  expect([201, 202]).toContain((await call(request, lecturer, "POST", "/academic-profiles/me/verification-request", evidence("wf04"))).status);
  const request1 = await pending(lecturer);
  const ids1 = await sourcesOf(request1);
  expect((await call(request, admin, "POST", `/admin/academic-verifications/${request1}/assessment`, { decision: "approve", ...review(ids1) })).data.eligible).toBe(true);
  expect((await call(request, admin, "PATCH", `/admin/academic-verifications/${request1}`, { decision: "approve", ...review(ids1) })).status).toBe(200);
  const status = await call(request, lecturer, "GET", "/academic-profiles/me/verification-status");
  expect(JSON.stringify(status.data)).toContain("VERIFIED");
  const notifications = await call(request, lecturer, "GET", "/notifications");
  expect(JSON.stringify(notifications.data)).toContain("LECTURER_VERIFICATION_APPROVED");

  const other = await login(request, "E2E_NEW_LECTURER2");
  await call(request, other, "POST", "/academic-profiles/me/verification-request", evidence("wf04b"));
  const duplicate = await call(request, other, "POST", "/academic-profiles/me/verification-request", evidence("wf04c"));
  expect(duplicate.status).toBe(409);
  const request2 = await pending(other);
  expect((await call(request, admin, "PATCH", `/admin/academic-verifications/${request2}`, { decision: "more_info", reason: "Please add an official staff page", ...review(await sourcesOf(request2)) })).status).toBe(200);
  const after = await call(request, other, "GET", `/academic-profiles/me/verification-status?requestId=${request2}`);
  expect(after.data.lecturer.selectedRequest.status).toBe("NEEDS_MORE_INFORMATION");
});

test("TC-WF05 payment link, signed webhook credits once; exception: tampered webhooks", async ({ request }) => {
  const student = await login(request, "E2E_STUDENT");
  const key = process.env.E2E_PAYOS_CHECKSUM!;
  const sign = (data: Record<string, unknown>) => createHmac("sha256", key).update(Object.keys(data).sort().map((k) => `${k}=${data[k] ?? ""}`).join("&")).digest("hex");
  const webhook = (orderCode: number, amount: number) => {
    const data = { orderCode, amount, description: "Nap credit", accountNumber: "0000000000", reference: `REF${orderCode}`, transactionDateTime: "2026-11-09 10:00:00", currency: "VND", paymentLinkId: "", code: "00", desc: "success" };
    return { code: "00", desc: "success", success: true, data, signature: sign(data) };
  };
  const before = await balance(request, student);
  const link = await call(request, student, "POST", "/credits/payos/create-payment-link", { amount: 20000 });
  expect(link.status).toBe(200);
  expect((await call(request, null, "POST", "/credits/payos/webhook", webhook(link.data.orderCode, 20000))).status).toBe(200);
  expect((await call(request, null, "POST", "/credits/payos/webhook", webhook(link.data.orderCode, 20000))).status).toBeLessThan(500);
  expect(await balance(request, student)).toBe(before + 200);

  const pendingLink = await call(request, student, "POST", "/credits/payos/create-payment-link", { amount: 20000 });
  const tampered = { ...webhook(pendingLink.data.orderCode, 20000), signature: "0".repeat(64) };
  expect((await call(request, null, "POST", "/credits/payos/webhook", tampered)).status).toBe(400);
  expect((await call(request, null, "POST", "/credits/payos/webhook", webhook(pendingLink.data.orderCode, 10000))).status).toBe(400);
  expect(await balance(request, student)).toBe(before + 200);
  const orders = await call(request, student, "GET", "/credits/orders");
  expect(orders.data.find((o: { orderCode: number }) => o.orderCode === pendingLink.data.orderCode).status).toBe("pending");
});
