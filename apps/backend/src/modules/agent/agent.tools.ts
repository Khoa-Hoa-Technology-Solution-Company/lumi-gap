import { z } from "zod";
import type { AgentNavigationLink, AgentPaperRef } from "@trend/shared-types";
import { AppError } from "../../common/exceptions/app-error.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { logger } from "../../infrastructure/logger.js";
import { bookmarkService } from "../bookmarks/bookmark.service.js";
import { executeMcpTool } from "../mcp/mcp.executor.js";
import { notificationService } from "../notifications/notification.service.js";
import { paperService } from "../papers/paper.service.js";
import { projectService } from "../projects/project.service.js";
import { reportService } from "../reports/report.service.js";
import type { ListReportsQuery } from "../reports/dto/report.schema.js";
import { CreateReportSchema } from "../reports/dto/report.schema.js";
import type { UserRole } from "@trend/shared-types";
import { hasPermission } from "../../common/authorization/permissions.js";
import { assertResearchWorkflowAccess } from "../authorization/research-access.service.js";
import { communityService } from "../communities/community.service.js";
import { listQuerySchema as CommunityListQuerySchema } from "../communities/dto/community.schema.js";
import { forumCategoryService } from "../forum/forum-category.service.js";
import { forumService } from "../forum/forum.service.js";
import { AnalyzeGapSchema } from "../gaps/dto/gaps.schema.js";
import { gapsService } from "../gaps/gaps.service.js";
import { createProjectSchema, updateProjectSchema } from "../projects/project.controller.js";
import { adminOpsActions, adminOpsService } from "../admin-ops/admin-ops.service.js";
import { RETRYABLE_QUEUE_NAMES } from "../pipeline/pipeline.queues.js";
import { saveMemory } from "./agent.memory.js";

/** How long a proposed action can still be confirmed. */
export const ACTION_TTL_MS = 30 * 60_000;
/** Largest tool output (characters of JSON) handed back to the model. */
const MAX_TOOL_OUTPUT_CHARS = 12_000;

/** In-app pages the agent can link to. Kept to static, user-facing routes. */
const PAGES = {
  home: "/home", search: "/search", trends: "/trends", research_gaps: "/research-gaps", gap_discovery: "/research-gap/discover",
  conferences: "/conferences", docs: "/docs", reports: "/reports", projects: "/projects", library: "/bookmarks",
  forum: "/forum", communities: "/communities", notifications: "/notifications", ai_review: "/papers/review",
  format_check: "/papers/format-check", submissions: "/submissions", settings: "/settings", assistant_settings: "/settings/assistant",
  dashboard: "/dashboard", profile: "/profile",
} as const;
type PageName = keyof typeof PAGES;
/** Admin console pages, offered to platform admins only. */
const ADMIN_PAGES = {
  admin: "/admin", admin_workers: "/admin/workers", admin_pipeline: "/admin/pipeline", admin_ai_jobs: "/admin/ai-jobs", admin_sync: "/admin/sync",
  admin_corpus_validation: "/admin/corpus-validation", admin_users: "/admin/users", admin_audit_logs: "/admin/audit-logs",
  admin_trust_safety: "/admin/trust-safety", admin_academic_verifications: "/admin/academic-verifications", admin_papers: "/admin/papers",
  admin_settings: "/admin/settings", admin_api_keys: "/admin/api-keys", admin_community: "/admin/community",
} as const;
type AdminPageName = keyof typeof ADMIN_PAGES;
const ADMIN_PAGE_PATHS = new Set<string>(Object.values(ADMIN_PAGES));
/** An admin link from an operations tool, e.g. "/admin/ai-jobs?status=failed": a known admin page plus a plain query string. */
const ADMIN_LINK = /^(\/admin(?:\/[a-z-]+)?)(\?[A-Za-z0-9_=&-]{1,120})?$/;

type Tool = { name: string; description: string; parameters: { type: "object"; properties: Record<string, unknown>; required?: string[] } };

const READ_TOOLS: Tool[] = [
  {
    name: "search_papers",
    description: "Semantic search of the LumiGap paper library. Returns papers with id, title, year, citations and abstract.",
    parameters: { type: "object", properties: { query: { type: "string", description: "Search query (any language)" }, yearFrom: { type: "number" }, yearTo: { type: "number" }, limit: { type: "number", description: "1-10, default 6" } }, required: ["query"] },
  },
  {
    name: "get_trends",
    description: "Publication trend of a topic. statistics.classification.verdict (rising/saturated/past_peak/declining/stable/insufficient) is the trend conclusion; yearly counts are descriptive only.",
    parameters: { type: "object", properties: { topic: { type: "string" }, yearFrom: { type: "number" }, yearTo: { type: "number" } }, required: ["topic"] },
  },
  {
    name: "count_papers",
    description: "Count library papers matching a topic, keyword and year range.",
    parameters: { type: "object", properties: { topic: { type: "string" }, keyword: { type: "string" }, yearFrom: { type: "number" }, yearTo: { type: "number" } } },
  },
  {
    name: "get_paper",
    description: "Details of one paper by its LumiGap id (from search results or the page the user is on).",
    parameters: { type: "object", properties: { paperId: { type: "string" } }, required: ["paperId"] },
  },
  { name: "list_my_bookmarks", description: "The current user's saved papers and reports (Library).", parameters: { type: "object", properties: {} } },
  { name: "list_my_projects", description: "Research projects the current user owns or is a member of.", parameters: { type: "object", properties: {} } },
  { name: "list_my_reports", description: "The current user's latest analytical reports and their status.", parameters: { type: "object", properties: {} } },
  {
    name: "list_my_notifications",
    description: "The current user's latest notifications.",
    parameters: { type: "object", properties: { unreadOnly: { type: "boolean" } } },
  },
  {
    name: "search_communities",
    description: "Find research communities by name or field (or only the ones the user joined, mine=true). Returns id, name, slug, field, member count and membership.",
    parameters: { type: "object", properties: { query: { type: "string" }, mine: { type: "boolean" } } },
  },
  { name: "list_forum_categories", description: "Forum categories (id, name). A new forum post needs one categoryId.", parameters: { type: "object", properties: {} } },
  {
    name: "search_forum_posts",
    description: "Find forum discussions by keywords. Returns post id, title, type, category and reply count.",
    parameters: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
  },
  {
    name: "open_page",
    description: `Show the user a button that opens a LumiGap page. page is one of: ${Object.keys(PAGES).join(", ")}, or paper / report / project / trend_topic with id (or topic for trend_topic). For search, pass query.`,
    parameters: { type: "object", properties: { page: { type: "string" }, id: { type: "string" }, topic: { type: "string" }, query: { type: "string" }, label: { type: "string", description: "Short button label in the user's language" } }, required: ["page"] },
  },
  {
    name: "remember",
    description: "Save a durable fact or preference about the user to long-term memory. Use ONLY when the user explicitly asks you to remember something.",
    parameters: { type: "object", properties: { content: { type: "string", description: "One short sentence about the user" }, kind: { type: "string", enum: ["fact", "preference", "habit", "goal"] } }, required: ["content"] },
  },
];

/** Tools that change data. Calling one only proposes the action; it runs after the user confirms it in the UI. */
const WRITE_TOOLS: Tool[] = [
  {
    name: "add_bookmark",
    description: "Propose saving a paper or report to the user's Library.",
    parameters: { type: "object", properties: { targetKind: { type: "string", enum: ["paper", "report"] }, targetId: { type: "string" }, note: { type: "string" } }, required: ["targetKind", "targetId"] },
  },
  {
    name: "remove_bookmark",
    description: "Propose removing a saved item from the Library, by bookmark id (from list_my_bookmarks).",
    parameters: { type: "object", properties: { bookmarkId: { type: "string" } }, required: ["bookmarkId"] },
  },
  { name: "mark_all_notifications_read", description: "Propose marking all of the user's notifications as read.", parameters: { type: "object", properties: {} } },
  {
    name: "create_report",
    description: "Propose generating an AI analytical report (runs in the background and may cost credits).",
    parameters: { type: "object", properties: { query: { type: "string", description: "Research question, at least 3 characters" }, title: { type: "string" }, language: { type: "string", enum: ["auto", "en", "vi"] }, yearFrom: { type: "number" }, yearTo: { type: "number" } }, required: ["query"] },
  },
  {
    name: "add_paper_to_project",
    description: "Propose adding a paper to one of the user's projects (ids from list_my_projects and search_papers).",
    parameters: { type: "object", properties: { projectId: { type: "string" }, paperId: { type: "string" }, reason: { type: "string" } }, required: ["projectId", "paperId"] },
  },
  {
    name: "create_project",
    description: "Propose creating a new research project owned by the user. Draft a clear title (max 100 chars), a description of the research idea and a primary research field from the conversation; ask only if the topic is unclear.",
    parameters: { type: "object", properties: {
      title: { type: "string" }, description: { type: "string", description: "The research idea, goals and method in a few sentences" },
      researchField: { type: "string", description: "Primary research field, e.g. Natural Language Processing" },
      keywords: { type: "array", items: { type: "string" }, description: "Up to 10 keywords" },
      visibility: { type: "string", enum: ["PRIVATE", "PUBLIC", "INVITE_ONLY", "PUBLIC_SUMMARY"], description: "Default PRIVATE" },
    }, required: ["title", "researchField"] },
  },
  {
    name: "update_project",
    description: "Propose changing a project's title, description, status, visibility, field or keywords (project id from list_my_projects; only owners and managers can change it).",
    parameters: { type: "object", properties: {
      projectId: { type: "string" }, title: { type: "string" }, description: { type: "string" }, researchField: { type: "string" },
      status: { type: "string", enum: ["PLANNING", "ACTIVE", "ON_HOLD", "COMPLETED"] }, visibility: { type: "string", enum: ["PRIVATE", "PUBLIC", "INVITE_ONLY", "PUBLIC_SUMMARY"] },
      keywords: { type: "array", items: { type: "string" } },
    }, required: ["projectId"] },
  },
  {
    name: "analyze_research_gaps",
    description: "Propose running an AI research-gap analysis on a topic (runs in the background, uses credits). Optionally inside one of the user's projects.",
    parameters: { type: "object", properties: { topic: { type: "string" }, yearFrom: { type: "number" }, yearTo: { type: "number" }, projectId: { type: "string" } }, required: ["topic"] },
  },
  {
    name: "join_community",
    description: "Propose joining a research community (id from search_communities).",
    parameters: { type: "object", properties: { communityId: { type: "string" } }, required: ["communityId"] },
  },
  {
    name: "create_forum_post",
    description: "Propose publishing a forum post written for the user. Needs a categoryId from list_forum_categories. Write the title and Markdown content in the user's language and show the draft in your reply.",
    parameters: { type: "object", properties: {
      categoryId: { type: "string" }, title: { type: "string" }, content: { type: "string" },
      type: { type: "string", enum: ["QUESTION", "DISCUSSION", "PAPER_DISCUSSION"] }, tags: { type: "array", items: { type: "string" } },
      linkedPaperId: { type: "string", description: "Paper the post discusses (for PAPER_DISCUSSION)" },
    }, required: ["categoryId", "title", "content"] },
  },
  {
    name: "comment_on_forum_post",
    description: "Propose replying to a forum post (id from search_forum_posts) with the given Markdown content.",
    parameters: { type: "object", properties: { postId: { type: "string" }, content: { type: "string" } }, required: ["postId", "content"] },
  },
];

/** Read-only operations tools, offered only to platform admins (role "admin", derived from systemRole ADMIN). */
// Admin actions that change state are in ADMIN_WRITE_TOOLS below.
const ADMIN_TOOLS: Tool[] = [
  { name: "admin_platform_overview", description: "ADMIN ONLY. Live platform snapshot: users, 24h activity vs previous 24h, projects, AI operations, corpus coverage, queues needing attention and dependency health (DB, Redis, workers, AI and embedding providers).", parameters: { type: "object", properties: {} } },
  { name: "admin_early_warnings", description: "ADMIN ONLY. Current early-warning alerts from deterministic rules (critical / warning / info) with the measured value and the admin page to open.", parameters: { type: "object", properties: {} } },
  { name: "admin_recent_failures", description: "ADMIN ONLY. Most recent failed AI runs, reports and gap analyses with redacted error messages, to diagnose causes.", parameters: { type: "object", properties: { limit: { type: "number", description: "1-30, default 15" } } } },
  { name: "admin_activity_trend", description: "ADMIN ONLY. Daily sign-ups, active users, AI runs, AI failures and content reports for the last N days (default 7, max 30).", parameters: { type: "object", properties: { days: { type: "number" } } } },
  {
    name: "admin_worker_status",
    description: "ADMIN ONLY. Every background worker process: alive / stale / missing, seconds since its last heartbeat, start time and uptime, host and pid, plus the job counts of the queue it consumes. Use for any question about workers being down, stuck or restarted.",
    parameters: { type: "object", properties: { worker: { type: "string", description: "Optional worker or queue name filter, e.g. embedding, report" } } },
  },
  {
    name: "admin_queue_status",
    description: "ADMIN ONLY. BullMQ job queues: waiting, active, delayed, failed and paused counts, age of the oldest waiting job, backlog flags and recommendations.",
    parameters: { type: "object", properties: { queue: { type: "string", description: "Optional queue name filter" } } },
  },
  {
    name: "admin_failed_jobs",
    description: "ADMIN ONLY. Background jobs that failed in BullMQ (queue, job id and name, redacted reason, attempts, whether retries are exhausted), newest first.",
    parameters: { type: "object", properties: { queue: { type: "string", description: "Optional exact queue name, e.g. embedding" }, limit: { type: "number", description: "1-30, default 15" } } },
  },
  { name: "admin_stuck_work", description: "ADMIN ONLY. Reports, gap analyses, AI runs and OpenAlex sync runs queued or running far longer than expected, oldest first, with ids and minutes since their last update.", parameters: { type: "object", properties: {} } },
  {
    name: "admin_ai_operations",
    description: "ADMIN ONLY. Status totals of AI runs, reports and gap analyses, and the latest operations with model, duration, cost and redacted error. Filter by kind, status (e.g. failed, running) or search (job type, model, error code, owner name or email).",
    parameters: { type: "object", properties: { kind: { type: "string", enum: ["all", "ai_run", "report", "gap_analysis"] }, status: { type: "string" }, search: { type: "string" }, limit: { type: "number", description: "1-25, default 10" } } },
  },
  {
    name: "admin_audit_logs",
    description: "ADMIN ONLY. Audit log of administrative and sensitive actions in the last N days (default 7, max 90), newest first, with the actor's name and email. Filter by free-text search, action name or target table.",
    parameters: { type: "object", properties: { search: { type: "string" }, actionName: { type: "string" }, targetTable: { type: "string" }, days: { type: "number" }, limit: { type: "number", description: "1-30, default 15" } } },
  },
  { name: "admin_moderation_queue", description: "ADMIN ONLY. Trust & safety and review backlog: open content reports by status and reason, the oldest open reports, pending appeals, academic verifications and paper requests.", parameters: { type: "object", properties: {} } },
  {
    name: "admin_find_users",
    description: "ADMIN ONLY. Look up user accounts by email, name or institution, or list them by accountStatus (ACTIVE, SUSPENDED, DISABLED) or role (USER, ADMIN). Returns at most 10 users with status, role, verification and last login. Use only when the admin asks about specific accounts.",
    parameters: { type: "object", properties: { search: { type: "string" }, accountStatus: { type: "string", enum: ["ACTIVE", "SUSPENDED", "DISABLED"] }, role: { type: "string", enum: ["USER", "ADMIN"] }, limit: { type: "number", description: "1-10, default 5" } } },
  },
];
/**
 * Admin operations that change state. Like WRITE_TOOLS they only propose: each runs after the admin presses Confirm,
 * re-checks the admin against the database and leaves an audit log entry.
 */
const ADMIN_WRITE_TOOLS: Tool[] = [
  {
    name: "admin_retry_failed_jobs",
    description: `ADMIN ONLY. Propose retrying failed BullMQ jobs of one queue with a fresh attempt count: the given job ids (from admin_failed_jobs), or the newest 100 failed jobs. Retryable queues: ${RETRYABLE_QUEUE_NAMES.join(", ")}. Not for report / gaps (the user re-creates them), ai-jobs (use admin_retry_ai_run) or community-posts. Fix the cause first (e.g. a dead worker or provider quota), or the jobs fail again.`,
    parameters: { type: "object", properties: { queue: { type: "string" }, jobIds: { type: "array", items: { type: "string" }, description: "Up to 100 job ids; omit for the newest failed jobs" }, reason: { type: "string" } }, required: ["queue"] },
  },
  {
    name: "admin_pause_queue",
    description: "ADMIN ONLY. Propose pausing a BullMQ queue for every worker: new jobs keep arriving but none start until resumed. Use to stop a failure storm (e.g. provider quota exhausted). Needs a reason.",
    parameters: { type: "object", properties: { queue: { type: "string" }, reason: { type: "string", description: "Why, at least 3 characters" } }, required: ["queue", "reason"] },
  },
  { name: "admin_resume_queue", description: "ADMIN ONLY. Propose resuming a paused BullMQ queue.", parameters: { type: "object", properties: { queue: { type: "string" }, reason: { type: "string" } }, required: ["queue"] } },
  {
    name: "admin_clean_failed_jobs",
    description: "ADMIN ONLY. Propose PERMANENTLY deleting failed jobs of one queue older than N hours (default 24, at most 1000 jobs). They can no longer be inspected or retried. Only when the admin asks to clean up.",
    parameters: { type: "object", properties: { queue: { type: "string" }, olderThanHours: { type: "number" }, reason: { type: "string" } }, required: ["queue"] },
  },
  {
    name: "admin_trigger_backlog",
    description: "ADMIN ONLY. Propose starting a backlog run now instead of waiting for its schedule: embedding (papers missing vectors) or paper_analysis (papers missing structured AI analysis; uses the platform AI quota). At most one run waits or runs at a time.",
    parameters: { type: "object", properties: { pipeline: { type: "string", enum: ["embedding", "paper_analysis"] } }, required: ["pipeline"] },
  },
  { name: "admin_retry_ai_run", description: "ADMIN ONLY. Propose retrying one failed AI run (id from admin_ai_operations or admin_recent_failures, kind ai_run) if it has attempts left.", parameters: { type: "object", properties: { runId: { type: "string" } }, required: ["runId"] } },
  { name: "admin_cancel_ai_run", description: "ADMIN ONLY. Propose cancelling one queued or running AI run (e.g. stuck work from admin_stuck_work).", parameters: { type: "object", properties: { runId: { type: "string" } }, required: ["runId"] } },
  {
    name: "admin_set_account_status",
    description: "ADMIN ONLY. Propose changing a user's account status: SUSPENDED or DISABLED locks the account and signs it out everywhere, ACTIVE unlocks it. User id from admin_find_users. Needs a reason, which the user may see. Never on the admin's own account. Only when the admin explicitly asks.",
    parameters: { type: "object", properties: { userId: { type: "string" }, accountStatus: { type: "string", enum: ["ACTIVE", "SUSPENDED", "DISABLED"] }, reason: { type: "string" } }, required: ["userId", "accountStatus", "reason"] },
  },
  {
    name: "admin_revoke_sessions",
    description: "ADMIN ONLY. Propose signing a user out of every device (revokes refresh tokens; the account stays active). User id from admin_find_users. Needs a reason.",
    parameters: { type: "object", properties: { userId: { type: "string" }, reason: { type: "string" } }, required: ["userId", "reason"] },
  },
];
const ADMIN_TOOL_NAMES = new Set([...ADMIN_TOOLS, ...ADMIN_WRITE_TOOLS].map((tool) => tool.name));

export const AGENT_TOOLS: readonly Tool[] = [...READ_TOOLS, ...WRITE_TOOLS];
/** Admins see the same open_page tool, extended with the admin console pages and the exact links from operations tools. */
const ADMIN_OPEN_PAGE: Tool = {
  name: "open_page",
  description: `${READ_TOOLS.find((tool) => tool.name === "open_page")!.description} Admin pages: ${Object.keys(ADMIN_PAGES).join(", ")}. For an admin link returned by an operations tool (e.g. "/admin/ai-jobs?status=failed"), pass page "admin" and that link as path.`,
  parameters: { type: "object", properties: { page: { type: "string" }, id: { type: "string" }, topic: { type: "string" }, query: { type: "string" }, path: { type: "string", description: "Exact /admin link from an operations tool" }, label: { type: "string", description: "Short button label in the user's language" } }, required: ["page"] },
};
const ADMIN_AGENT_TOOLS: readonly Tool[] = [...AGENT_TOOLS.map((tool) => (tool.name === "open_page" ? ADMIN_OPEN_PAGE : tool)), ...ADMIN_TOOLS, ...ADMIN_WRITE_TOOLS];
export const isAgentAdmin = (role: string) => role === "admin";
/** The tools offered to the model for this caller: admins also get the operations tools. */
export function agentToolsFor(role: string): readonly Tool[] {
  return isAgentAdmin(role) ? ADMIN_AGENT_TOOLS : AGENT_TOOLS;
}
export const WRITE_TOOL_NAMES = new Set([...WRITE_TOOLS, ...ADMIN_WRITE_TOOLS].map((tool) => tool.name));

const id = z.string().trim().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/, "Invalid id");
const year = z.coerce.number().int().min(1900).max(2100).optional();
const queueName = z.string().trim().regex(/^[a-z][a-z-]{1,39}$/, "Invalid queue name");
/** BullMQ ids can be custom, e.g. "ai-run-<uuid>-attempt-2" or "repeat:<key>:<ts>". */
const jobId = z.string().trim().min(1).max(200).regex(/^[A-Za-z0-9:_.-]+$/, "Invalid job id");
const reason = z.string().trim().min(3).max(500);
const optionalReason = reason.optional();
const WRITE_ARGS = {
  add_bookmark: z.object({ targetKind: z.enum(["paper", "report"]), targetId: id, note: z.string().trim().max(500).optional() }),
  remove_bookmark: z.object({ bookmarkId: id }),
  mark_all_notifications_read: z.object({}),
  create_report: z.object({ query: z.string().trim().min(3).max(500), title: z.string().trim().max(240).optional(), language: z.enum(["auto", "en", "vi"]).default("auto"), yearFrom: year, yearTo: year }),
  add_paper_to_project: z.object({ projectId: id, paperId: id, reason: z.string().trim().max(500).optional() }),
  create_project: z.object({
    title: z.string().trim().min(1).max(100), description: z.string().trim().max(5000).optional(), researchField: z.string().trim().min(1).max(120),
    keywords: z.array(z.string().trim().min(1).max(80)).max(10).optional(), visibility: z.enum(["PRIVATE", "PUBLIC", "INVITE_ONLY", "PUBLIC_SUMMARY"]).default("PRIVATE"),
  }),
  update_project: z.object({
    projectId: id, title: z.string().trim().min(1).max(100).optional(), description: z.string().trim().max(5000).optional(), researchField: z.string().trim().min(1).max(120).optional(),
    status: z.enum(["PLANNING", "ACTIVE", "ON_HOLD", "COMPLETED"]).optional(), visibility: z.enum(["PRIVATE", "PUBLIC", "INVITE_ONLY", "PUBLIC_SUMMARY"]).optional(),
    keywords: z.array(z.string().trim().min(1).max(80)).max(10).optional(),
  }).refine((value) => Object.entries(value).some(([key, field]) => key !== "projectId" && field !== undefined), "Nothing to change"),
  analyze_research_gaps: z.object({ topic: z.string().trim().min(3).max(200), yearFrom: year, yearTo: year, projectId: id.optional() }),
  join_community: z.object({ communityId: id }),
  create_forum_post: z.object({
    categoryId: id, title: z.string().trim().min(3).max(240), content: z.string().trim().min(1).max(20000),
    type: z.enum(["QUESTION", "DISCUSSION", "PAPER_DISCUSSION"]).default("DISCUSSION"), tags: z.array(z.string().trim().min(1).max(80)).max(5).default([]), linkedPaperId: id.optional(),
  }),
  comment_on_forum_post: z.object({ postId: id, content: z.string().trim().min(1).max(10000) }),
  admin_retry_failed_jobs: z.object({ queue: queueName, jobIds: z.array(jobId).min(1).max(100).optional(), reason: optionalReason }),
  admin_pause_queue: z.object({ queue: queueName, reason }),
  admin_resume_queue: z.object({ queue: queueName, reason: optionalReason }),
  admin_clean_failed_jobs: z.object({ queue: queueName, olderThanHours: z.coerce.number().int().min(1).max(24 * 30).default(24), reason: optionalReason }),
  admin_trigger_backlog: z.object({ pipeline: z.enum(["embedding", "paper_analysis"]) }),
  admin_retry_ai_run: z.object({ runId: id }),
  admin_cancel_ai_run: z.object({ runId: id }),
  admin_set_account_status: z.object({ userId: id, accountStatus: z.enum(["ACTIVE", "SUSPENDED", "DISABLED"]), reason }),
  admin_revoke_sessions: z.object({ userId: id, reason }),
} as const;
type WriteToolName = keyof typeof WRITE_ARGS;

export interface AgentToolContext {
  userId: string;
  role: string;
  conversationId: string;
  memoryEnabled: boolean;
  /** Filled while the model works; saved on the assistant message. */
  collected: { toolsUsed: string[]; actionIds: string[]; navigation: AgentNavigationLink[]; papers: AgentPaperRef[]; topics: string[] };
}

function compact(output: unknown): unknown {
  const json = JSON.stringify(output ?? null);
  if (json.length <= MAX_TOOL_OUTPUT_CHARS) return output;
  return { truncated: true, preview: json.slice(0, MAX_TOOL_OUTPUT_CHARS) };
}

const str = (value: unknown) => (typeof value === "string" ? value : value == null ? undefined : String(value));
const num = (value: unknown) => (value === undefined || value === null || value === "" ? undefined : Number.isFinite(Number(value)) ? Number(value) : undefined);

async function paperTitle(paperId: string): Promise<string | null> {
  try { return (await paperService.getSummariesByIds([paperId]))[0]?.title ?? null; } catch { return null; }
}

function navigationFor(args: Record<string, unknown>, role: string): AgentNavigationLink | { error: string } {
  const page = str(args.page) ?? "";
  const label = (str(args.label) ?? "").slice(0, 60);
  if (page.startsWith("admin")) {
    if (!isAgentAdmin(role)) return { error: "Admin pages are only available to platform administrators." };
    const path = str(args.path)?.trim();
    if (path) {
      const match = ADMIN_LINK.exec(path);
      if (!match || !ADMIN_PAGE_PATHS.has(match[1]!)) return { error: `Unknown admin link. Use one of: ${[...ADMIN_PAGE_PATHS].join(", ")} (optionally with a ?query)` };
      return { path, label: label || "Open admin page" };
    }
    if (!(page in ADMIN_PAGES)) return { error: `Unknown admin page. Use one of: ${Object.keys(ADMIN_PAGES).join(", ")}` };
    return { path: ADMIN_PAGES[page as AdminPageName], label: label || page.replace(/_/g, " ") };
  }
  const safeId = id.safeParse(args.id);
  if (page === "paper" || page === "report" || page === "project") {
    if (!safeId.success) return { error: `${page} needs a valid id` };
    const base = page === "paper" ? "/papers" : page === "report" ? "/reports" : "/projects";
    return { path: `${base}/${safeId.data}`, label: label || `Open ${page}` };
  }
  if (page === "trend_topic") {
    const topic = (str(args.topic) ?? "").trim().slice(0, 120);
    if (!topic) return { error: "trend_topic needs a topic" };
    return { path: `/trends/${encodeURIComponent(topic)}`, label: label || `Trend: ${topic}` };
  }
  if (!(page in PAGES)) return { error: `Unknown page. Use one of: ${Object.keys(PAGES).join(", ")}` };
  const query = (str(args.query) ?? "").trim().slice(0, 200);
  const path = page === "search" && query ? `/search?q=${encodeURIComponent(query)}` : PAGES[page as PageName];
  return { path, label: label || page.replace(/_/g, " ") };
}

async function runReadTool(name: string, args: Record<string, unknown>, ctx: AgentToolContext): Promise<unknown> {
  // Checked again here: a model could name an admin tool it was never offered.
  if (ADMIN_TOOL_NAMES.has(name) && !isAgentAdmin(ctx.role)) return { error: "This tool is only available to platform administrators." };
  switch (name) {
    case "admin_platform_overview": return adminOpsService.overview();
    case "admin_early_warnings": {
      const result = await adminOpsService.alerts("en");
      return { overall: result.overall, alerts: result.alerts, signals: result.signals };
    }
    case "admin_recent_failures": return { failures: await adminOpsService.recentFailures(num(args.limit) ?? 15) };
    case "admin_activity_trend": return { days: await adminOpsService.activityTrend(num(args.days) ?? 7) };
    case "admin_worker_status": return adminOpsService.workerStatus(str(args.worker));
    case "admin_queue_status": return adminOpsService.queueStatus(str(args.queue));
    case "admin_failed_jobs": return adminOpsService.failedJobs({ queue: str(args.queue), limit: num(args.limit) });
    case "admin_stuck_work": return adminOpsService.stuckWork();
    case "admin_ai_operations": return adminOpsService.aiOperations({
      kind: z.enum(["all", "ai_run", "report", "gap_analysis"]).catch("all").parse(args.kind ?? "all"), status: str(args.status), search: str(args.search), limit: num(args.limit),
    });
    case "admin_audit_logs": return adminOpsService.auditLogs({ search: str(args.search), actionName: str(args.actionName), targetTable: str(args.targetTable), days: num(args.days), limit: num(args.limit) });
    case "admin_moderation_queue": return adminOpsService.moderationQueue();
    case "admin_find_users": return adminOpsService.findUsers({ search: str(args.search), accountStatus: str(args.accountStatus), role: str(args.role), limit: num(args.limit) });
    case "search_papers": {
      if (str(args.query)) ctx.collected.topics.push(str(args.query)!);
      const result = await executeMcpTool({ name, args: { query: str(args.query) ?? "", yearFrom: num(args.yearFrom), yearTo: num(args.yearTo), limit: Math.min(10, Math.max(1, num(args.limit) ?? 6)) } }, { userId: ctx.userId }) as { papers?: Array<{ id: string; title: string; publicationYear?: unknown; abstractText?: unknown }> };
      for (const paper of result.papers ?? []) {
        if (!ctx.collected.papers.some((item) => item.id === paper.id)) ctx.collected.papers.push({ id: paper.id, title: paper.title, year: num(paper.publicationYear) ?? null });
      }
      return { ...result, papers: result.papers?.map((paper) => ({ ...paper, abstractText: str(paper.abstractText)?.slice(0, 700) })) };
    }
    case "get_trends":
      if (str(args.topic)) ctx.collected.topics.push(str(args.topic)!);
      return executeMcpTool({ name, args: { topic: str(args.topic) ?? "", yearFrom: num(args.yearFrom), yearTo: num(args.yearTo) } }, { userId: ctx.userId });
    case "count_papers":
      return executeMcpTool({ name, args: { topic: str(args.topic), keyword: str(args.keyword), yearFrom: num(args.yearFrom), yearTo: num(args.yearTo) } }, { userId: ctx.userId });
    case "get_paper": {
      const paperId = id.parse(args.paperId);
      const paper = await paperService.getById(paperId, { userId: ctx.userId, role: ctx.role }) as Record<string, unknown> | null;
      if (!paper) return { error: "Paper not found" };
      const picked = Object.fromEntries(["id", "title", "abstractText", "publicationYear", "citationCount", "doi", "venue", "journal", "keywords", "topics", "authors", "openAccessUrl", "aiSummary", "aiScore"].filter((key) => paper[key] !== undefined).map((key) => [key, paper[key]]));
      const title = str(paper.title);
      if (title && !ctx.collected.papers.some((item) => item.id === paperId)) ctx.collected.papers.push({ id: str(paper.id) ?? paperId, title, year: num(paper.publicationYear) ?? null });
      return { ...picked, abstractText: str(picked.abstractText)?.slice(0, 2500) };
    }
    case "list_my_bookmarks": {
      const rows = await bookmarkService.list(ctx.userId);
      return { total: rows.length, bookmarks: rows.slice(0, 25).map((row) => ({ bookmarkId: row.id, targetKind: row.targetKind, targetId: row.targetId, title: row.paperDetail?.title ?? (row.reportDetail as { title?: string; query?: string } | undefined)?.title ?? (row.reportDetail as { query?: string } | undefined)?.query, note: row.note, createdAt: row.createdAt })) };
    }
    case "list_my_projects": {
      const page = await projectService.getProjectsPageByUser(ctx.userId, { pageSize: 20 });
      return { total: page.meta.total, projects: page.items.map((project) => ({ id: project._id, title: project.title, status: project.status, role: project.accessRole, papers: project.paperCount, members: project.memberCount, updatedAt: project.updatedAt })) };
    }
    case "list_my_reports": {
      const result = await reportService.list(ctx.userId, { page: 1, pageSize: 10 } as ListReportsQuery);
      return { total: result.total, reports: result.reports.map((report) => { const row = report as unknown as Record<string, unknown>; return { id: row.id, title: row.title ?? row.query, status: row.status, createdAt: row.createdAt }; }) };
    }
    case "list_my_notifications": {
      const rows = await notificationService.list(ctx.userId, ctx.role) as Array<Record<string, unknown>>;
      const filtered = args.unreadOnly === true ? rows.filter((row) => !row.isRead) : rows;
      return { unread: rows.filter((row) => !row.isRead).length, notifications: filtered.slice(0, 15).map((row) => ({ title: row.title, message: str(row.message)?.slice(0, 300), type: row.type, isRead: row.isRead, createdAt: row.createdAt })) };
    }
    case "search_communities": {
      const query = CommunityListQuerySchema.parse({ q: str(args.query)?.trim().slice(0, 120) || undefined, pageSize: 8, scope: args.mine === true ? "mine" : "all" });
      const result = await communityService.list(ctx.userId, query, ctx.role as UserRole) as unknown as { data: Array<Record<string, unknown>>; meta: { total: number } };
      return { total: result.meta.total, communities: result.data.map((row) => ({ id: row._id ?? row.id, name: row.name, slug: row.slug, field: row.researchField, members: row.memberCount, membership: row.membershipStatus ?? row.isMember, description: str(row.description)?.slice(0, 200) })) };
    }
    case "list_forum_categories": {
      const rows = await forumCategoryService.list(false, ctx.role as UserRole, ctx.userId) as unknown as Array<Record<string, unknown>>;
      return { categories: rows.map((row) => ({ id: row._id ?? row.id, name: row.name, description: str(row.description)?.slice(0, 160) })) };
    }
    case "search_forum_posts": {
      const result = await forumService.listPosts({ query: z.string().trim().min(1).max(200).parse(args.query) }, 1, 8, ctx.userId, ctx.role as UserRole) as unknown as { data?: Array<Record<string, unknown>>; items?: Array<Record<string, unknown>> };
      const rows = result.data ?? result.items ?? [];
      return { posts: rows.map((row) => ({ id: row._id ?? row.id, title: row.title, type: row.type, category: (row.community as { name?: string } | undefined)?.name ?? row.communityName, replies: row.commentCount ?? row.replyCount, createdAt: row.createdAt })) };
    }
    case "open_page": {
      const link = navigationFor(args, ctx.role);
      if ("error" in link) return link;
      if (!ctx.collected.navigation.some((item) => item.path === link.path)) ctx.collected.navigation.push(link);
      return { shown: true, path: link.path };
    }
    case "remember": {
      if (!ctx.memoryEnabled) return { error: "The user turned memory off in Assistant settings; nothing was saved." };
      const kind = z.enum(["fact", "preference", "habit", "goal"]).catch("fact").parse(args.kind);
      const memory = await saveMemory(ctx.userId, { kind, content: z.string().trim().min(3).max(500).parse(args.content), source: "explicit" });
      return { saved: true, memory: memory.content };
    }
    default:
      return { error: `Unknown tool: ${name}` };
  }
}

async function describeAction(name: WriteToolName, args: Record<string, unknown>): Promise<string> {
  switch (name) {
    case "add_bookmark": {
      const title = args.targetKind === "paper" ? await paperTitle(String(args.targetId)) : null;
      return title ? `Save paper "${title.slice(0, 200)}" to your Library` : `Save ${String(args.targetKind)} ${String(args.targetId)} to your Library`;
    }
    case "remove_bookmark": return "Remove a saved item from your Library";
    case "mark_all_notifications_read": return "Mark all your notifications as read";
    case "create_report": return `Generate an AI report on "${String(args.query).slice(0, 200)}" (may use credits)`;
    case "add_paper_to_project": {
      // Only the paper title is looked up: project access is checked when the action runs, so a project title is
      // never revealed for an id the user may not be a member of.
      const title = await paperTitle(String(args.paperId));
      return `Add ${title ? `"${title.slice(0, 150)}"` : "this paper"} to your project ${String(args.projectId)}`;
    }
    case "create_project": return `Create a new ${String(args.visibility ?? "PRIVATE").toLowerCase().replace("_", " ")} project "${String(args.title).slice(0, 100)}" (${String(args.researchField).slice(0, 80)})`;
    case "update_project": {
      const fields = Object.keys(args).filter((key) => key !== "projectId" && args[key] !== undefined);
      return `Update ${fields.join(", ")} of your project ${String(args.projectId)}${args.status ? ` (status: ${String(args.status)})` : ""}`;
    }
    case "analyze_research_gaps": return `Run a research-gap analysis on "${String(args.topic).slice(0, 150)}" (uses credits)`;
    case "join_community": return `Join the community ${String(args.communityId)}`;
    case "create_forum_post": return `Publish the forum post "${String(args.title).slice(0, 150)}"`;
    case "comment_on_forum_post": {
      const text = String(args.content).replace(/\s+/g, " ");
      return `Reply to forum post ${String(args.postId)}: "${text.slice(0, 120)}${text.length > 120 ? "…" : ""}"`;
    }
    case "admin_retry_failed_jobs": {
      const ids = args.jobIds as string[] | undefined;
      return `[Admin] Retry ${ids?.length ? `${ids.length} failed job(s)` : "the newest failed jobs (up to 100)"} in queue "${String(args.queue)}" with a fresh attempt count`;
    }
    case "admin_pause_queue": return `[Admin] Pause queue "${String(args.queue)}" for every worker until it is resumed (reason: ${String(args.reason).slice(0, 200)})`;
    case "admin_resume_queue": return `[Admin] Resume queue "${String(args.queue)}"`;
    case "admin_clean_failed_jobs": return `[Admin] PERMANENTLY delete failed jobs older than ${String(args.olderThanHours)}h in queue "${String(args.queue)}" (cannot be undone)`;
    case "admin_trigger_backlog": return args.pipeline === "embedding"
      ? "[Admin] Start embedding the papers that are missing vectors now"
      : "[Admin] Start AI analysis of the papers that are missing it now (uses the platform AI quota)";
    case "admin_retry_ai_run": return `[Admin] Retry failed AI run ${String(args.runId)}`;
    case "admin_cancel_ai_run": return `[Admin] Cancel AI run ${String(args.runId)}`;
    case "admin_set_account_status": {
      const who = await describeUser(String(args.userId));
      const status = String(args.accountStatus);
      const effect = status === "ACTIVE" ? "unlock the account" : "lock the account and sign it out everywhere";
      return `[Admin] Set ${who} to ${status}: ${effect} (reason: ${String(args.reason).slice(0, 200)})`;
    }
    case "admin_revoke_sessions": return `[Admin] Sign ${await describeUser(String(args.userId))} out of every device (reason: ${String(args.reason).slice(0, 200)})`;
  }
}

/** "Name <email> (id)" for admin confirmation cards; falls back to the id alone. */
async function describeUser(userId: string): Promise<string> {
  const who = await adminOpsActions.describeUser(userId).catch(() => null);
  return who ? `${who.slice(0, 200)} (${userId})` : `user ${userId}`;
}

async function proposeAction(name: WriteToolName, rawArgs: Record<string, unknown>, ctx: AgentToolContext): Promise<unknown> {
  const parsed = WRITE_ARGS[name].safeParse(rawArgs);
  if (!parsed.success) return { error: `Invalid arguments: ${parsed.error.issues.map((issue) => `${issue.path.join(".")} ${issue.message}`).join("; ")}` };
  const args = parsed.data as Record<string, unknown>;
  const summary = (await describeAction(name, args)).slice(0, 500);
  const action = await getPrisma().agentAction.create({
    data: { userId: ctx.userId, conversationId: ctx.conversationId, toolName: name, args: args as never, summary, expiresAt: new Date(Date.now() + ACTION_TTL_MS) },
  });
  ctx.collected.actionIds.push(action.id);
  return { status: "awaiting_user_confirmation", summary, instruction: "Tell the user this action is ready and that it runs only when they press Confirm under your reply. Never say it is already done." };
}

/** Executes one tool call from the model. Errors become `{ error }` so the model can recover. */
export async function executeAgentTool(call: { name: string; args: Record<string, unknown> }, ctx: AgentToolContext): Promise<unknown> {
  if (!ctx.collected.toolsUsed.includes(call.name)) ctx.collected.toolsUsed.push(call.name);
  // Checked here as well as in the tool list: a model could name an admin tool it was never offered.
  if (ADMIN_TOOL_NAMES.has(call.name) && !isAgentAdmin(ctx.role)) return { error: "This tool is only available to platform administrators." };
  try {
    if (WRITE_TOOL_NAMES.has(call.name)) return await proposeAction(call.name as WriteToolName, call.args ?? {}, ctx);
    return compact(await runReadTool(call.name, call.args ?? {}, ctx));
  } catch (error) {
    const message = error instanceof AppError || error instanceof z.ZodError ? (error instanceof z.ZodError ? "Invalid arguments" : error.message) : "The tool failed";
    if (!(error instanceof AppError)) logger.warn({ err: error, tool: call.name }, "agent tool failed");
    return { error: message };
  }
}

/** Runs a confirmed action with the confirming user's identity. Returns a short, displayable outcome. */
export async function runConfirmedAction(toolName: string, rawArgs: unknown, userId: string, role: string): Promise<{ message: string; path?: string }> {
  if (!(toolName in WRITE_ARGS)) throw AppError.badRequest("Unknown action");
  // The confirming user's current role decides, not the role at proposal time; adminOpsActions re-checks the database.
  if (ADMIN_TOOL_NAMES.has(toolName) && !isAgentAdmin(role)) throw AppError.forbidden("Only platform administrators can run this action");
  const args = WRITE_ARGS[toolName as WriteToolName].parse(rawArgs) as Record<string, never>;
  switch (toolName as WriteToolName) {
    case "admin_retry_failed_jobs": {
      const input = args as unknown as z.infer<typeof WRITE_ARGS.admin_retry_failed_jobs>;
      const result = await adminOpsActions.retryFailedJobs(userId, input);
      const skipped = result.skipped.length ? ` ${result.skipped.length} job(s) were skipped because they are no longer failed.` : "";
      return { message: `${result.retried} job(s) in "${input.queue}" were sent back to the queue.${skipped}`, path: "/admin/pipeline" };
    }
    case "admin_pause_queue": {
      const input = args as unknown as z.infer<typeof WRITE_ARGS.admin_pause_queue>;
      const result = await adminOpsActions.pauseQueue(userId, input);
      return { message: result.alreadyPaused ? `Queue "${input.queue}" was already paused.` : `Queue "${input.queue}" is paused. Resume it when the cause is fixed.`, path: "/admin/pipeline" };
    }
    case "admin_resume_queue": {
      const input = args as unknown as z.infer<typeof WRITE_ARGS.admin_resume_queue>;
      const result = await adminOpsActions.resumeQueue(userId, input);
      return { message: result.wasPaused ? `Queue "${input.queue}" is running again.` : `Queue "${input.queue}" was not paused.`, path: "/admin/pipeline" };
    }
    case "admin_clean_failed_jobs": {
      const input = args as unknown as z.infer<typeof WRITE_ARGS.admin_clean_failed_jobs>;
      const result = await adminOpsActions.cleanFailedJobs(userId, input);
      return { message: `${result.removed} failed job(s) older than ${input.olderThanHours}h were deleted from "${input.queue}".`, path: "/admin/pipeline" };
    }
    case "admin_trigger_backlog": {
      const input = args as unknown as z.infer<typeof WRITE_ARGS.admin_trigger_backlog>;
      const result = await adminOpsActions.triggerBacklog(userId, input.pipeline);
      return { message: result.status === "running" ? "A backlog run is already in progress." : `The ${input.pipeline.replace("_", " ")} backlog run is ${result.status}.`, path: "/admin/pipeline" };
    }
    case "admin_retry_ai_run": {
      const input = args as unknown as z.infer<typeof WRITE_ARGS.admin_retry_ai_run>;
      await adminOpsActions.retryAiRun(userId, input.runId);
      return { message: "The AI run is queued again.", path: "/admin/ai-jobs" };
    }
    case "admin_cancel_ai_run": {
      const input = args as unknown as z.infer<typeof WRITE_ARGS.admin_cancel_ai_run>;
      await adminOpsActions.cancelAiRun(userId, input.runId);
      return { message: "The AI run is cancelled.", path: "/admin/ai-jobs" };
    }
    case "admin_set_account_status": {
      const input = args as unknown as z.infer<typeof WRITE_ARGS.admin_set_account_status>;
      const result = await adminOpsActions.setAccountStatus(userId, input);
      return { message: `The account is now ${result.accountStatus}.`, path: "/admin/users" };
    }
    case "admin_revoke_sessions": {
      const input = args as unknown as z.infer<typeof WRITE_ARGS.admin_revoke_sessions>;
      const result = await adminOpsActions.revokeSessions(userId, input);
      return { message: `${result.revoked} session(s) were signed out.`, path: "/admin/users" };
    }
    case "add_bookmark": {
      const input = args as unknown as z.infer<typeof WRITE_ARGS.add_bookmark>;
      await bookmarkService.create(userId, { targetKind: input.targetKind, targetId: input.targetId, note: input.note ?? null });
      return { message: "Saved to your Library.", path: "/bookmarks" };
    }
    case "remove_bookmark": {
      await bookmarkService.delete(userId, (args as unknown as z.infer<typeof WRITE_ARGS.remove_bookmark>).bookmarkId);
      return { message: "Removed from your Library.", path: "/bookmarks" };
    }
    case "mark_all_notifications_read":
      await notificationService.markAllAsRead(userId, role);
      return { message: "All notifications are marked as read.", path: "/notifications" };
    case "create_report": {
      const input = args as unknown as z.infer<typeof WRITE_ARGS.create_report>;
      const report = await reportService.create(userId, CreateReportSchema.parse({ query: input.query, title: input.title, language: input.language, yearFrom: input.yearFrom, yearTo: input.yearTo }));
      return { message: "The report is queued. It will appear in Reports when it is ready.", path: `/reports/${report.id}` };
    }
    case "add_paper_to_project": {
      const input = args as unknown as z.infer<typeof WRITE_ARGS.add_paper_to_project>;
      await projectService.addPaperToProject(input.projectId, input.paperId, userId, input.reason ?? "Added by LumiGap Agent at the user's request");
      return { message: "The paper was added to the project.", path: `/projects/${input.projectId}` };
    }
    // Each action repeats the access check of its own API route: the agent route itself only requires a login.
    case "create_project": {
      const input = args as unknown as z.infer<typeof WRITE_ARGS.create_project>;
      await assertResearchWorkflowAccess(userId);
      const body = createProjectSchema.parse({ title: input.title, description: input.description, researchField: input.researchField, keywords: input.keywords, visibility: input.visibility });
      const project = await projectService.createProject(body as never, userId) as unknown as { _id?: string; id?: string };
      const projectId = project._id ?? project.id;
      return { message: "The project was created.", path: projectId ? `/projects/${projectId}` : "/projects" };
    }
    case "update_project": {
      const { projectId, ...changes } = args as unknown as z.infer<typeof WRITE_ARGS.update_project>;
      await assertResearchWorkflowAccess(userId);
      await projectService.updateProject(projectId, updateProjectSchema.parse(changes) as never, userId);
      return { message: "The project was updated.", path: `/projects/${projectId}` };
    }
    case "analyze_research_gaps": {
      const input = args as unknown as z.infer<typeof WRITE_ARGS.analyze_research_gaps>;
      await assertResearchWorkflowAccess(userId);
      await gapsService.enqueue(userId, AnalyzeGapSchema.parse({ topic: input.topic, yearFrom: input.yearFrom, yearTo: input.yearTo, projectId: input.projectId }));
      return { message: "The gap analysis is queued. Results appear in Research Gaps when it finishes.", path: input.projectId ? `/projects/${input.projectId}` : "/research-gaps" };
    }
    case "join_community": {
      const input = args as unknown as z.infer<typeof WRITE_ARGS.join_community>;
      if (!hasPermission(role as UserRole, "community:join")) throw AppError.forbidden("You do not have permission to join communities");
      const result = await communityService.join(input.communityId, userId) as unknown as { status?: string; membership?: { status?: string } } | undefined;
      const pending = String(result?.membership?.status ?? result?.status ?? "").toUpperCase() === "PENDING";
      return { message: pending ? "Your request to join was sent to the community moderators." : "You joined the community.", path: "/communities" };
    }
    case "create_forum_post": {
      const input = args as unknown as z.infer<typeof WRITE_ARGS.create_forum_post>;
      if (!hasPermission(role as UserRole, "forum:write")) throw AppError.forbidden("You do not have permission to post in the forum");
      const post = await forumService.createPost({ type: input.type, title: input.title, content: input.content, communityId: input.categoryId, tags: input.tags, linkedPaperId: input.linkedPaperId, references: [] }, userId) as unknown as { _id?: string; id?: string };
      const postId = post._id ?? post.id;
      return { message: "Your post is published.", path: postId ? `/forum/${postId}` : "/forum" };
    }
    case "comment_on_forum_post": {
      const input = args as unknown as z.infer<typeof WRITE_ARGS.comment_on_forum_post>;
      await forumService.addComment(input.postId, { content: input.content, references: [] }, userId, role as UserRole);
      return { message: "Your reply is posted.", path: `/forum/${input.postId}` };
    }
  }
}
