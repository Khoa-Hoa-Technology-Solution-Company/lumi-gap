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
import { adminOpsService } from "../admin-ops/admin-ops.service.js";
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
const ADMIN_TOOLS: Tool[] = [
  { name: "admin_platform_overview", description: "ADMIN ONLY. Live platform snapshot: users, 24h activity vs previous 24h, projects, AI operations, corpus coverage, queues needing attention and dependency health (DB, Redis, workers, AI and embedding providers).", parameters: { type: "object", properties: {} } },
  { name: "admin_early_warnings", description: "ADMIN ONLY. Current early-warning alerts from deterministic rules (critical / warning / info) with the measured value and the admin page to open.", parameters: { type: "object", properties: {} } },
  { name: "admin_recent_failures", description: "ADMIN ONLY. Most recent failed AI runs, reports and gap analyses with redacted error messages, to diagnose causes.", parameters: { type: "object", properties: { limit: { type: "number", description: "1-30, default 15" } } } },
  { name: "admin_activity_trend", description: "ADMIN ONLY. Daily sign-ups, active users, AI runs, AI failures and content reports for the last N days (default 7, max 30).", parameters: { type: "object", properties: { days: { type: "number" } } } },
];
const ADMIN_TOOL_NAMES = new Set(ADMIN_TOOLS.map((tool) => tool.name));

export const AGENT_TOOLS: readonly Tool[] = [...READ_TOOLS, ...WRITE_TOOLS];
const ADMIN_AGENT_TOOLS: readonly Tool[] = [...AGENT_TOOLS, ...ADMIN_TOOLS];
export const isAgentAdmin = (role: string) => role === "admin";
/** The tools offered to the model for this caller: admins also get the operations tools. */
export function agentToolsFor(role: string): readonly Tool[] {
  return isAgentAdmin(role) ? ADMIN_AGENT_TOOLS : AGENT_TOOLS;
}
export const WRITE_TOOL_NAMES = new Set(WRITE_TOOLS.map((tool) => tool.name));

const id = z.string().trim().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/, "Invalid id");
const year = z.coerce.number().int().min(1900).max(2100).optional();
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

function navigationFor(args: Record<string, unknown>): AgentNavigationLink | { error: string } {
  const page = str(args.page) ?? "";
  const label = (str(args.label) ?? "").slice(0, 60);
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
      const link = navigationFor(args);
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
  }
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
  const args = WRITE_ARGS[toolName as WriteToolName].parse(rawArgs) as Record<string, never>;
  switch (toolName as WriteToolName) {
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
