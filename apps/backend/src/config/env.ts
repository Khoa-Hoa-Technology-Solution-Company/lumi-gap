import { backendRoot } from "./load-env.js";
import { resolve } from "node:path";
import { z } from "zod";
import { resolveMailEnvironment } from "./mail-environment.js";

const optionalEnvString = z.preprocess((value) => (value === "" ? undefined : value), z.string().optional());
const optionalEnvEmail = z.preprocess((value) => (value === "" ? undefined : value), z.string().email().optional());
const optionalEnvUrl = z.preprocess((value) => (value === "" ? undefined : value), z.string().url().optional());
const optionalPostgresUri = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.string().url("DATABASE_URL must be a valid URL; use alphanumeric passwords for local setup").refine(
    (value) => value.startsWith("postgresql://") || value.startsWith("postgres://"),
    "DATABASE_URL must be a PostgreSQL connection URL",
  ).optional(),
);

/** A redirect target for the mobile app: a custom scheme or https, nothing that can smuggle data. */
export function isMobileOAuthRedirectUri(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  const scheme = url.protocol.slice(0, -1);
  if (scheme === "http" || scheme === "javascript" || scheme === "data" || scheme === "file") return false;
  if (scheme !== "https" && !/^[a-z][a-z0-9+.-]*$/.test(scheme)) return false;
  return !url.username && !url.password && !url.search && !url.hash;
}

export const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
  CORS_ORIGIN: z.string().default("http://localhost:3000,http://localhost:5173"),
  // Canonical public web origin for security email links (verification, password reset, welcome).
  // Falls back to the first CORS_ORIGIN entry when unset. Never derived from Host headers.
  PUBLIC_WEB_ORIGIN: optionalEnvUrl,

  DATABASE_URL: optionalPostgresUri,
  PERSISTENCE_PROVIDER: z.literal("postgresql").default("postgresql"),
  MIGRATION_BATCH_SIZE: z.coerce.number().int().min(10).max(5000).default(500),

  REDIS_URL: z.string().url().or(z.string().startsWith("redis")),
  MANUSCRIPT_COMPILER_URL: optionalEnvUrl,
  MANUSCRIPT_COMPILER_2025_URL: optionalEnvUrl,

  // Binary storage. local keeps the existing development behavior; r2 stores
  // PDFs/images in Cloudflare R2 via the S3-compatible API; cloudinary stores
  // profile media and PDF/document artifacts in Cloudinary.
  STORAGE_PROVIDER: z.enum(["local", "r2", "cloudinary"]).default("local"),
  AFFILIATION_EVIDENCE_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  ACADEMIC_VERIFICATION_EVIDENCE_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  ACADEMIC_EMAIL_OTP_TTL_MINUTES: z.coerce.number().int().min(2).max(30).default(10),
  ACADEMIC_EMAIL_OTP_MAX_ATTEMPTS: z.coerce.number().int().min(3).max(10).default(5),
  ACADEMIC_EMAIL_RESEND_COOLDOWN_SECONDS: z.coerce.number().int().min(30).max(300).default(60),
  ACADEMIC_RELATIONSHIP_REQUEST_LIMIT: z.coerce.number().int().min(1).max(100).default(10),
  ACADEMIC_RELATIONSHIP_COOLDOWN_HOURS: z.coerce.number().int().min(1).max(720).default(168),
  ACADEMIC_RELATIONSHIP_REQUEST_EXPIRY_DAYS: z.coerce.number().int().min(1).max(90).default(14),
  MAX_ACTIVE_MENTORS_PER_PROJECT: z.coerce.number().int().min(1).max(10).default(1),
  MAX_PENDING_MENTOR_REQUESTS_PER_PROJECT: z.coerce.number().int().min(1).max(20).default(5),
  R2_ENDPOINT: optionalEnvUrl,
  R2_ACCESS_KEY_ID: optionalEnvString,
  R2_SECRET_ACCESS_KEY: optionalEnvString,
  R2_BUCKET: optionalEnvString,
  R2_PRIVATE_BUCKET: optionalEnvString,
  R2_PUBLIC_URL: optionalEnvUrl,
  R2_SIGNED_URL_TTL_SECONDS: z.coerce.number().int().positive().default(300),
  CLOUDINARY_CLOUD_NAME: optionalEnvString,
  CLOUDINARY_API_KEY: optionalEnvString,
  CLOUDINARY_API_SECRET: optionalEnvString,

  // RS256 access tokens. Private keys are never committed; local development
  // uses ignored PEM files under apps/backend/.keys.
  JWT_ALGORITHM: z.literal("RS256").default("RS256"),
  JWT_PRIVATE_KEY_PATH: z.string().default(".keys/jwt-private.pem").transform((value) => resolve(backendRoot, value)),
  JWT_PUBLIC_KEY_PATH: z.string().default(".keys/jwt-public.pem").transform((value) => resolve(backendRoot, value)),
  JWT_ISSUER: z.string().min(1).default("lumigap-api"),
  JWT_AUDIENCE: z.string().min(1).default("lumigap-web"),
  // Deprecated HMAC secrets remain optional during the migration window. They
  // are not used to sign or verify access/refresh tokens.
  JWT_ACCESS_SECRET: optionalEnvString,
  JWT_REFRESH_SECRET: optionalEnvString,
  JWT_ACCESS_TTL: z.string().default("15m"),
  JWT_REFRESH_TTL: z.string().default("7d"),

  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GOOGLE_CALLBACK_URL: z.string().default("http://localhost:4000/api/v1/auth/google/callback"),
  // Firebase Cloud Messaging (push to the Flutter app): the service-account JSON key,
  // base64-encoded. Unset → FCM pushes are skipped (in-app notifications still work).
  FCM_SERVICE_ACCOUNT_JSON_BASE64: optionalEnvString,
  // Where Google sign-in may hand a one-time code back to the mobile app (exact match).
  // Custom-scheme (lumigap://...) or https URLs, no credentials, query or fragment.
  MOBILE_OAUTH_REDIRECT_URIS: z
    .string()
    .default("lumigap://auth/callback")
    .transform((value) => value.split(",").map((entry) => entry.trim()).filter(Boolean))
    .pipe(z.array(z.string().refine(isMobileOAuthRedirectUri, "MOBILE_OAUTH_REDIRECT_URIS entries must be custom-scheme or https URLs without credentials, query or fragment")).min(1)),

  ORCID_CLIENT_ID: optionalEnvString,
  ORCID_CLIENT_SECRET: optionalEnvString,
  ORCID_BASE_URL: z.preprocess(value => value === "" ? undefined : typeof value === "string" ? value.replace(/\/$/, "") : value, z.enum(["https://orcid.org", "https://sandbox.orcid.org"]).default("https://sandbox.orcid.org")),
  ORCID_REDIRECT_URI: z.string().url().default("http://localhost:8080/integrations/orcid/callback").refine(value => {
    const url = new URL(value);
    return !url.username && !url.password && !url.search && !url.hash && url.pathname === "/integrations/orcid/callback"
      && (url.protocol === "https:" || url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname));
  }, "ORCID redirect must use HTTPS (or localhost HTTP) and /integrations/orcid/callback"),

  GITHUB_CLIENT_ID: optionalEnvString,
  GITHUB_CLIENT_SECRET: optionalEnvString,
  GITHUB_APP_SLUG: z.preprocess(value => value === "" ? undefined : value, z.string().regex(/^[a-z0-9][a-z0-9-]{0,99}$/).optional()),
  GITHUB_CALLBACK_URL: z.string().url().default("http://localhost:8080/integrations/github/callback").refine(value => {
    const url = new URL(value);
    return !url.username && !url.password && !url.search && !url.hash && url.pathname === "/integrations/github/callback"
      && (url.protocol === "https:" || url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname));
  }, "GitHub callback must use HTTPS (or localhost HTTP) and /integrations/github/callback"),
  GITHUB_CONNECTION_ENCRYPTION_KEY: z.preprocess(value => value === "" ? undefined : value, z.string().min(32).optional()),

  // Transactional email for security-sensitive verification messages. "log" is
  // an explicit local-development transport and is forbidden in production.
  EMAIL_DELIVERY_MODE: z.preprocess(
    value => typeof value === "string" && value.trim() === "" ? undefined : value,
    z.enum(["disabled", "log", "smtp"]).default("disabled"),
  ),
  SMTP_HOST: optionalEnvString,
  SMTP_PORT: z.coerce.number().int().positive().max(65535).default(587),
  SMTP_SECURE: z.enum(["true", "false"]).default("false").transform((value) => value === "true"),
  SMTP_USER: optionalEnvString,
  SMTP_PASS: optionalEnvString,
  SMTP_FROM: optionalEnvEmail,
  BREVO_SMTP_LOGIN: optionalEnvString,
  BREVO_SMTP_KEY: optionalEnvString,
  MAIL_FROM: optionalEnvEmail,
  MAIL_FROM_NAME: z.preprocess(value => value === "" ? undefined : value,
    z.string().trim().min(1).max(200).regex(/^[^\r\n]*$/, "MAIL_FROM_NAME must be a single line").default("LumiGap")),
  MAIL_REPLY_TO: optionalEnvEmail,
  EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS: z.coerce.number().int().min(10).max(600).default(60),
  EMAIL_VERIFICATION_RESEND_MAX_PER_HOUR: z.coerce.number().int().min(1).max(30).default(5),
  EMAIL_VERIFICATION_RESEND_MAX_PER_DAY: z.coerce.number().int().min(1).max(100).default(10),
  ACADEMIC_EMAIL_OTP_SECRET: z.preprocess(
    (value) => value === "" ? undefined : value,
    z.string().min(32).optional(),
  ),

  GEMINI_API_KEY: z.string().min(1, "GEMINI_API_KEY is required"),
  // Admin → API Keys pool: "failover" uses the top-priority ready key and keeps the rest as backups; "spread" takes
  // turns over the ready keys and moves past a key that hit a per-minute limit. Use "spread" only with keys from
  // projects that have billing: spreading one workload over free-tier projects to get more quota breaks the terms.
  API_KEY_POOL_STRATEGY: z.enum(["failover", "spread"]).default("failover"),
  // Parallel embedding requests per worker process (each request is one text). Raise it with more paid keys.
  GEMINI_EMBED_CONCURRENCY: z.coerce.number().int().min(1).max(128).default(3),
  GEMINI_BASE_URL: z.string().url().default("https://generativelanguage.googleapis.com"),
  AI_CONNECTION_ENCRYPTION_KEY: z.preprocess((value) => value === "" ? undefined : value, z.string().min(32).optional()),
  AI_ALLOWED_BASE_URLS: z.string().default(""),
  AI_ALLOW_LOCAL_ENDPOINTS: z.enum(["true", "false"]).default("false").transform((value) => value === "true"),
  // How long a personal/platform AI connection may take to answer a generation request. Reasoning models writing
  // several thousand tokens (research gaps, reports) often need more than a minute.
  AI_PROVIDER_TIMEOUT_MS: z.coerce.number().int().min(10_000).max(600_000).default(180_000),
  AI_LOCALHOST_HOST: z.string().regex(/^(?:[a-zA-Z0-9.-]+)?$/, "AI_LOCALHOST_HOST must be a hostname without a port or path").default(""),
  // Keep generative models configurable as provider availability changes.
  // Embeddings use their own model; changing these preserves existing vectors.
  GEMINI_MODEL_FAST: z.string().default("gemini-3.1-flash-lite"),
  GEMINI_MODEL_DEEP: z.string().default("gemini-3.1-flash-lite"),
  GEMINI_MODEL_FALLBACK: optionalEnvString,
  GEMINI_EMBEDDING_MODEL: z.string().default("gemini-embedding-2"),
  /** Image model for the illustrations of scheduled community posts (Gemini image output through generateContent). */
  GEMINI_IMAGE_MODEL: z.string().min(1).default("gemini-2.5-flash-image"),
  /** Image model used when the AI connection (agent, platform or personal) is OpenAI-compatible. */
  AI_IMAGE_MODEL: z.string().min(1).default("gpt-image-1"),
  GEMINI_EMBEDDING_VERSION: z.string().min(1).default("1"),
  GEMINI_EMBEDDING_DIMENSIONS: z.coerce.number().int().positive().default(768),

  // Project Chat — only the project chatbot uses this pluggable provider for now.
  LLM_PROVIDER: z.enum(["gemini", "ollama"]).default("gemini"),
  OLLAMA_BASE_URL: z.string().url().default("http://localhost:11434"),
  OLLAMA_MODEL: z.string().default("llama3.1"),
  // On-demand Paper Detail translation. Defaults to gemini (using GEMINI_API_KEY).
  TRANSLATION_PROVIDER: z.enum(["disabled", "libretranslate", "gemini"]).default("gemini"),
  LIBRETRANSLATE_URL: z.string().url().default("http://localhost:5000"),
  LIBRETRANSLATE_API_KEY: optionalEnvString,
  // Internal AI Reviewer service (Python FastAPI)
  AI_REVIEWER_URL: z.string().url().default("http://localhost:8001"),
  INTERNAL_SERVICE_KEY: z.string().min(32, "INTERNAL_SERVICE_KEY must contain at least 32 characters"),
  // PayOS Payment Integration
  PAYOS_CLIENT_ID: optionalEnvString,
  PAYOS_API_KEY: optionalEnvString,
  PAYOS_CHECKSUM_KEY: optionalEnvString,
  CREDIT_PRICE_VND: z.coerce.number().int().positive().default(100),
  MIN_TOPUP_VND: z.coerce.number().int().positive().default(10000),
  // Minutes a PayOS payment link stays payable; pending orders past it are reconciled and expired.
  PAYOS_ORDER_TTL_MINUTES: z.coerce.number().int().min(5).max(1440).default(15),
  TRANSLATION_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(15000),
  TRANSLATION_MAX_PER_HOUR: z.coerce.number().int().positive().default(30),
  CHAT_MAX_PER_HOUR: z.coerce.number().int().positive().default(40),
  TEAM_CHAT_MAX_PER_MINUTE: z.coerce.number().int().positive().default(20),
  CHAT_CONTEXT_PAPERS: z.coerce.number().int().min(1).max(50).default(12),
  CHAT_HISTORY_TURNS: z.coerce.number().int().min(0).max(20).default(6),
  CHAT_MAX_PROMPT_CHARS: z.coerce.number().int().positive().default(12000),
  CHAT_CACHE_TTL_SECONDS: z.coerce.number().int().positive().default(604800),
  CHAT_ABSTRACT_MAX_CHARS: z.coerce.number().int().positive().default(800),

  // Forum Trust & Safety policy knobs. Defaults are development-safe values;
  // production values must be confirmed by FPT/policy owners before launch.
  FORUM_APPEAL_SUBMISSION_WINDOW_DAYS: z.coerce.number().int().min(1).max(365).default(14),
  FORUM_MODERATION_CLAIM_LEASE_MINUTES: z.coerce.number().int().min(1).max(1440).default(30),
  FORUM_MODERATION_EVIDENCE_RETENTION_DAYS: z.coerce.number().int().min(1).max(36500).default(365),
  FORUM_AUDIT_METADATA_RETENTION_DAYS: z.coerce.number().int().min(1).max(36500).default(3650),
  FORUM_MAX_PINNED_THREADS_PER_COMMUNITY: z.coerce.number().int().min(1).max(100).default(10),
  FORUM_COPYRIGHT_EMAIL_VERIFICATION_MINUTES: z.coerce.number().int().min(5).max(1440).default(60),
  FORUM_RATE_LIMIT_UNVERIFIED: z.coerce.number().int().min(1).max(1000).default(10),
  FORUM_RATE_LIMIT_VERIFIED: z.coerce.number().int().min(1).max(5000).default(60),
  FORUM_COPYRIGHT_PUBLIC_RATE_LIMIT: z.coerce.number().int().min(1).max(100).default(3),
  FORUM_AUTO_HIDE_REPORT_THRESHOLD: z.coerce.number().int().min(2).max(100).default(3),
  FORUM_AUTO_HIDE_MIN_ACCOUNT_AGE_HOURS: z.coerce.number().int().min(0).max(8760).default(24),
  FORUM_NEW_ACCOUNT_MAX_LINKS: z.coerce.number().int().min(0).max(100).default(2),
  FORUM_DUPLICATE_WINDOW_MINUTES: z.coerce.number().int().min(1).max(10080).default(60),
  FORUM_ALLOW_SOLE_ADMIN_APPEAL_REVIEW: z.enum(["true", "false"]).default("false").transform((value) => value === "true"),

  OPENALEX_MAILTO: optionalEnvEmail,
  // The normal application can read the existing corpus without an OpenAlex
  // key. Treat an empty Compose/.env value as absent; the scale-campaign start
  // endpoint performs the explicit key-required check before a provider call.
  OPENALEX_API_KEY: optionalEnvString,
  SEMANTIC_SCHOLAR_API_KEY: z.string().optional(),
  CROSSREF_MAILTO: optionalEnvEmail,

  SYNC_CRON: z.string().default("0 2 * * *"),
  // OpenAlex Works list requests currently allow at most 100 results/page.
  // Keep this bound in configuration as well as the provider adapter.
  SYNC_BATCH_SIZE: z.coerce.number().int().min(1).max(100).default(100),
  SYNC_MAX_PAGES_PER_RUN: z.coerce.number().int().positive().default(30),
  // Store the full provider JSON (rawMetadata) on each source record. It is HEAVY
  // (50-300 KB/paper) and read by nothing — default OFF to protect Atlas M0 (512 MB).
  SYNC_STORE_RAW_METADATA: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  // Million-scale campaign worker. These values are intentionally conservative;
  // a campaign must be explicitly planned and started by an admin.
  OPENALEX_INGEST_LEASE_SECONDS: z.coerce.number().int().min(30).max(3600).default(180),
  OPENALEX_INGEST_CONCURRENCY: z.coerce.number().int().min(1).max(8).default(2),

  // Phase B — embedding worker.
  EMBED_CRON: z.string().default("0 3 * * *"),
  EMBED_BATCH_SIZE: z.coerce.number().int().positive().default(100),
  EMBED_MAX_PAPERS_PER_RUN: z.coerce.number().int().positive().default(3000),
  // A run that used its whole paper budget queues the next one at once, and a run that failed for good is retried
  // after EMBED_RETRY_MINUTES, so the backlog drains without waiting for the daily EMBED_CRON or a manual trigger.
  EMBED_CONTINUOUS: z.enum(["true", "false"]).default("true").transform((value) => value === "true"),
  EMBED_RETRY_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),

  // F2 — structured paper knowledge extraction. Runs offline in a worker so
  // user-facing search/chat/report requests never wait on one-call-per-paper LLM work.
  // The cron is a safety net: with PAPER_ANALYSIS_CONTINUOUS a run that used its whole budget queues the next one,
  // so the backlog drains until it is empty or the Gemini quota is used up. PAPER_ANALYSIS_CONCURRENCY papers are
  // indexed at once (per-minute 429s are retried with the provider's delay).
  PAPER_ANALYSIS_CRON: z.string().default("0 * * * *"),
  PAPER_ANALYSIS_BATCH_SIZE: z.coerce.number().int().min(1).max(500).default(25),
  PAPER_ANALYSIS_MAX_PAPERS_PER_RUN: z.coerce.number().int().positive().default(300),
  PAPER_ANALYSIS_CONCURRENCY: z.coerce.number().int().min(1).max(128).default(4),
  // BullMQ jobs the paper-analysis worker runs at once: a user's "index this paper" job runs beside the backlog run.
  PAPER_ANALYSIS_WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(8).default(2),
  // A backlog run stops starting new papers after this many minutes and queues the next run, so one long run never
  // holds the worker for hours (a full open-access PDF can need dozens of LLM calls).
  PAPER_ANALYSIS_MAX_RUN_MINUTES: z.coerce.number().int().min(1).max(240).default(20),
  PAPER_ANALYSIS_CONTINUOUS: z.enum(["true", "false"]).default("true").transform((value) => value === "true"),
  PAPER_ANALYSIS_MAX_OUTPUT_TOKENS: z.coerce.number().int().positive().default(1024),
  // Passage batches (8 passages each) of one paper sent to the LLM at the same time. Long PDFs finish sooner; the
  // number of LLM calls in flight is PAPER_ANALYSIS_CONCURRENCY x this.
  PAPER_ANALYSIS_PASSAGE_CONCURRENCY: z.coerce.number().int().min(1).max(8).default(3),
  // "abstract": scheduled backlog runs index the abstract only (no PDF download, one LLM call and one embedding batch
  // per paper). Uploaded PDFs and jobs a user starts still index the full text. "full": open-access PDFs too.
  PAPER_ANALYSIS_BACKLOG_SOURCE: z.enum(["full", "abstract"]).default("full"),
  RAG_MAX_CHUNKS: z.coerce.number().int().min(1).max(400).default(300),
  RAG_CHUNK_CHARS: z.coerce.number().int().min(500).max(4000).default(2400),
  RAG_PASSAGES_PER_PAPER: z.coerce.number().int().min(1).max(5).default(3),

  // Phase C — RAG analytical reports.
  REPORT_TOP_K: z.coerce.number().int().min(1).max(10).default(8),
  REPORT_MAX_PENDING_PER_USER: z.coerce.number().int().positive().default(2),
  REPORT_MAX_PER_HOUR: z.coerce.number().int().positive().default(10),
  REPORT_MAX_OUTPUT_TOKENS: z.coerce.number().int().positive().default(8192),

  // Phase D — Research Gaps
  GAPS_TOP_K: z.coerce.number().int().min(3).max(10).default(10),
  GAPS_MAX_PER_HOUR: z.coerce.number().int().positive().default(10),
  // v8 gap prompts return a research question and PICOC facets per gap, and reasoning models spend output tokens on
  // thinking, so 2048 truncated real runs.
  GAPS_MAX_OUTPUT_TOKENS: z.coerce.number().int().positive().default(8192),
  // MMR trade-off for the evidence pack: 1 = pure relevance (old behaviour), lower = more diverse papers.
  GAPS_EVIDENCE_MMR_LAMBDA: z.coerce.number().min(0).max(1).default(0.7),
  // Possible counter-evidence: corpus papers whose embedding is this close (cosine) to a generated gap's text, and
  // that mention both probe topics when the gap has one, are linked for review, at most GAP_COUNTER_PER_GAP per gap
  // (0 disables the search). 0.8 from `eval:gaps`: generic surveys sit at 0.81-0.83 but lack the probe words.
  GAP_COUNTER_MIN_SIMILARITY: z.coerce.number().min(0).max(1).default(0.8),
  GAP_COUNTER_PER_GAP: z.coerce.number().int().min(0).max(10).default(3),
  // OpenAlex works found with a gap's research question that mention both probe topics are ingested and linked as
  // possible counter-evidence too, at most this many per gap (0 disables).
  GAP_COUNTER_OPENALEX_PER_GAP: z.coerce.number().int().min(0).max(10).default(3),
  // Corpus coverage shown with the evidence preview: how many of the topic's top OpenAlex works the corpus holds
  // (0 disables); below GAP_COVERAGE_MIN_SHARE the user is told to add the missing works before analysing.
  GAP_COVERAGE_TOP_WORKS: z.coerce.number().int().min(0).max(50).default(25),
  GAP_COVERAGE_MIN_SHARE: z.coerce.number().min(0).max(1).default(0.5),
  // Semantic probe matching: a paper also counts for a probe topic when its embedding is at least this close (cosine)
  // to the topic's embedding, so synonyms are not missed. 0 = keyword matching only (default until calibrated with
  // `pnpm --filter backend eval:gaps`).
  GAP_PROBE_SEMANTIC_MIN_SIMILARITY: z.coerce.number().min(0).max(1).default(0),
  // Under-explored ranking signal (docs/gap-closure-protocol.md): a probe is flagged when its intersection is far below
  // what independence predicts (observed/expected <= GAP_UNDEREXPLORED_MAX_RATIO) and a one-sided Poisson test is
  // significant at GAP_UNDEREXPLORED_ALPHA / k for k probes. It ranks gaps; it does not decide that a gap is open.
  GAP_UNDEREXPLORED_MAX_RATIO: z.coerce.number().gt(0).max(1).default(0.5),
  GAP_UNDEREXPLORED_ALPHA: z.coerce.number().gt(0).lt(1).default(0.05),
  GAP_MIN_PARENT_PAPERS: z.coerce.number().int().nonnegative().default(5), // each probe topic needs this many papers before the under-explored signal can be raised
  // Legacy scarcity/trend thresholds are retained for old rows and trend context. They do not replace O/E + Poisson.
  GAP_SCARCE_ABS: z.coerce.number().int().nonnegative().default(5),
  GAP_SCARCE_PCT: z.coerce.number().min(0).max(1).default(0.02),
  // A parent topic is rising when its CAGR (last 3 complete years) is above this %; with no CAGR (zero base) a positive slope counts.
  GAP_PARENT_RISING_MIN: z.coerce.number().default(10),
  GAP_GLOBAL_EVIDENCE_ENABLED: z.enum(["true", "false"]).default("true").transform((value) => value === "true"), // count probes in OpenAlex too (best-effort)
  GAP_GLOBAL_EVIDENCE_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(15000),
  GAP_VALIDATION_QUORUM: z.coerce.number().int().min(1).default(2), // distinct experts that must agree (VALIDATE or REJECT) before a gap reaches a final status
  // Gap Closure Protocol (docs/gap-closure-protocol.md): a gap is OPEN_CERTIFIED only when the false-novelty bound
  // (epsHat for an IN_SITU calibration, epsHat + pHat for a TRANSFER one) is at most GAP_MAX_FALSE_NOVELTY; both are
  // one-sided Clopper-Pearson upper bounds at 1 - GAP_CLOSURE_DELTA.
  GAP_MAX_FALSE_NOVELTY: z.coerce.number().gt(0).max(1).default(0.2),
  GAP_CLOSURE_DELTA: z.coerce.number().gt(0).lt(0.5).default(0.05),
  GAP_CLOSURE_LOCAL_TOP_K: z.coerce.number().int().min(1).max(50).default(20), // corpus papers screened per check
  GAP_CLOSURE_OPENALEX_PER_QUERY: z.coerce.number().int().min(0).max(25).default(10), // 0 disables the OpenAlex search
  GAP_CLOSURE_MAX_QUERIES: z.coerce.number().int().min(1).max(5).default(3),
  // v2 — paper comparison (one cached LLM call; capped to bound tokens).
  COMPARE_MAX_PAPERS: z.coerce.number().int().min(2).max(4).default(4),
  COMPARE_PROMPT_VERSION: z.string().default("compare-v2"),
  COMPARE_MAX_PER_HOUR: z.coerce.number().int().positive().default(20),
  // Phase D — Function Calling
  DEEP_ANALYSIS_MAX_TURNS: z.coerce.number().int().min(1).max(10).default(5),
  DEEP_ANALYSIS_MAX_OUTPUT_TOKENS: z.coerce.number().int().positive().default(8192),

  // Cách 2 — server-side search filters. When post-vector filters (paperKind,
  // openAccess, provider, minScore) are applied to a semantic search, we pull a
  // larger candidate POOL from $vectorSearch first, then filter/sort/paginate
  // over it. Bounded on purpose: $vectorSearch is top-K by similarity, so this
  // is the honest ceiling of results for a single query.
  SEARCH_FILTER_POOL: z.coerce.number().int().min(50).max(1000).default(200),

  // Query understanding in GET /search (deterministic, no LLM): resolve the query to OpenAlex taxonomy
  // nodes / catalogue keywords, then hard-filter to the best one or boost papers that carry them.
  SEARCH_AUTO_TAGS: z.enum(["true", "false"]).default("true").transform((value) => value === "true"),
  // The best tag must reach this confidence (0..1) before it may act as a hard filter.
  SEARCH_TAG_FILTER_MIN_CONFIDENCE: z.coerce.number().min(0).max(1).default(0.85),
  // ...and own at least this many active papers, otherwise the filter would be too narrow to be useful.
  SEARCH_TAG_FILTER_MIN_PAPERS: z.coerce.number().int().min(0).max(1_000_000).default(20),
  // ...and own at most this share (0..1) of the active corpus; a broader tag narrows nothing and only boosts.
  SEARCH_TAG_FILTER_MAX_SHARE: z.coerce.number().min(0).max(1).default(0.5),
  // A filtered search returning fewer papers than this is re-run unfiltered with tag boosting instead.
  SEARCH_TAG_FALLBACK_MIN_RESULTS: z.coerce.number().int().min(0).max(500).default(10),
  // How long the in-memory taxonomy/keyword phrase dictionary is reused before it is reloaded.
  TAXONOMY_DICTIONARY_TTL_SECONDS: z.coerce.number().int().min(1).max(86_400).default(600),

  // Phase B/C — LLM re-rank of semantic search. Size of the candidate pool the
  // LLM re-scores (bounded — re-ranking refines the head of the results).
  RERANK_CANDIDATES: z.coerce.number().int().min(2).max(50).default(20),
  // Per-IP cap on rerank=true (the LLM path) — /search is public, so this
  // throttle stops an unauthenticated loop from draining the Gemini quota.
  RERANK_MAX_PER_HOUR: z.coerce.number().int().positive().default(30),
  SEMANTIC_SEARCH_MAX_PER_MINUTE: z.coerce.number().int().positive().default(60),
  // POST /trends/explain is open to anonymous users and every new scope is an uncached LLM call.
  TREND_EXPLAIN_MAX_PER_HOUR: z.coerce.number().int().positive().default(20),
  // Public trend reads (overview, topic, compare, ...) spend OpenAlex credits shared with sync; per user/IP per minute.
  TREND_READ_MAX_PER_MINUTE: z.coerce.number().int().positive().default(120),
  // Daily re-check of followed trend topics (notification worker); each run checks at most the batch size.
  TREND_FOLLOW_CRON: z.string().default("0 4 * * *"),
  TREND_FOLLOW_CHECK_BATCH: z.coerce.number().int().min(1).max(1000).default(100),
  // Re-fetches the yearly series of every IT-scope topic (notification worker) so GET /trends reads them from the
  // cache. The series are cached for 7 days: keep the interval shorter than that. About 340 OpenAlex requests a run.
  TREND_WARM_CRON: z.string().default("0 3 */3 * *"),
  // Statistical trend forecast (trend-forecast worker): weekly re-run, AI explanations for the top N topics in the
  // listed languages (0 disables them), and the minimum papers last year for a topic to be forecast.
  TREND_FORECAST_CRON: z.string().default("0 5 * * 1"),
  TREND_FORECAST_EXPLAIN_TOP: z.coerce.number().int().min(0).max(50).default(10),
  TREND_FORECAST_LANGUAGES: z
    .string()
    .default("vi,en")
    .transform((value) => [...new Set(value.split(",").map((part) => part.trim()).filter(Boolean))])
    .pipe(z.array(z.enum(["vi", "en"])).min(1)),
  TREND_FORECAST_MIN_PAPERS: z.coerce.number().int().min(10).default(100),
  // The ai-jobs worker chooses a research brief's starting papers on OpenAlex and imports them; "false" uses only the
  // topic's papers already in the corpus.
  BRIEF_SEEDS_FROM_OPENALEX: z.enum(["true", "false"]).default("true").transform((value) => value === "true"),
  // Operations monitor (notification worker): re-evaluates the admin early-warning rules on this interval and
  // notifies admins when an alert starts, escalates or (for critical ones) clears. Also records worker lost/back events.
  OPS_MONITOR_ENABLED: z.enum(["true", "false"]).default("true").transform((value) => value === "true"),
  OPS_MONITOR_INTERVAL_MS: z.coerce.number().int().min(60_000).max(3_600_000).default(300_000),
  // Daily operations digest for admins (UTC). Default 01:00 UTC = 08:00 in Vietnam.
  OPS_DIGEST_CRON: z.string().default("0 1 * * *"),
  // Community "did you mean" suggestions embed the raw query on every cache miss
  // (Gemini, shared quota), so the route is throttled per user/IP.
  COMMUNITY_SUGGEST_MAX_PER_MINUTE: z.coerce.number().int().min(1).default(20),
  // Where rate-limit counters live. "memory" is per process; "redis" is shared across backend
  // instances. Default is memory because hosted Upstash free allows only 10K commands/day and
  // every limited request costs 1-2 of them; enable redis only when running more than one instance.
  RATE_LIMIT_STORE: z.enum(["memory", "redis"]).default("memory"),
  // Minimum similarity for a semantic community match. Score = 1 - cosine_distance / 2,
  // i.e. (1 + cos) / 2, so 0.75 corresponds to a cosine of 0.5. Tune on real embeddings.
  COMMUNITY_SUGGEST_MIN_SIMILARITY: z.coerce.number().min(0).max(1).default(0.75),

  // Automatic tagging (tagging worker). Rules always run; embedding expansion adds papers whose embedding is within
  // TAG_EMBEDDING_MIN_SIMILARITY (cosine) of the centroid of the tag's rule/manual papers, once at least
  // TAG_EMBEDDING_MIN_SEED of those have an embedding, at most TAG_EMBEDDING_MAX_PAPERS per tag per run.
  TAGGING_CRON: z.string().default("15 3 * * *"),
  TAG_EMBEDDING_ENABLED: z.enum(["true", "false"]).default("true").transform((value) => value === "true"),
  TAG_EMBEDDING_MIN_SEED: z.coerce.number().int().min(1).default(10),
  TAG_EMBEDDING_MIN_SIMILARITY: z.coerce.number().min(0).max(1).default(0.82),
  TAG_EMBEDDING_MAX_PAPERS: z.coerce.number().int().min(1).default(300),

  // Suggested tags (tagging worker, after each nightly run and on demand). Candidates are taxonomy topics, subfields and
  // keywords inside the OpenAlex fields listed in TAG_SUGGEST_FIELD_IDS (comma-separated short ids; 17 = Computer
  // Science) with at least TAG_SUGGEST_MIN_PAPERS active papers. At most TAG_SUGGEST_MAX stay pending at once.
  TAG_SUGGEST_FIELD_IDS: z.string().trim().regex(/^\d+(\s*,\s*\d+)*$/, "Comma-separated OpenAlex field ids, e.g. 17").default("17")
    .transform((value) => [...new Set(value.split(",").map((id) => id.trim()))]),
  TAG_SUGGEST_MIN_PAPERS: z.coerce.number().int().min(1).default(30),
  TAG_SUGGEST_MAX: z.coerce.number().int().min(1).max(200).default(20),

  // Daily topic watches (sync worker, on SYNC_CRON). One run imports at most TOPIC_WATCH_DAILY_MAX_PAPERS new papers
  // (never more than EMBED_MAX_PAPERS_PER_RUN, or the embedding backlog would only grow) and reads at most
  // SYNC_MAX_PAGES_PER_RUN pages, both shared across the enabled watches. A tracking window starts
  // TOPIC_WATCH_OVERLAP_DAYS before the last completed one, because OpenAlex often lists a work days after its date.
  TOPIC_WATCH_DAILY_MAX_PAPERS: z.coerce.number().int().min(1).default(2000),
  TOPIC_WATCH_OVERLAP_DAYS: z.coerce.number().int().min(0).default(7),
  TOPIC_WATCH_DEFAULT_BACKLOG_PAPERS: z.coerce.number().int().min(0).default(1000),

  // Automatic conference discovery (sync worker). Reads the MIT-licensed ccf-deadlines dataset on this cron and
  // upserts open calls for papers; rows an admin added or edited are never overwritten.
  CONFERENCE_DISCOVERY_URL: z.string().url().default("https://ccfddl.com/conference/allconf.yml"),
  CONFERENCE_DISCOVERY_CRON: z.string().default("30 2 * * *"),
  CONFERENCE_DISCOVERY_KEEP_CLOSED_DAYS: z.coerce.number().int().min(0).max(365).default(60),

  // On-demand topic backfill (topic-backfill worker). A run imports at most TOPIC_BACKFILL_DEFAULT_NEW_PAPERS papers the
  // corpus is missing (admins may ask for up to TOPIC_BACKFILL_MAX_NEW_PAPERS), reading at most TOPIC_BACKFILL_MAX_PAGES
  // OpenAlex pages. Below TOPIC_BACKFILL_THIN_MAX_PAPERS local papers, search offers signed-in users a backfill, limited
  // per user/hour, by a cooldown per target and by a daily cap on papers imported from search across all users.
  TOPIC_BACKFILL_SEARCH_ENABLED: z.enum(["true", "false"]).default("true").transform((value) => value === "true"),
  TOPIC_BACKFILL_THIN_MAX_PAPERS: z.coerce.number().int().min(1).default(30),
  TOPIC_BACKFILL_DEFAULT_NEW_PAPERS: z.coerce.number().int().min(1).max(1000).default(100),
  TOPIC_BACKFILL_MAX_NEW_PAPERS: z.coerce.number().int().min(1).max(5000).default(1000),
  TOPIC_BACKFILL_MAX_PAGES: z.coerce.number().int().min(1).max(100).default(10),
  TOPIC_BACKFILL_USER_MAX_PER_HOUR: z.coerce.number().int().positive().default(5),
  TOPIC_BACKFILL_COOLDOWN_HOURS: z.coerce.number().int().min(0).default(24),
  TOPIC_BACKFILL_DAILY_MAX_PAPERS: z.coerce.number().int().min(1).default(2000),
  // Largest random sample an admin may plan from one tag in a single campaign.
  TAG_CAMPAIGN_MAX_WORKS: z.coerce.number().int().min(1).default(20000),

  // Quality & Feedback — per-user/hour cap on the on-demand LLM-judge (a generate call).
  QUALITY_EVAL_MAX_PER_HOUR: z.coerce.number().int().positive().default(20),

  // Research directions — per-user/hour cap on the on-demand "suggest directions" LLM call.
  DIRECTIONS_MAX_PER_HOUR: z.coerce.number().int().positive().default(20),

  // DEV ONLY: when "true", the /api/v1/admin/sync endpoints skip auth so the
  // team can demo before an admin user is seeded. Never enable in production.
  // (Plain z.coerce.boolean() is unsafe — "false" would coerce to true — so we
  //  parse an explicit "true"/"false" string instead.)
  // Admin sync by free search text (POST /admin/sync). Off by default: imports should be planned from the catalogue
  // (topic backfill, tag campaign, topic watch). Turn on only to debug the OpenAlex client.
  SYNC_FREE_TEXT_ENABLED: z.enum(["true", "false"]).default("false").transform((value) => value === "true"),
  SYNC_ADMIN_BYPASS: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),

  INITIAL_USER_CREDITS: z.coerce.number().int().nonnegative().default(1000),
}).transform(resolveMailEnvironment).superRefine((value, ctx) => {
  if (!value.DATABASE_URL) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["DATABASE_URL"],
      message: "DATABASE_URL is required for the PostgreSQL runtime",
    });
  }
  if (value.NODE_ENV !== "test" && value.PERSISTENCE_PROVIDER !== "postgresql") {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["PERSISTENCE_PROVIDER"],
      message: "Only PostgreSQL is allowed for the application runtime",
    });
  }

  if (value.STORAGE_PROVIDER === "r2") {
    for (const key of ["R2_ENDPOINT", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"] as const) {
      if (!value[key]) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message: `${key} is required when STORAGE_PROVIDER=r2`,
        });
      }
    }
  }
  if (value.STORAGE_PROVIDER === "cloudinary") {
    for (const key of ["CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET"] as const) {
      if (!value[key]) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message: `${key} is required when STORAGE_PROVIDER=cloudinary`,
        });
      }
    }
  }

  if (value.EMAIL_DELIVERY_MODE === "smtp") {
    if (value.BREVO_SMTP_LOGIN || value.BREVO_SMTP_KEY) {
      for (const key of ["BREVO_SMTP_LOGIN", "BREVO_SMTP_KEY"] as const) {
        if (!value[key]) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [key], message: "Both Brevo SMTP credentials are required" });
      }
      if (value.SMTP_HOST !== "smtp-relay.brevo.com") {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["SMTP_HOST"], message: "Brevo SMTP credentials require SMTP_HOST=smtp-relay.brevo.com" });
      }
    }
    for (const key of ["SMTP_HOST", "SMTP_USER", "SMTP_PASS", "SMTP_FROM"] as const) {
      if (!value[key]) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message: `${key} is required when EMAIL_DELIVERY_MODE=smtp`,
        });
      }
    }
  }

  if (value.NODE_ENV === "production") {
    for (const [key, rawValue] of Object.entries(value)) {
      if (typeof rawValue === "string" && /^<[^>]+>$/.test(rawValue.trim())) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message: `${key} still contains a template placeholder`,
        });
      }
    }
    if (value.SYNC_ADMIN_BYPASS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["SYNC_ADMIN_BYPASS"],
        message: "SYNC_ADMIN_BYPASS must be false in production",
      });
    }
    if (value.EMAIL_DELIVERY_MODE === "log") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["EMAIL_DELIVERY_MODE"],
        message: "EMAIL_DELIVERY_MODE=log is forbidden in production",
      });
    }
  }
});

const rawEnv = { ...process.env };

// Inject mock defaults under Vitest ONLY to avoid process.exit(1) on missing secrets.
// SECURITY: gated on VITEST (which Vitest sets automatically), NOT on NODE_ENV — a
// production deploy mis-set to NODE_ENV=test must NOT silently boot with the hardcoded
// mock JWT secrets (which are committed to this PUBLIC repo) and let anyone forge tokens.
if (rawEnv.VITEST === "true") {
  rawEnv.NODE_ENV = "test";
  rawEnv.PERSISTENCE_PROVIDER = "postgresql";
  rawEnv.REDIS_URL = rawEnv.REDIS_URL || "redis://localhost:6379";
  rawEnv.DATABASE_URL = rawEnv.DATABASE_URL || "postgresql://test:test@localhost:5432/test";
  rawEnv.STORAGE_PROVIDER = "local";
  rawEnv.GEMINI_API_KEY = rawEnv.GEMINI_API_KEY || "mock-gemini-key";
  rawEnv.INTERNAL_SERVICE_KEY = rawEnv.INTERNAL_SERVICE_KEY || "mock-internal-service-key-32-characters";
}

const parsed = EnvSchema.safeParse(rawEnv);
if (!parsed.success) {
  // Print a loud banner so the user does not miss this in the terminal.
  // We don't throw — a stack trace is noise for config problems, and a
  // boxed banner is easier to spot than a one-line Pino log.
  console.error("");
  console.error("  ┌──────────────────────────────────────────────────────────┐");
  console.error("  │  ❌  Cannot start backend — invalid .env                 │");
  console.error("  │                                                          │");
  for (const issue of parsed.error.issues) {
    const msg = `     - ${issue.path.join(".")}: ${issue.message}`;
    console.error(`  │${msg.padEnd(58)}│`);
  }
  console.error("  │                                                          │");
  console.error("  │  Fix root .env then re-run pnpm dev:backend              │");
  console.error("  └──────────────────────────────────────────────────────────┘");
  console.error("");
  process.exit(1);
}

export const env = parsed.data;
export type Env = z.infer<typeof EnvSchema>;
