import { lazy, Suspense } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { ProtectedRoute } from "@/components/protected-route";
import { LecturerWorkspaceRoute } from "@/components/lecturer-workspace-route";
import { ResearchWorkflowRoute } from "@/components/research-workflow-route";
import { LITERATURE_PATH } from "@/features/home/utils/home-search";
import { loadForumDetailPage } from "@/features/forum/utils/forum-page-loading";
import { AppLoading } from "@/components/loading";
import { MainLayout } from "@/layouts/MainLayout";

const AdminLayout = lazy(() => import("@/layouts/AdminLayout").then((m) => ({ default: m.AdminLayout })));
const HomePage = lazy(() => import("@/pages/home").then((m) => ({ default: m.HomePage })));
const LiteraturePage = lazy(() => import("@/pages/literature").then((m) => ({ default: m.LiteraturePage })));
const AuthLayout = lazy(() => import("@/layouts/AuthLayout").then((m) => ({ default: m.AuthLayout })));
const LoginPage = lazy(() => import("@/pages/login").then((m) => ({ default: m.LoginPage })));
const RegisterPage = lazy(() => import("@/pages/register").then((m) => ({ default: m.RegisterPage })));
const OAuthCallbackPage = lazy(() => import("@/pages/oauth-callback").then((m) => ({ default: m.OAuthCallbackPage })));
const OrcidCallbackPage = lazy(() => import("@/pages/orcid-callback").then(m => ({ default: m.OrcidCallbackPage })));
const GithubCallbackPage = lazy(() => import("@/pages/github-callback").then(m => ({ default: m.GithubCallbackPage })));
const VerifyEmailPage = lazy(() => import("@/pages/verify-email").then((m) => ({ default: m.VerifyEmailPage })));
const ActivateAccountPage = lazy(() => import("@/pages/activate-account").then((m) => ({ default: m.ActivateAccountPage })));
const ForgotPasswordPage = lazy(() => import("@/pages/forgot-password").then((m) => ({ default: m.ForgotPasswordPage })));
const ResetPasswordPage = lazy(() => import("@/pages/reset-password").then((m) => ({ default: m.ResetPasswordPage })));
const CopyrightVerifyPage = lazy(() => import("@/pages/copyright-verify").then((m) => ({ default: m.CopyrightVerifyPage })));
const VerifyManuscriptPage = lazy(() => import("@/pages/verify-manuscript").then((m) => ({ default: m.VerifyManuscriptPage })));
const AcademicProfileOnboardingPage = lazy(() => import("@/pages/academic-profile-onboarding").then((m) => ({ default: m.AcademicProfileOnboardingPage })));
const DashboardPage = lazy(() => import("@/pages/dashboard").then((m) => ({ default: m.DashboardPage })));
const TrendsPage = lazy(() => import("@/pages/trends").then((m) => ({ default: m.TrendsPage })));
const TopicDetailPage = lazy(() => import("@/pages/trends-topic").then((m) => ({ default: m.TopicDetailPage })));
const DocsPage = lazy(() => import("@/pages/docs").then((m) => ({ default: m.DocsPage })));
const BookmarksPage = lazy(() => import("@/pages/bookmarks").then((m) => ({ default: m.BookmarksPage })));
const NotificationsPage = lazy(() => import("@/pages/notifications").then((m) => ({ default: m.NotificationsPage })));
const AccountSettingsPage = lazy(() => import("@/pages/profile").then((m) => ({ default: m.AccountSettingsPage })));
const LecturerVerificationPage = lazy(() => import("@/features/academic-profile/components/lecturer-verification-status").then(m => ({ default: m.LecturerVerificationStatusPage })));
const ProfileReportsPage = lazy(() => import("@/pages/profile-reports").then(m => ({ default: m.ProfileReportsPage })));
const ProfilePage = lazy(() => import("@/pages/profile-overview").then((m) => ({ default: m.ProfilePage })));
const PaperDetailPage = lazy(() => import("@/pages/papers/paper-detail").then((m) => ({ default: m.PaperDetailPage })));
const PaperReviewPage = lazy(() => import("@/pages/papers/paper-review").then((m) => ({ default: m.PaperReviewPage })));
const FormatCheckerPage = lazy(() => import("@/pages/papers/format-checker").then((m) => ({ default: m.FormatCheckerPage })));
const ReportsListPage = lazy(() => import("@/pages/reports/reports-list").then((m) => ({ default: m.ReportsListPage })));
const ReportViewerPage = lazy(() => import("@/pages/reports/report-viewer").then((m) => ({ default: m.ReportViewerPage })));
const ProjectsWorkspacePage = lazy(() => import("@/pages/projects/projects-workspace").then((m) => ({ default: m.ProjectsWorkspacePage })));
const ProjectWorkspaceStart = lazy(() => import("@/pages/projects/projects-workspace").then((m) => ({ default: m.ProjectWorkspaceStart })));
const ProjectDetailPage = lazy(() => import("@/pages/projects/project-detail").then((m) => ({ default: m.ProjectDetailPage })));
const ManuscriptEditorPage = lazy(() => import("@/features/manuscripts/manuscript-editor").then(m => ({ default: m.ManuscriptEditorPage })));
const ManuscriptIntegrityPage = lazy(() => import("@/features/manuscripts/manuscript-integrity").then(m => ({ default: m.ManuscriptIntegrityPage })));
const ManuscriptAttributionReviewPage = lazy(() => import("@/pages/projects/manuscript-attribution-review").then(m => ({ default: m.ManuscriptAttributionReviewPage })));
const ProjectPlanReviewPage = lazy(() => import("@/pages/projects/project-plan-review").then((m) => ({ default: m.ProjectPlanReviewPage })));
const ProjectAllocationReviewPage = lazy(() => import("@/pages/projects/project-allocation-review").then(m => ({ default: m.ProjectAllocationReviewPage })));
const ProjectContributionReviewPage = lazy(() => import("@/pages/projects/project-contribution-review").then(m => ({ default: m.ProjectContributionReviewPage })));
const ProjectInvitationPage = lazy(() => import("@/pages/projects/project-invitation").then((m) => ({ default: m.ProjectInvitationPage })));
const ResearchGapsPage = lazy(() => import("@/pages/research-gaps").then((m) => ({ default: m.ResearchGapsPage })));
const ResearchBriefsPage = lazy(() => import("@/pages/research-briefs").then((m) => ({ default: m.ResearchBriefsPage })));
const ResearchBriefDetailPage = lazy(() => import("@/pages/research-brief-detail").then((m) => ({ default: m.ResearchBriefDetailPage })));
const ResearchGapValidationPage = lazy(() => import("@/pages/research-gap-validation").then((m) => ({ default: m.ResearchGapValidationPage })));
const GapClosurePage = lazy(() => import("@/pages/gap-closure").then((m) => ({ default: m.GapClosurePage })));
const AdminSyncPage = lazy(() => import("@/pages/admin/sync").then((m) => ({ default: m.AdminSyncPage })));
const AdminPipelinePage = lazy(() => import("@/pages/admin/pipeline").then((m) => ({ default: m.AdminPipelinePage })));
const AdminEvaluationPage = lazy(() => import("@/pages/admin/evaluation").then((m) => ({ default: m.AdminEvaluationPage })));
const AdminPapersPage = lazy(() => import("@/pages/admin/papers").then((m) => ({ default: m.AdminPapersPage })));
const SubmitPaperPage = lazy(() => import("@/pages/papers/submit-paper").then((m) => ({ default: m.SubmitPaperPage })));
const AdminUsersPage = lazy(() => import("@/pages/admin/users").then((m) => ({ default: m.AdminUsersPage })));
const AdminAcademicVerificationsPage = lazy(() => import("@/pages/admin/academic-verifications").then((m) => ({ default: m.AdminAcademicVerificationsPage })));
const AdminCorpusValidationPage = lazy(() => import("@/pages/admin/corpus-validation").then((m) => ({ default: m.AdminCorpusValidationPage })));
const AdminCommunityPage = lazy(() => import("@/pages/admin/community").then((m) => ({ default: m.AdminCommunityPage })));
const AdminCommunityPostsPage = lazy(() => import("@/pages/admin/community-posts").then((m) => ({ default: m.AdminCommunityPostsPage })));
const AdminAiJobsPage = lazy(() => import("@/pages/admin/ai-jobs").then((m) => ({ default: m.AdminAiJobsPage })));
const AdminAuditLogsPage = lazy(() => import("@/pages/admin/audit-logs").then((m) => ({ default: m.AdminAuditLogsPage })));
const AdminTrustSafetyPage = lazy(() => import("@/pages/admin/trust-safety").then((m) => ({ default: m.AdminTrustSafetyPage })));
const AdminWorkersPage = lazy(() => import("@/pages/admin/workers").then((m) => ({ default: m.AdminWorkersPage })));
const AdminTaxonomyPage = lazy(() => import("@/pages/admin/taxonomy").then((m) => ({ default: m.AdminTaxonomyPage })));
const AdminKeywordsPage = lazy(() => import("@/pages/admin/keywords").then((m) => ({ default: m.AdminKeywordsPage })));
const AdminTagsPage = lazy(() => import("@/pages/admin/tags").then((m) => ({ default: m.AdminTagsPage })));
const AdminConferencesPage = lazy(() => import("@/pages/admin/conferences").then((m) => ({ default: m.AdminConferencesPage })));
const AdminTagDetailPage = lazy(() => import("@/pages/admin/tag-detail").then((m) => ({ default: m.AdminTagDetailPage })));
const AdminSettingsPage = lazy(() => import("@/pages/admin/settings").then((m) => ({ default: m.AdminSettingsPage })));
const AdminApiKeysPage = lazy(() => import("@/pages/admin/api-keys").then((m) => ({ default: m.AdminApiKeysPage })));
const AdminHomePage = lazy(() => import("@/pages/admin").then((m) => ({ default: m.AdminHomePage })));
const NotFoundPage = lazy(() => import("@/pages/not-found").then((m) => ({ default: m.NotFoundPage })));
const RankingsPage = lazy(() => import("@/pages/rankings").then((m) => ({ default: m.RankingsPage })));
const ConferencesPage = lazy(() => import("@/pages/conferences").then((m) => ({ default: m.ConferencesPage })));
const ForumListPage = lazy(() => import("@/pages/forum/forum-list").then((m) => ({ default: m.ForumListPage })));
const ForumCategoriesPage = lazy(() => import("@/pages/forum/forum-categories").then((m) => ({ default: m.ForumCategoriesPage })));
const ForumCategoryDirectoryPage = lazy(() => import("@/pages/forum/forum-category-directory").then((m) => ({ default: m.ForumCategoryDirectoryPage })));
const ForumDetailPage = lazy(loadForumDetailPage);
const ForumNewPage = lazy(() => import("@/pages/forum/forum-new").then((m) => ({ default: m.ForumNewPage })));
const ForumModerationPage = lazy(() => import("@/pages/forum/forum-moderation").then((m) => ({ default: m.ForumModerationPage })));
const ForumCopyrightPage = lazy(() => import("@/pages/forum/forum-copyright").then((m) => ({ default: m.ForumCopyrightPage })));
const CommunityListPage = lazy(() => import("@/pages/communities/community-list").then((m) => ({ default: m.CommunityListPage })));
const CommunityDetailPage = lazy(() => import("@/pages/communities/community-detail").then((m) => ({ default: m.CommunityDetailPage })));
const CommunityNewPage = lazy(() => import("@/pages/communities/community-new").then((m) => ({ default: m.CommunityNewPage })));
const CommunityManagePage = lazy(() => import("@/pages/communities/community-manage").then((m) => ({ default: m.CommunityManagePage })));
const AcademicSupportPage = lazy(() => import("@/pages/academics/academic-support").then(m => ({ default: m.AcademicSupportEntryPage })));
const MentorWorkspacePage = lazy(() => import("@/pages/academics/mentor-workspace").then(m => ({ default: m.MentorWorkspacePage })));
const MentorReviewEntryPage = lazy(() => import("@/pages/reviews/mentor-review-entry").then(m => ({ default: m.MentorReviewEntryPage })));
const ScreeningAdjudicationPage = lazy(() => import("@/features/projects/components/screening-adjudication"));
const MentorProjectPage = lazy(() => import("@/pages/academics/mentor-project").then(m => ({ default: m.MentorProjectPage })));
const LecturerDirectoryPage = lazy(() => import("@/pages/academics/lecturer-directory").then((m) => ({ default: m.LecturerDirectoryPage })));
const PublicAcademicProfilePage = lazy(() => import("@/pages/academics/public-academic-profile").then((m) => ({ default: m.PublicAcademicProfilePage })));
const ForumActivityPage = lazy(() => import("@/pages/academics/forum-activity").then((m) => ({ default: m.ForumActivityPage })));
const ReviewOpportunitiesPage = lazy(() => import("@/pages/reviews/review-opportunities").then((m) => ({ default: m.ReviewOpportunitiesPage })));
const ReviewDashboardPage = lazy(() => import("@/pages/reviews/review-dashboard").then((m) => ({ default: m.ReviewDashboardPage })));
const ReviewWorkspacePage = lazy(() => import("@/pages/reviews/review-workspace").then((m) => ({ default: m.ReviewWorkspacePage })));
const ReviewRequestDetailPage = lazy(() => import("@/pages/reviews/review-request-detail").then((m) => ({ default: m.ReviewRequestDetailPage })));
const ReviewTemplatesPage = lazy(() => import("@/pages/reviews/review-templates").then((m) => ({ default: m.ReviewTemplatesPage })));
const ReviewTemplateBuilderPage = lazy(() => import("@/pages/reviews/review-template-builder").then((m) => ({ default: m.ReviewTemplateBuilderPage })));
const SubmissionListPage = lazy(() => import("@/pages/submissions/submission-list").then((m) => ({ default: m.SubmissionListPage })));
const SubmissionNewPage = lazy(() => import("@/pages/submissions/submission-new").then((m) => ({ default: m.SubmissionNewPage })));
const SubmissionDetailPage = lazy(() => import("@/pages/submissions/submission-detail").then((m) => ({ default: m.SubmissionDetailPage })));
const ContributionArchivePage = lazy(() => import("@/pages/academics/contribution-archive").then((m) => ({ default: m.ContributionArchivePage })));
const PersonalContributionsPage = lazy(() => import("@/pages/academics/personal-contributions").then((m) => ({ default: m.PersonalContributionsPage })));
const ResearchGapDiscoverPage = lazy(() => import("@/pages/research-gap-discover").then((m) => ({ default: m.ResearchGapDiscoverPage })));

function RouteLoading() {
  return <AppLoading />;
}

function LegacySearchRedirect() {
  const location = useLocation();
  return <Navigate to={{ pathname: LITERATURE_PATH, search: location.search, hash: location.hash }} replace />;
}

function LecturerWorkspaceAliasRedirect() {
  const location = useLocation();
  return <Navigate to={{ pathname: "/mentor-workspace", search: location.search, hash: location.hash }} replace />;
}

export function AppRoutes() {
  return (
    <Suspense fallback={<RouteLoading />}>
      <Routes>
        <Route path="/onboarding/academic-profile" element={<AcademicProfileOnboardingPage />} />

        {/* Standalone Admin & Lecturer Workspace Sections (No MainLayout header/footer) */}
        <Route element={<ProtectedRoute />}>
          <Route element={<LecturerWorkspaceRoute />}>
            <Route path="/mentor-workspace" element={<MentorWorkspacePage />} />
            <Route path="/lecturer-workspace" element={<LecturerWorkspaceAliasRedirect />} />
          </Route>
          <Route path="/admin" element={<AdminLayout />}>
            <Route index element={<AdminHomePage />} />
            <Route path="users" element={<AdminUsersPage />} />
            <Route path="profiles" element={<Navigate to="/admin/users" replace />} />
            <Route path="academic-verifications" element={<AdminAcademicVerificationsPage />} />
            <Route path="orcid-recovery" element={<Navigate to="/admin" replace />} />
            <Route path="papers" element={<AdminPapersPage />} />
            <Route path="papers/new" element={<SubmitPaperPage />} />
            <Route path="taxonomy" element={<AdminTaxonomyPage />} />
            <Route path="keywords" element={<AdminKeywordsPage />} />
            <Route path="tags" element={<AdminTagsPage />} />
            <Route path="tags/:id" element={<AdminTagDetailPage />} />
            <Route path="conferences" element={<AdminConferencesPage />} />
            <Route path="sync" element={<AdminSyncPage />} />
            <Route path="pipeline" element={<AdminPipelinePage />} />
            <Route path="corpus-validation" element={<AdminCorpusValidationPage />} />
            <Route path="community" element={<AdminCommunityPage />} />
            <Route path="community-posts" element={<AdminCommunityPostsPage />} />
            <Route path="ai-jobs" element={<AdminAiJobsPage />} />
            <Route path="evaluation" element={<AdminEvaluationPage />} />
            <Route path="audit-logs" element={<AdminAuditLogsPage />} />
            <Route path="trust-safety" element={<AdminTrustSafetyPage />} />
            <Route path="workers" element={<AdminWorkersPage />} />
            <Route path="api-keys" element={<AdminApiKeysPage />} />
            <Route path="settings" element={<AdminSettingsPage />} />
            <Route path="analytics" element={<DashboardPage />} />
          </Route>
        </Route>

        {/* Preserve old search links after retiring the previous search screen. */}
        <Route path="/search" element={<LegacySearchRedirect />} />

        {/* Main Application with Header & Footer */}
        <Route element={<MainLayout />}>
          {/* Public */}
          <Route path="/" element={<Navigate to="/home" replace />} />
          <Route path="/home" element={<HomePage />} />
          <Route path={LITERATURE_PATH} element={<LiteraturePage />} />
          <Route path="/papers/:id" element={<PaperDetailPage />} />
          <Route path="/trends" element={<TrendsPage />} />
          <Route path="/trends/:topic" element={<TopicDetailPage />} />
          <Route path="/conferences" element={<ConferencesPage />} />
          <Route path="/docs" element={<DocsPage />} />
          <Route path="/docs/:sectionId" element={<DocsPage />} />
          <Route path="/forum" element={<ForumListPage />} />
          <Route path="/forum/categories" element={<ForumCategoryDirectoryPage />} />
          <Route path="/forum/category/:categorySlug" element={<ForumListPage />} />
          <Route path="/forum/copyright" element={<ForumCopyrightPage />} />
          <Route path="/forum/:id/:postNumber?" element={<ForumDetailPage />} />
          <Route path="/communities" element={<CommunityListPage />} />
          <Route path="/communities/:slug" element={<CommunityDetailPage />} />
          <Route path="/lecturers" element={<LecturerDirectoryPage />} />
          <Route path="/academics/:userId" element={<PublicAcademicProfilePage />} />
          <Route path="/u/:handle" element={<PublicAcademicProfilePage />} />
          <Route path="/u/:handle/activity" element={<ForumActivityPage />} />
          <Route path="/u/:handle/summary" element={<ForumActivityPage summary />} />
          <Route path="/academics/:userId/activity" element={<ForumActivityPage />} />
          <Route path="/academics/:userId/summary" element={<ForumActivityPage summary />} />
          <Route path="/profile/:handle/contributions" element={<ContributionArchivePage />} />
          <Route path="/projects" element={<ProjectsWorkspacePage />}>
            <Route element={<ProtectedRoute />}>
              <Route element={<ResearchWorkflowRoute />}>
                <Route index element={<ProjectWorkspaceStart />} />
              </Route>
            </Route>
            <Route path=":id" element={<ProjectDetailPage />} />
          </Route>
          <Route path="/invitations/:token" element={<ProjectInvitationPage />} />

          {/* Protected (any signed-in user) */}
          <Route element={<ProtectedRoute />}>
            <Route path="/academics/contributions" element={<PersonalContributionsPage />} />
            <Route path="/verify-manuscript" element={<VerifyManuscriptPage />} />
            <Route path="/projects/:id/plan-review" element={<ProjectPlanReviewPage />} />
            <Route path="/projects/:projectId/manuscripts/:id" element={<ManuscriptEditorPage />} />
            <Route path="/projects/:projectId/manuscripts/:id/integrity" element={<ManuscriptIntegrityPage />} />
            <Route path="/projects/:projectId/manuscripts/:id/attribution/:snapshotId" element={<ManuscriptAttributionReviewPage />} />
            <Route path="/projects/:id/allocation" element={<ProjectAllocationReviewPage />} />
            <Route path="/projects/:id/contribution-review" element={<ProjectContributionReviewPage />} />
            <Route path="/forum/moderation" element={<ForumModerationPage />} />
            <Route path="/forum/categories/manage" element={<ForumCategoriesPage />} />
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/bookmarks" element={<BookmarksPage />} />
            <Route path="/notifications" element={<NotificationsPage />} />
            <Route path="/profile-reports" element={<ProfileReportsPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/papers/submit" element={<Navigate to="/settings/submit-paper" replace />} />
            <Route path="/papers/review" element={<PaperReviewPage />} />
            <Route path="/papers/format-check" element={<FormatCheckerPage />} />
            <Route path="/my-papers" element={<Navigate to="/settings/my-papers" replace />} />
            <Route path="/settings" element={<Navigate to="/settings/profile" replace />} />
            <Route path="/settings/verification/lecturer" element={<LecturerVerificationPage />} />
            <Route path="/settings/:section" element={<AccountSettingsPage />} />
            <Route path="/rankings" element={<RankingsPage />} />
            <Route element={<ResearchWorkflowRoute />}>
            <Route path="/reports" element={<ReportsListPage />} />
            <Route path="/reports/:id" element={<ReportViewerPage />} />
            <Route path="/research-gaps" element={<ResearchGapsPage />} />
            <Route path="/research-briefs" element={<ResearchBriefsPage />} />
            <Route path="/research-briefs/:id" element={<ResearchBriefDetailPage />} />
            <Route path="/research-gaps/validation" element={<ResearchGapValidationPage />} />
            <Route path="/gap-closure" element={<GapClosurePage />} />
            <Route path="/research-gap/discover" element={<ResearchGapDiscoverPage />} />
            <Route path="/review-opportunities" element={<ReviewOpportunitiesPage />} />
            <Route path="/academic-support" element={<AcademicSupportPage />} />
            <Route path="/academic-support/projects/:projectId" element={<MentorProjectPage />} />
            <Route path="/academic-support/projects/:projectId/screening/:roundId" element={<ScreeningAdjudicationPage />} />
            <Route path="/reviews" element={<ReviewDashboardPage />} />
            <Route path="/reviews/:assignmentId" element={<ReviewWorkspacePage />} />
            <Route path="/reviews/mentor-entry/:submissionId" element={<MentorReviewEntryPage />} />
            <Route path="/review-requests/:requestId" element={<ReviewRequestDetailPage />} />
            <Route path="/review-templates" element={<ReviewTemplatesPage />} />
            <Route path="/review-templates/new" element={<ReviewTemplateBuilderPage />} />
            <Route path="/review-templates/:templateId/edit" element={<ReviewTemplateBuilderPage />} />
            <Route path="/submissions" element={<SubmissionListPage />} />
            <Route path="/submissions/new" element={<SubmissionNewPage />} />
            <Route path="/submissions/:id" element={<SubmissionDetailPage />} />
            </Route>
            <Route path="/forum/new" element={<ForumNewPage />} />
            <Route path="/communities/new" element={<CommunityNewPage />} />
            <Route path="/communities/:slug/manage" element={<CommunityManagePage />} />
          </Route>

          {/* Clean public profile URLs. Static application routes rank above this route. */}
          <Route path="/:handle" element={<PublicAcademicProfilePage />} />

          {/* 404 catch-all */}
          <Route path="*" element={<NotFoundPage />} />
        </Route>

        <Route element={<AuthLayout />}>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/auth/oauth-callback" element={<OAuthCallbackPage />} />
          <Route path="/integrations/orcid/callback" element={<OrcidCallbackPage />} />
          <Route path="/integrations/github/callback" element={<GithubCallbackPage />} />
          <Route path="/verify-email" element={<VerifyEmailPage />} />
          <Route path="/activate-account" element={<ActivateAccountPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/copyright/verify" element={<CopyrightVerifyPage />} />
        </Route>
      </Routes>
    </Suspense>
  );
}
