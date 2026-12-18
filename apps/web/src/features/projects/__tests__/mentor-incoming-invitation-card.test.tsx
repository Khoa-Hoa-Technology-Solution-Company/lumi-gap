// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MentorshipRequest } from "@trend/shared-types";
import { supervisorInvitationEn } from "@/i18n/locales/supervisor-invitation";
import { MentorIncomingInvitationCard } from "../components/mentor-incoming-invitation-card";

vi.mock("@/i18n", () => ({
  useI18n: () => ({
    language: "en",
    t: (key: string) => (supervisorInvitationEn as Record<string, string>)[key] ?? key,
  }),
}));

let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const baseRequest: MentorshipRequest = {
  kind: "REQUEST",
  id: "req-1",
  projectId: "proj-1",
  viewer: "RECIPIENT",
  direction: "PROJECT_TO_LECTURER",
  status: "PENDING",
  mentorRole: "UNASSIGNED",
  createdAt: "2026-12-01T10:00:00Z",
  updatedAt: "2026-12-01T10:00:00Z",
  expiresAt: "2026-12-08T10:00:00Z",
  mentorUser: { _id: "mentor-1", fullName: "Dr. Lecturer" },
  requestedBy: { _id: "owner-1", fullName: "Nguyen Minh Anh" },
  message: "Please guide our research methodology.",
  clarificationCount: 2,
  attachments: [{ id: "att-1", fileName: "proposal.pdf", mimeType: "application/pdf", byteSize: 12000 }],
  actions: { accept: true, decline: true, cancel: false, openProject: false, end: false, clarify: true },
  dossier: {
    version: 1,
    presentation: "BRIEF",
    senderDisplayName: "Nguyen Minh Anh",
    generatedAt: "2026-12-01T10:00:00Z",
    project: {
      id: "proj-1",
      title: "Vietnamese Clinical RAG Benchmark",
      abstract: "We build an evaluation suite for hallucination detection in clinical QA.",
      abstractApproved: true,
      researchField: "Artificial Intelligence",
      researchAreas: ["NLP"],
      keywords: [],
      stage: "ACTIVE",
      teamMemberCount: 3,
    },
    team: {
      teamMemberCount: 3,
      representative: {
        _id: "owner-1",
        fullName: "Nguyen Minh Anh",
        affiliationVerified: true,
        researchInterests: ["NLP"],
        skills: ["Python"],
        expertiseAreas: [],
        featuredWorks: [],
        publicLinks: [],
        provenance: ["VERIFIED_AFFILIATION"],
      },
      sharedMembersCount: 1,
      sharedMembers: [
        {
          _id: "m-2",
          fullName: "Tran Gia Huy",
          projectRole: "MEMBER",
          skills: ["PyTorch"],
          researchInterests: [],
          affiliationVerified: false,
          provenance: "SELF_DECLARED",
        },
      ],
      privacyRedactedCount: 1,
    },
    competencies: { researchMethods: [], technicalSkills: [], researchTools: [], experienceHighlights: [], integrityNotice: "" },
    whyThisLecturer: { message: "Please guide our research methodology." },
    expectations: {
      supportAreas: [
        "RESEARCH_DIRECTION",
        "LITERATURE_REVIEW",
        "RESEARCH_METHODOLOGY",
        "EXPERIMENT_DESIGN",
        "DATA_ANALYSIS",
      ],
    },
    accessPreview: {
      mentorRole: "UNASSIGNED",
      preset: "ADVISOR",
      permissionCount: 0,
      permissions: [],
      sharedResourceSummary: [],
      beforeAcceptNotice: "",
      afterAcceptNotice: "",
    },
  },
};

it("renders structured inbox metadata, caps visible support needs to 4 with overflow count, and invokes onOpen", async () => {
  const onOpen = vi.fn();
  await act(async () => {
    root.render(<ul><MentorIncomingInvitationCard item={baseRequest} onOpen={onOpen} /></ul>);
  });

  const card = host.querySelector('[data-testid="mentor-incoming-invitation-card"]')!;
  expect(card.textContent).toContain("Vietnamese Clinical RAG Benchmark");
  expect(card.textContent).toContain("Artificial Intelligence");
  expect(card.textContent).not.toContain("Active");
  expect(card.textContent).toContain("Nguyen Minh Anh");
  expect(card.textContent).toContain("3 members");
  expect(card.textContent).not.toContain("profiles shared");
  expect(card.textContent).toContain("1 attachment");
  expect(card.textContent).toContain("2 messages");
  expect(card.querySelector('[data-testid="inbox-card-summary"]')?.textContent).toContain("hallucination detection");
  expect(card.querySelectorAll(".mentor-inbox-need-tag")).toHaveLength(4);
  expect(card.textContent).toContain("+1 more");

  const cta = [...card.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent === "View invitation")!;
  await act(async () => cta.click());
  expect(onOpen).toHaveBeenCalledWith(baseRequest);
});

it("renders conversation CTA with count badge and keeps latest clarification preview outside the action buttons", async () => {
  const onOpen = vi.fn();
  const onConversation = vi.fn();
  const withLatest: MentorshipRequest = {
    ...baseRequest,
    latestClarificationMessage: {
      id: "msg-1",
      requestId: baseRequest.id,
      authorId: "owner-1",
      authorName: "Nguyen Minh Anh",
      authorRole: "OWNER",
      body: "We uploaded the updated methodology PDF.",
      createdAt: "2026-12-02T09:30:00Z",
    },
  };

  await act(async () => {
    root.render(<ul><MentorIncomingInvitationCard item={withLatest} onOpen={onOpen} onConversation={onConversation} /></ul>);
  });

  const card = host.querySelector('[data-testid="mentor-incoming-invitation-card"]')!;
  const latestStrip = card.querySelector('[data-testid="inbox-card-latest-message"]');
  const actions = card.querySelector(".mentor-inbox-card-actions")!;
  expect(latestStrip?.textContent).toContain("Nguyen Minh Anh");
  expect(latestStrip?.textContent).toContain("We uploaded the updated methodology PDF.");
  expect(actions.contains(latestStrip)).toBe(false);

  const conversationBtn = [...actions.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.includes("Conversation"))!;
  expect(conversationBtn.textContent).toContain("2");
  await act(async () => conversationBtn.click());
  expect(onConversation).toHaveBeenCalledWith(withLatest);
});

it("displays Not provided when the stored summary is a copied form instruction", async () => {
  const dirty = structuredClone(baseRequest);
  dirty.dossier!.project.abstract = "Mô tả ngắn ý tưởng của bạn. Chưa cần xác định khoảng trống hoặc phương pháp nghiên cứu.";
  await act(async () => {
    root.render(<ul><MentorIncomingInvitationCard item={dirty} onOpen={vi.fn()} /></ul>);
  });
  expect(host.querySelector('[data-testid="inbox-card-summary"]')?.textContent).toBe("Not provided");
});
