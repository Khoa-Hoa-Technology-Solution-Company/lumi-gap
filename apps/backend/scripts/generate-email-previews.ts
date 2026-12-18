import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  buildAffiliationStatusContent,
  buildCopyrightVerificationContent,
  buildEmailVerificationContent,
  buildPasswordResetContent,
  buildWelcomeEmailContent,
  PASSWORD_RESET_TOKEN_TTL_MINUTES,
} from "../src/modules/auth/auth-mail.service.js";
import { EMAIL_VERIFICATION_TOKEN_TTL_HOURS } from "../src/modules/auth/email-verification-token.service.js";
import { buildInstitutionalEmailOtpContent } from "../src/modules/academic-profiles/academic-email.service.js";
import { buildLecturerVerificationMail } from "../src/modules/academic-profiles/lecturer-verification-delivery.service.js";
import { buildProjectInvitationEmailContent } from "../src/modules/projects/project-invitation.mail.js";
import { buildMentorshipMail } from "../src/modules/projects/mentorship-mail.service.js";
import { buildReviewMail } from "../src/modules/reviews/review-mail.service.js";
import { buildContributionMail } from "../src/modules/projects/contributions-mail.service.js";
import type { MailLocale } from "../src/infrastructure/mail/transactional-mail.js";

/**
 * Developer-only transactional email preview generator.
 * Uses synthetic data and fake tokens only — never exposed publicly in production.
 */
const ORIGIN = "https://lumigap.io.vn";
const OUT_DIR = resolve("../../docs/email-previews");
const LOGO_RELATIVE = "../../apps/backend/src/modules/auth/assets/lumigap-logo.png";

const SYNTHETIC_IDS = {
  projectId: "429fe732-c7d0-4e20-a487-b03505ceb8c1",
  requestId: "11111111-2222-4333-8444-555555555555",
  entityId: "66666666-7777-4888-8999-aaaaaaaaaaaa",
  claimId: "bbbbbbbb-cccc-4ddd-8eee-ffffffffffff",
};

interface PreviewEntry {
  slug: string;
  label: string;
  locale: MailLocale;
  subject: string;
  html: string;
  text: string;
}

function generateAllPreviews(): PreviewEntry[] {
  const entries: PreviewEntry[] = [];
  const expiresAt = new Date("2026-12-05T10:30:00Z");

  for (const locale of ["vi", "en"] as const) {
    const push = (slug: string, label: string, rendered: { subject: string; html: string; text: string }) => {
      entries.push({ slug: `${slug}.${locale}`, label: `${label} (${locale.toUpperCase()})`, locale, ...rendered });
    };

    push(
      "01-account-verification",
      "Account Verification",
      buildEmailVerificationContent("Nguyễn Minh Anh", `${ORIGIN}/verify-email?token=synthetic-verify-token-demo`, {
        locale,
        ttlHours: EMAIL_VERIFICATION_TOKEN_TTL_HOURS,
      }),
    );

    push(
      "02-welcome",
      "Welcome Email",
      buildWelcomeEmailContent("Nguyễn Minh Anh", `${ORIGIN}/onboarding/academic-profile`, { locale }),
    );

    push(
      "03-password-reset",
      "Password Reset",
      buildPasswordResetContent("Nguyễn Minh Anh", `${ORIGIN}/reset-password?token=synthetic-reset-token-demo`, {
        locale,
        ttlMinutes: PASSWORD_RESET_TOKEN_TTL_MINUTES,
      }),
    );

    push(
      "04-institutional-otp",
      "Institutional Email OTP",
      buildInstitutionalEmailOtpContent({
        code: "482913",
        expiresInMinutes: 10,
        name: "TS. Trần Hoàng Nam",
        institutionName: "Đại học FPT",
        locale,
      }),
    );

    push(
      "05-project-invitation",
      "Project Invitation",
      buildProjectInvitationEmailContent({
        projectTitle: "Hệ thống tổng hợp tài liệu khoa học và phát hiện khoảng trống nghiên cứu dựa trên LLM",
        inviterName: "Nguyễn Minh Anh",
        recipientName: "Lê Quốc Bảo",
        token: "synthetic-invite-token-demo",
        message: locale === "vi"
          ? "Mời bạn tham gia nhóm phụ trách phần sàng lọc tài liệu và viết bản thảo."
          : "Inviting you to join our team for literature screening and manuscript writing.",
        expiresAt,
        locale,
        origin: ORIGIN,
      }),
    );

    push(
      "06-mentor-invitation",
      "Mentor Invitation",
      buildMentorshipMail(
        {
          event: "MENTORSHIP_REQUEST_RECEIVED",
          projectId: SYNTHETIC_IDS.projectId,
          projectTitle: "Phân tích khoảng trống nghiên cứu bằng đồ thị tri thức",
          actorName: "Nguyễn Minh Anh",
          requestId: SYNTHETIC_IDS.requestId,
        },
        "PGS.TS. Phạm Văn Hùng",
        locale,
        ORIGIN,
      ),
    );

    push(
      "07-mentor-acceptance",
      "Mentor Acceptance",
      buildMentorshipMail(
        {
          event: "MENTORSHIP_REQUEST_ACCEPTED",
          projectId: SYNTHETIC_IDS.projectId,
          projectTitle: "Phân tích khoảng trống nghiên cứu bằng đồ thị tri thức",
          actorName: "PGS.TS. Phạm Văn Hùng",
          requestId: SYNTHETIC_IDS.requestId,
        },
        "Nguyễn Minh Anh",
        locale,
        ORIGIN,
      ),
    );

    push(
      "08-lecturer-verification",
      "Lecturer Verification",
      buildLecturerVerificationMail(
        "LECTURER_VERIFICATION_MORE_INFO_REQUIRED",
        SYNTHETIC_IDS.requestId,
        "TS. Trần Hoàng Nam",
        locale,
        ORIGIN,
        {
          institutionName: "Đại học FPT",
          position: "Giảng viên chính",
          applicantMessage: locale === "vi"
            ? "Vui lòng bổ sung quyết định bổ nhiệm hoặc trang danh bạ giảng viên còn hiệu lực."
            : "Please upload a current appointment letter or institutional faculty directory link.",
          revision: 1,
        },
      ),
    );

    push(
      "09-academic-affiliation",
      "Academic Affiliation Status",
      buildAffiliationStatusContent({
        event: "APPROVED",
        name: "Nguyễn Minh Anh",
        institutionName: "Đại học FPT",
        locale,
        origin: ORIGIN,
      }),
    );

    push(
      "10-academic-review",
      "Academic Review Request",
      buildReviewMail({
        event: "MENTOR_FEEDBACK_REQUESTED",
        requestId: SYNTHETIC_IDS.requestId,
        recipientName: "PGS.TS. Phạm Văn Hùng",
        manuscriptTitle: "Evidence-Grounded Research Gap Discovery Using Retrieval-Augmented LLMs",
        projectTitle: "LumiGap 2",
        revisionNumber: 2,
        roundNumber: 1,
        dueAt: expiresAt,
        mentorGuidance: true,
        locale,
        origin: ORIGIN,
      }),
    );

    push(
      "11-contribution-confirmation",
      "Contribution Confirmation",
      buildContributionMail({
        projectId: SYNTHETIC_IDS.projectId,
        projectTitle: "LumiGap 2",
        entityId: SYNTHETIC_IDS.entityId,
        allocation: false,
        rawEvent: "SUBMITTED",
        version: 2,
        recipientName: "Lê Quốc Bảo",
        locale,
        origin: ORIGIN,
      }),
    );

    push(
      "12-copyright-verification",
      "Copyright Verification",
      buildCopyrightVerificationContent({
        claimantName: "Trần Thanh Tú",
        verifyUrl: `${ORIGIN}/copyright/verify?token=synthetic-copyright-token&claim=${SYNTHETIC_IDS.claimId}`,
        expiresInMinutes: 60,
        locale,
      }),
    );
  }

  return entries;
}

const previews = generateAllPreviews();
await mkdir(OUT_DIR, { recursive: true });

for (const entry of previews) {
  // Replace cid:lumigap-logo with relative file path ONLY in developer preview HTML files on disk.
  const previewHtml = entry.html.replaceAll("cid:lumigap-logo", LOGO_RELATIVE);
  await writeFile(resolve(OUT_DIR, `${entry.slug}.html`), previewHtml, "utf8");
  await writeFile(resolve(OUT_DIR, `${entry.slug}.txt`), `Subject: ${entry.subject}\n\n${entry.text}\n`, "utf8");
}

const indexRows = previews
  .map(
    (item) =>
      `<tr><td>${item.label}</td><td>${item.subject}</td><td><a href="./${item.slug}.html">HTML</a></td><td><a href="./${item.slug}.txt">Text</a></td></tr>`,
  )
  .join("\n");

const indexHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>LumiGap Transactional Email Previews (Developer Only)</title>
  <style>
    body { font-family: Arial, Helvetica, sans-serif; margin: 32px auto; max-width: 960px; padding: 0 16px; color: #172b4d; }
    h1 { color: #102a56; }
    p { color: #475569; }
    table { width: 100%; border-collapse: collapse; margin-top: 20px; }
    th, td { text-align: left; padding: 10px 12px; border-bottom: 1px solid #e5eaf2; font-size: 14px; }
    th { background: #f8fafd; color: #475569; }
    a { color: #155eef; text-decoration: none; font-weight: 600; }
    a:hover { text-decoration: underline; }
  </style>
</head>
<body>
  <h1>LumiGap Transactional Email Previews</h1>
  <p>Developer-only fixture previews generated with synthetic data and fake tokens. Never serve publicly in production.</p>
  <table>
    <thead><tr><th>Template</th><th>Subject</th><th>HTML</th><th>Plain Text</th></tr></thead>
    <tbody>${indexRows}</tbody>
  </table>
</body>
</html>`;

await writeFile(resolve(OUT_DIR, "index.html"), indexHtml, "utf8");
console.log(`Generated ${previews.length} email previews in ${OUT_DIR}`);
