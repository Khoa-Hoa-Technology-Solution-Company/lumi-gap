/**
 * OpenAPI 3.0 spec for the Publication Trend API. Served as interactive,
 * testable docs at GET /api-docs (Swagger UI). Hand-maintained for now;
 * keep it in sync when adding/changing endpoints.
 */
export const openapiSpec = {
  openapi: "3.0.3",
  info: {
    title: "LumiGap API",
    version: "0.2.0",
    description:
      "AI-assisted academic research collaboration and publication trend system. " +
      "Every response uses the envelope " +
      "`{ success, data, meta? }` or `{ success: false, error }`.",
  },
  servers: [{ url: "http://localhost:4000", description: "Local dev" }],
  tags: [
    { name: "Health" },
    { name: "Home" },
    { name: "Auth" },
    { name: "Papers" },
    { name: "Search" },
    { name: "Trends" },
    { name: "Reports" },
    { name: "Bookmarks" },
    { name: "Notifications" },
    { name: "Credits" },
    { name: "Academic profiles" },
    { name: "Research workflow" },
    { name: "Literature" },
    { name: "Peer review" },
    { name: "Agent" },
    { name: "Admin" },
  ],
  components: {
    securitySchemes: {
      bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
    },
    schemas: {
      CommunityPostScheduleInput: {
        type: "object",
        required: ["name", "categoryId", "times", "daysOfWeek", "timezone", "topics", "useLumigap", "rssFeeds", "generateImage", "language", "enabled"],
        properties: {
          name: { type: "string", minLength: 3, maxLength: 120 },
          categoryId: { type: "string", format: "uuid", description: "Active forum category" },
          researchCommunityId: { type: "string", format: "uuid", nullable: true },
          times: { type: "array", minItems: 1, maxItems: 12, items: { type: "string", pattern: "^([01]\\d|2[0-3]):([0-5]\\d)$" } },
          daysOfWeek: { type: "array", maxItems: 7, items: { type: "integer", minimum: 0, maximum: 6 }, description: "0 = Sunday; empty = every day" },
          timezone: { type: "string", maxLength: 64, example: "Asia/Ho_Chi_Minh" },
          topics: { type: "array", maxItems: 10, items: { type: "string", minLength: 2, maxLength: 80 } },
          useLumigap: { type: "boolean" },
          rssFeeds: { type: "array", maxItems: 10, items: { type: "string", format: "uri", maxLength: 500, description: "HTTPS only, no credentials" } },
          generateImage: { type: "boolean" },
          imageModel: { type: "string", maxLength: 120, nullable: true, example: "gpt-image-1" },
          language: { type: "string", enum: ["vi", "en"] },
          instructions: { type: "string", maxLength: 1000, nullable: true },
          enabled: { type: "boolean" },
        },
      },
      ApiError: {
        type: "object",
        properties: {
          success: { type: "boolean", example: false },
          error: {
            type: "object",
            properties: {
              code: { type: "string", example: "NOT_FOUND" },
              message: { type: "string", example: "Paper not found" },
              details: {},
            },
          },
        },
      },
      Meta: {
        type: "object",
        properties: {
          page: { type: "integer", example: 1 },
          pageSize: { type: "integer", example: 20 },
          total: { type: "integer", example: 200 },
          totalPages: { type: "integer", example: 10 },
        },
      },
      PaperAuthor: {
        type: "object",
        properties: {
          displayName: { type: "string", example: "Enkelejda Kasneci" },
          position: { type: "integer", example: 0 },
          isCorresponding: { type: "boolean", example: true },
        },
      },
      Paper: {
        type: "object",
        properties: {
          id: { type: "string", example: "6a1a6e79b89cd7e3196fdc98" },
          title: {
            type: "string",
            example:
              "ChatGPT for good? On opportunities and challenges of large language models for education",
          },
          abstractText: { type: "string" },
          authors: { type: "array", items: { $ref: "#/components/schemas/PaperAuthor" } },
          journalName: { type: "string", example: "Learning and Individual Differences" },
          publicationYear: { type: "integer", example: 2023 },
          citationCount: { type: "integer", example: 4826 },
          fwci: { type: "number", example: 2.35 },
          citationNormalizedPercentile: {
            type: "object",
            properties: {
              value: { type: "number", example: 0.96 },
              isInTop1Percent: { type: "boolean", example: false },
              isInTop10Percent: { type: "boolean", example: true },
            },
          },
          relatedWorksCount: { type: "integer", example: 10 },
          topics: {
            type: "array",
            items: {
              type: "object",
              properties: {
                openalexTopicId: { type: "string", example: "T12547" },
                topicName: {
                  type: "string",
                  example: "Pharmaceutical studies and practices",
                },
                confidence: { type: "number", example: 0.98 },
                isPrimary: { type: "boolean", example: true },
                subfieldId: { type: "string", example: "2735" },
                subfieldName: {
                  type: "string",
                  example: "Pediatrics, Perinatology and Child Health",
                },
                fieldId: { type: "string", example: "27" },
                fieldName: { type: "string", example: "Medicine" },
                domainId: { type: "string", example: "4" },
                domainName: { type: "string", example: "Health Sciences" },
              },
            },
          },
          externalIds: {
            type: "object",
            properties: {
              doi: { type: "string", example: "10.1016/j.lindif.2023.102274" },
              openalexId: { type: "string", example: "W4321..." },
            },
          },
          openAccessStatus: {
            type: "string",
            enum: ["gold", "green", "hybrid", "bronze", "closed", "unknown"],
          },
          openAccessUrl: { type: "string" },
          dataQualityScore: { type: "number", example: 0.857 },
          isAiAnalyzable: { type: "boolean", example: true },
          dataStatus: { type: "string", enum: ["draft", "active", "low-quality", "archived"] },
          primaryProvider: { type: "string", example: "openalex" },
          createdAt: { type: "string", format: "date-time" },
          updatedAt: { type: "string", format: "date-time" },
        },
      },
      YearlyCount: {
        type: "object",
        properties: {
          year: { type: "integer", example: 2024 },
          count: { type: "integer", example: 87 },
        },
      },
      TopItem: {
        type: "object",
        properties: {
          id: { type: "string" },
          name: { type: "string", example: "Computers and Education" },
          count: { type: "integer", example: 12 },
        },
      },
      TrendingTopic: {
        type: "object",
        properties: {
          topic: { type: "string", example: "Artificial Intelligence" },
          totalPapers: { type: "integer", example: 142 },
          yearlyBreakdown: { type: "array", items: { $ref: "#/components/schemas/YearlyCount" } },
          classification: {
            type: "object",
            description: "Trend verdict: Mann–Kendall on the yearly share of the topic's field, Sen's slope + 95% CI, BH q-value (overview).",
            properties: {
              verdict: { type: "string", enum: ["rising", "saturated", "past_peak", "declining", "stable", "insufficient"] },
              confidence: { type: "string", enum: ["high", "medium"], nullable: true },
              yearsUsed: { type: "integer" },
              totalPapers: { type: "integer" },
              mannKendall: {
                type: "object",
                nullable: true,
                properties: { s: { type: "number" }, z: { type: "number" }, tau: { type: "number" }, pValue: { type: "number" } },
              },
              qValue: { type: "number", nullable: true },
              senSlope: { type: "number", nullable: true, description: "Percentage points per year" },
              senSlopeCi95: { type: "array", items: { type: "number" }, minItems: 2, maxItems: 2, nullable: true },
              relativeChangePct: { type: "number", nullable: true, description: "senSlope / median share x 100, %/year" },
              reasons: {
                type: "array",
                items: { type: "string", enum: ["LOCAL_CORPUS", "TOO_FEW_YEARS", "TOO_FEW_PAPERS", "SIGNIFICANT_INCREASE", "SIGNIFICANT_DECREASE", "NO_SIGNIFICANT_TREND"] },
              },
            },
          },
        },
      },
      RisingKeyword: {
        type: "object",
        properties: {
          keyword: { type: "string", example: "retrieval-augmented generation" },
          totalPapers: { type: "integer", example: 9 },
          yearlyBreakdown: { type: "array", items: { $ref: "#/components/schemas/YearlyCount" } },
        },
      },
      TrendsOverview: {
        type: "object",
        properties: {
          yearFrom: { type: "integer", example: 2021 },
          yearTo: { type: "integer", example: 2026 },
          lastCompleteYear: {
            type: "integer",
            example: 2025,
            description:
              "Metrics use years <= this. yearlyBreakdown entries beyond it are the running YTD year — label/style them accordingly on charts.",
          },
          totalPapersInWindow: { type: "integer", example: 594 },
          facets: {
            type: "object",
            properties: {
              paperKinds: { type: "array", items: { $ref: "#/components/schemas/TopItem" } },
              openAccessStatuses: { type: "array", items: { $ref: "#/components/schemas/TopItem" } },
              providers: { type: "array", items: { $ref: "#/components/schemas/TopItem" } },
              topSources: { type: "array", items: { $ref: "#/components/schemas/TopItem" } },
              languages: { type: "array", items: { $ref: "#/components/schemas/TopItem" } },
              citationBands: { type: "array", items: { $ref: "#/components/schemas/TopItem" } },
              domains: { type: "array", items: { $ref: "#/components/schemas/TopItem" } },
              fields: { type: "array", items: { $ref: "#/components/schemas/TopItem" } },
              subfields: { type: "array", items: { $ref: "#/components/schemas/TopItem" } },
              topics: { type: "array", items: { $ref: "#/components/schemas/TopItem" } },
            },
          },
          topics: { type: "array", items: { $ref: "#/components/schemas/TrendingTopic" } },
          risingKeywords: { type: "array", items: { $ref: "#/components/schemas/RisingKeyword" } },
          computedAt: { type: "string", format: "date-time" },
        },
      },
      PublicationTrend: {
        type: "object",
        properties: {
          topic: { type: "string", example: "Artificial Intelligence" },
          totalPapers: { type: "integer", example: 142 },
          yearlyBreakdown: { type: "array", items: { $ref: "#/components/schemas/YearlyCount" } },
          lastCompleteYear: {
            type: "integer",
            example: 2025,
            description: "Same semantics as TrendsOverview.lastCompleteYear",
          },
          topJournals: { type: "array", items: { $ref: "#/components/schemas/TopItem" } },
          topAuthors: { type: "array", items: { $ref: "#/components/schemas/TopItem" } },
          topKeywords: { type: "array", items: { $ref: "#/components/schemas/TopItem" } },
          computedAt: { type: "string", format: "date-time" },
        },
      },
      ResearchGap: {
        type: "object",
        properties: {
          title: { type: "string", example: "Thiếu nghiên cứu dài hạn về tác động học tập" },
          description: { type: "string" },
          rationale: { type: "string" },
          supportingPaperIds: {
            type: "array",
            items: { type: "string" },
            description: "RESOLVED paper ids (not citation numbers) — link directly to /papers/{id}",
          },
          confidence: { type: "number", example: 0.7 },
        },
      },
      AnalyticalReport: {
        type: "object",
        properties: {
          id: { type: "string" },
          userId: { type: "string" },
          topic: { type: "string", description: "Optional display label — may be absent" },
          query: { type: "string", example: "Xu hướng dùng LLM trong giáo dục đại học?" },
          status: { type: "string", enum: ["queued", "generating", "ready", "failed"] },
          markdown: {
            type: "string",
            description:
              "Report body, present when ready. Inline citations are [n] where n is 1-BASED " +
              "into groundingPaperIds: render [n] as a link to groundingPaperIds[n-1].",
          },
          groundingPaperIds: {
            type: "array",
            items: { type: "string" },
            description:
              "Paper ids in RETRIEVAL ORDER — ORDER-SIGNIFICANT. Citation [n] in markdown " +
              "maps to index n-1. Do NOT sort or dedupe this array.",
          },
          selectedPaperIds: {
            type: "array",
            items: { type: "string" },
            description: "User-pinned evidence papers, placed before retrieved papers during generation.",
          },
          researchGaps: { type: "array", items: { $ref: "#/components/schemas/ResearchGap" } },
          modelVersion: { type: "string", example: "gemini-3.5-flash" },
          promptVersion: { type: "string", example: "report-v2" },
          errorMessage: { type: "string" },
          createdAt: { type: "string", format: "date-time" },
          completedAt: { type: "string", format: "date-time" },
        },
      },
      ReportEvidencePaper: {
        type: "object",
        properties: {
          id: { type: "string" },
          title: { type: "string" },
          abstractText: { type: "string" },
          publicationYear: { type: "integer" },
          journalName: { type: "string" },
          citationCount: { type: "integer" },
          authorNames: { type: "array", items: { type: "string" } },
          score: { type: "number" },
          source: { type: "string", enum: ["selected", "retrieved"] },
        },
      },
      PreviewReportEvidenceResponse: {
        type: "object",
        properties: {
          papers: { type: "array", items: { $ref: "#/components/schemas/ReportEvidencePaper" } },
          retrievedPaperIds: { type: "array", items: { type: "string" } },
          selectedPaperIds: { type: "array", items: { type: "string" } },
          maxEvidencePapers: { type: "integer" },
          warnings: { type: "array", items: { type: "string" } },
        },
      },
      ReportListItem: {
        type: "object",
        description:
          "Light row returned by GET /reports — markdown, researchGaps and groundingPaperIds " +
          "are STRIPPED to keep the list cheap; fetch GET /reports/{id} for the full report.",
        properties: {
          id: { type: "string" },
          userId: { type: "string" },
          topic: { type: "string" },
          query: { type: "string" },
          status: { type: "string", enum: ["queued", "generating", "ready", "failed"] },
          modelVersion: { type: "string" },
          promptVersion: { type: "string" },
          errorMessage: { type: "string" },
          createdAt: { type: "string", format: "date-time" },
          completedAt: { type: "string", format: "date-time" },
        },
      },
      AuthCredentials: {
        type: "object",
        required: ["email", "password"],
        properties: {
          email: { type: "string", format: "email", example: "researcher@university.edu" },
          password: { type: "string", format: "password", example: "password123" },
        },
      },
    },
  },
  paths: {
    "/health": {
      get: {
        tags: ["Health"],
        summary: "Liveness check",
        responses: { "200": { description: "OK" } },
      },
    },
    "/ready": {
      get: {
        tags: ["Health"],
        summary: "PostgreSQL and Redis readiness check",
        responses: {
          "200": { description: "Required dependencies are ready" },
          "503": { description: "At least one required dependency is unavailable" },
        },
      },
    },
    "/api/v1/home/overview": {
      get: {
        tags: ["Home"],
        summary: "Hybrid home overview for guest, signed-in user, or admin",
        description:
          "Public endpoint with optional bearer auth. Without a valid token it returns guest landing data. " +
          "With a valid user token it adds workspace data. With an admin token it also adds system-health data.",
        security: [{}, { bearerAuth: [] }],
        responses: {
          "200": {
            description:
              "OK — returns HomeOverview: { mode, summary, trends, recentPapers, workspace?, admin? }",
          },
        },
      },
    },
    "/api/v1/auth/register": {
      post: {
        tags: ["Auth"],
        summary: "Create an account",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                allOf: [
                  { $ref: "#/components/schemas/AuthCredentials" },
                  {
                    type: "object",
                    required: ["fullName"],
                    properties: {
                      fullName: { type: "string", example: "Hoang Long Anh" },
                      invitationToken: { type: "string", minLength: 32, description: "Required for external invitation-only admission" },
                    },
                  },
                ],
              },
            },
          },
        },
        responses: { "201": { description: "Created — returns { user, tokens }" } },
      },
    },
    "/api/v1/auth/login": {
      post: {
        tags: ["Auth"],
        summary: "Log in",
        requestBody: {
          required: true,
          content: {
            "application/json": { schema: { $ref: "#/components/schemas/AuthCredentials" } },
          },
        },
        responses: {
          "200": { description: "OK — returns { user, tokens }" },
          "401": {
            description: "Invalid credentials",
            content: { "application/json": { schema: { $ref: "#/components/schemas/ApiError" } } },
          },
        },
      },
    },
    "/api/v1/auth/me/academic-profile": {
      patch: {
        tags: ["Auth"],
        summary: "Complete academic onboarding",
        description: "Declares a primary position and institution. This does not verify the position or grant reviewer capabilities.",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                additionalProperties: false,
                required: ["academicRole", "institutionName"],
                properties: {
                  academicRole: { type: "string", enum: ["STUDENT", "RESEARCHER", "LECTURER"] },
                  primaryPosition: {
                    type: "string",
                    enum: ["STUDENT", "LECTURER", "RESEARCH_STAFF", "INDUSTRY_PRACTITIONER", "OTHER"],
                  },
                  institutionName: { type: "string", minLength: 2, maxLength: 200 },
                  country: { type: "string", minLength: 2, maxLength: 100 },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "Profile completed — returns the updated user" },
          "401": { description: "Authentication required" },
        },
      },
    },
    "/api/v1/auth/refresh": {
      post: {
        tags: ["Auth"],
        summary: "Rotate an opaque refresh token",
        requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["refreshToken"], properties: { refreshToken: { type: "string", minLength: 32 } } } } } },
        responses: { "200": { description: "New access and refresh tokens" }, "401": { description: "Invalid, expired, revoked, or reused refresh token" } },
      },
    },
    "/api/v1/auth/status": {
      get: {
        tags: ["Auth"],
        summary: "Read account, email, onboarding, position, and capability status",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Current authorization state" }, "401": { description: "Authentication required" } },
      },
    },
    "/api/v1/auth/email/verify": {
      post: {
        tags: ["Auth"],
        summary: "Verify account email with a one-time token",
        requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["token"], properties: { token: { type: "string", minLength: 32 } } } } } },
        responses: { "200": { description: "Email verified" }, "400": { description: "Token invalid, expired, or already used" } },
      },
    },
    "/api/v1/auth/me/emails": {
      post: {
        tags: ["Auth"],
        summary: "Link and verify an additional account or institutional email",
        security: [{ bearerAuth: [] }],
        requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["email"], properties: { email: { type: "string", format: "email" }, purpose: { type: "string", enum: ["INSTITUTIONAL", "CONTACT"] } } } } } },
        responses: { "202": { description: "Verification request accepted" }, "409": { description: "Email is already linked to another account" } },
      },
    },
    "/api/v1/auth/password/forgot": {
      post: {
        tags: ["Auth"],
        summary: "Request a password reset",
        description: "Always returns the same response to prevent account enumeration.",
        responses: { "202": { description: "Request accepted" } },
      },
    },
    "/api/v1/auth/password/reset": {
      post: {
        tags: ["Auth"],
        summary: "Reset a password using a one-time token",
        responses: { "200": { description: "Password reset and active sessions revoked" } },
      },
    },
    "/api/v1/auth/google": {
      get: {
        tags: ["Auth"],
        summary: "Start Google OpenID Connect login",
        description: "Uses state, nonce, PKCE, and a short-lived server-side state record.",
        responses: { "302": { description: "Redirect to Google authorization" } },
      },
    },
    "/api/v1/auth/oauth/exchange": {
      post: {
        tags: ["Auth"],
        summary: "Exchange a one-time OAuth callback code for an authenticated session",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["code"],
                properties: {
                  code: {
                    type: "string",
                    minLength: 32,
                    description: "Short-lived, single-use code returned by the Google OAuth callback",
                  },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "OK - returns { user, tokens }" },
          "401": {
            description: "Code is invalid, expired, or already consumed",
            content: {
              "application/json": { schema: { $ref: "#/components/schemas/ApiError" } },
            },
          },
        },
      },
    },
    "/api/v1/auth/me": {
      get: {
        tags: ["Auth"],
        summary: "Current user",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "OK — returns { user }" }, "401": { description: "Unauthorized" } },
      },
    },
    "/api/v1/papers": {
      get: {
        tags: ["Papers"],
        summary: "Search + list papers (paginated)",
        parameters: [
          { name: "q", in: "query", schema: { type: "string" }, description: "Keyword over title + abstract" },
          { name: "page", in: "query", schema: { type: "integer", default: 1 } },
          { name: "pageSize", in: "query", schema: { type: "integer", default: 20, maximum: 50 } },
        ],
        responses: {
          "200": {
            description: "List of papers",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    success: { type: "boolean" },
                    data: { type: "array", items: { $ref: "#/components/schemas/Paper" } },
                    meta: { $ref: "#/components/schemas/Meta" },
                  },
                },
              },
            },
          },
        },
      },
    },
    "/api/v1/papers/{id}": {
      get: {
        tags: ["Papers"],
        summary: "Paper detail",
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: {
          "200": {
            description: "Single paper",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    success: { type: "boolean" },
                    data: { $ref: "#/components/schemas/Paper" },
                  },
                },
              },
            },
          },
          "404": {
            description: "Not found",
            content: { "application/json": { schema: { $ref: "#/components/schemas/ApiError" } } },
          },
        },
      },
    },
    "/api/v1/search": {
      get: {
        tags: ["Search"],
        summary: "Semantic search (Phase B) — match by meaning via vector embeddings",
        description:
          "Embeds the query and finds nearest paper vectors (cosine). With " +
          "`rerank=true`, the top candidate pool is additionally re-scored by an " +
          "LLM for true query relevance and re-ordered (each item then carries " +
          "`rerankScore` 0..1); results are LLM-cached 7 days and the rerank path " +
          "is rate-limited per IP. meta.mode reflects 'semantic' or 'semantic+rerank'. " +
          "PAGINATION NOTE: with rerank=true, results are bounded to a candidate pool " +
          "(>= the requested page; ~RERANK_CANDIDATES default 20) and meta.total is the " +
          "pool size, so pages far beyond the pool are empty. Plain mode's meta.total " +
          "is a running lower-bound estimate, not the exact corpus match count.",
        parameters: [
          { name: "q", in: "query", required: true, schema: { type: "string" }, description: "Natural-language query" },
          { name: "page", in: "query", schema: { type: "integer", default: 1 } },
          { name: "pageSize", in: "query", schema: { type: "integer", default: 20, maximum: 50 } },
          { name: "yearFrom", in: "query", schema: { type: "integer" } },
          { name: "yearTo", in: "query", schema: { type: "integer" } },
          {
            name: "rerank",
            in: "query",
            schema: { type: "string", enum: ["true", "false"], default: "false" },
            description: "Opt-in LLM re-ranking of the top candidate pool",
          },
        ],
        responses: {
          "200": {
            description:
              "Papers ranked by relevance. Each item has `score` (0..1 vector similarity); " +
              "when reranked, also `rerankScore` (0..1 LLM relevance, the sort key).",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    success: { type: "boolean" },
                    data: {
                      type: "array",
                      items: {
                        allOf: [
                          { $ref: "#/components/schemas/Paper" },
                          {
                            type: "object",
                            properties: {
                              score: { type: "number", example: 0.91 },
                              rerankScore: { type: "number", nullable: true, example: 0.97, description: "Present only when rerank=true" },
                            },
                          },
                        ],
                      },
                    },
                    meta: { $ref: "#/components/schemas/Meta" },
                  },
                },
              },
            },
          },
        },
      },
    },
    "/api/v1/trends/emerging": {
      get: {
        tags: ["Trends"],
        summary: "Emerging keyword signals of the IT scope",
        description:
          "Keywords with at least 20 papers in the last 3 complete years, at least 70% of their " +
          "10-year papers in those 3 years, and a significant rise against the 7 earlier years " +
          "(2×2 log odds ratio, Benjamini–Hochberg). An early signal on keywords, separate from the " +
          "topic verdicts; not a forecast. Empty when the local corpus answers.",
        parameters: [
          { name: "limit", in: "query", schema: { type: "integer", default: 10, maximum: 30 } },
          { name: "subfieldIds", in: "query", schema: { type: "string" }, description: "Comma-separated OpenAlex subfield ids inside the IT scope" },
          { name: "topicIds", in: "query", schema: { type: "string" }, description: "Comma-separated OpenAlex topic ids" },
        ],
        responses: {
          "200": {
            description: "Emerging keyword signals (TrendEmergingResponse in @trend/shared-types)",
            content: { "application/json": { schema: { type: "object", properties: { success: { type: "boolean" }, data: { type: "object" } } } } },
          },
        },
      },
    },
    "/api/v1/trends": {
      get: {
        tags: ["Trends"],
        summary: "Trending topics overview — yearly series + trend verdicts + rising keywords",
        description:
          "Counts papers per topic per year and tests each topic's yearly share over " +
          "COMPLETE years (the running calendar year is charted but excluded from the " +
          "test): Mann–Kendall with Sen's slope, relabelled saturated or past_peak from " +
          "the recent change and the peak ratio.",
        parameters: [
          { name: "yearFrom", in: "query", schema: { type: "integer" }, description: "Default: yearTo - 15" },
          { name: "yearTo", in: "query", schema: { type: "integer" }, description: "Default: current year" },
          { name: "limit", in: "query", schema: { type: "integer", default: 10, maximum: 50 } },
          { name: "minPapers", in: "query", schema: { type: "integer", default: 3 }, description: "Hide topics with fewer total papers (noise filter)" },
          { name: "sortBy", in: "query", schema: { type: "string", enum: ["trend", "total", "slope", "name"], default: "trend" }, description: "trend = verdict order (rising, saturated, stable, past_peak, declining, insufficient); total = papers; slope = Sen's slope, steepest rise first; name = A-Z." },
          { name: "q", in: "query", schema: { type: "string", maxLength: 100 }, description: "Only topics whose name, field or subfield contains this text (case-insensitive). Verdict counts are not affected." },
          { name: "sizeBands", in: "query", schema: { type: "string" }, description: "Comma-separated size bands (small, medium, large): tertiles of total papers among the topics of the IT scope (crossTopic.bandCutoffs). Empty = all." },
        ],
        responses: {
          "200": {
            description: "Trends overview",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    success: { type: "boolean" },
                    data: { $ref: "#/components/schemas/TrendsOverview" },
                  },
                },
              },
            },
          },
        },
      },
    },
    "/api/v1/trends/{topic}": {
      get: {
        tags: ["Trends"],
        summary: "Deep dive into one topic — series, metrics, top journals/authors/keywords",
        parameters: [
          { name: "topic", in: "path", required: true, schema: { type: "string" }, description: "Exact topic name (URL-encoded), e.g. 'Artificial Intelligence'" },
          { name: "yearFrom", in: "query", schema: { type: "integer" } },
          { name: "yearTo", in: "query", schema: { type: "integer" } },
        ],
        responses: {
          "200": {
            description: "Topic trend detail",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    success: { type: "boolean" },
                    data: { $ref: "#/components/schemas/PublicationTrend" },
                  },
                },
              },
            },
          },
          "404": {
            description: "Topic has no papers in the window",
            content: { "application/json": { schema: { $ref: "#/components/schemas/ApiError" } } },
          },
        },
      },
    },
    "/api/v1/papers/{id}/knowledge": {
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
      get: {
        tags: ["Papers"], summary: "Get approved paper indexing status, graph and page evidence",
        security: [{ bearerAuth: [] }],
        description: "Only active papers. Includes source coverage, warnings, up to 100 grounded edges and the first 12 source passages. Outdated/failed indexes expose no passages.",
        responses: { "200": { description: "PaperKnowledge in the success envelope" }, "401": { description: "Sign-in required" }, "404": { description: "Approved paper not found" } },
      },
      post: {
        tags: ["Papers"], summary: "Queue full-text RAG indexing for an approved paper",
        security: [{ bearerAuth: [] }],
        description: "10 requests/hour/user. Returns immediately. A force refresh can retry an open-access PDF that previously fell back to its abstract. Running jobs are not duplicated.",
        requestBody: { required: false, content: { "application/json": { schema: { type: "object", properties: { force: { type: "boolean", default: false } } } } } },
        responses: { "202": { description: "Current status (queued, processing or ready)" }, "401": { description: "Sign-in required" }, "404": { description: "Approved paper not found" }, "429": { description: "Indexing rate limit exceeded" }, "503": { description: "Queue unavailable" } },
      },
    },
    "/api/v1/reports": {
      post: {
        tags: ["Reports"],
        summary: "Request an AI analytical report (RAG) — async, returns 202",
        description:
          "Creates a queued report and enqueues a BullMQ job. The report worker runs the " +
          "RAG pipeline: embed the question → pin selected evidence papers → vector-search top-K evidence papers → " +
          "Gemini 2.5 Pro writes a grounded markdown report with [n] citations plus " +
          "preliminary research gaps. The output language is controlled by the language field. " +
          "Poll GET /reports/{id} (~3s) until status is ready/failed.",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          description: "yearFrom must be <= yearTo, otherwise 400 BAD_REQUEST.",
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["query"],
                properties: {
                  query: { type: "string", minLength: 3, maxLength: 500, example: "Xu hướng dùng LLM trong giáo dục đại học?" },
                  topic: { type: "string", maxLength: 200, example: "Artificial Intelligence in Healthcare and Education" },
                  yearFrom: { type: "integer", minimum: 1900, maximum: 2100, example: 2022 },
                  yearTo: { type: "integer", minimum: 1900, maximum: 2100, example: 2026 },
                  language: { type: "string", enum: ["auto", "en", "vi"], default: "auto" },
                  selectedPaperIds: { type: "array", maxItems: 20, items: { type: "string" } },
                  fillWithRetrieved: {
                    type: "boolean",
                    default: true,
                    description: "Set false while editing a reviewed evidence pack so removed papers are not auto-filled again.",
                  },
                },
              },
            },
          },
        },
        responses: {
          "202": { description: "Queued — returns { id, status: 'queued' }" },
          "400": { description: "Validation failed (query too short/long, yearFrom > yearTo)" },
          "401": { description: "Login required" },
          "429": { description: "Too many pending reports, or hourly creation limit reached" },
        },
      },
      get: {
        tags: ["Reports"],
        summary: "List my reports (newest first — light rows, no markdown/gaps)",
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: "page", in: "query", schema: { type: "integer", default: 1 } },
          { name: "pageSize", in: "query", schema: { type: "integer", default: 20, maximum: 50 } },
        ],
        responses: {
          "200": {
            description: "Paginated list of the caller's reports",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    success: { type: "boolean" },
                    data: { type: "array", items: { $ref: "#/components/schemas/ReportListItem" } },
                    meta: { $ref: "#/components/schemas/Meta" },
                  },
                },
              },
            },
          },
        },
      },
    },
    "/api/v1/reports/evidence-preview": {
      post: {
        tags: ["Reports"],
        summary: "Preview the report evidence pack before generation",
        description:
          "Embeds the query and returns the exact ordered evidence pack the report worker will use. " +
          "Selected papers are pinned first; vector retrieval fills the remaining evidence budget. " +
          "This endpoint does not call the LLM generator.",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["query"],
                properties: {
                  query: { type: "string", minLength: 3, maxLength: 500 },
                  topic: { type: "string", maxLength: 200 },
                  yearFrom: { type: "integer", minimum: 1900, maximum: 2100 },
                  yearTo: { type: "integer", minimum: 1900, maximum: 2100 },
                  language: { type: "string", enum: ["auto", "en", "vi"], default: "auto" },
                  selectedPaperIds: { type: "array", maxItems: 20, items: { type: "string" } },
                },
              },
            },
          },
        },
        responses: {
          "200": {
            description: "Evidence preview",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    success: { type: "boolean" },
                    data: { $ref: "#/components/schemas/PreviewReportEvidenceResponse" },
                  },
                },
              },
            },
          },
          "400": { description: "Validation failed" },
          "401": { description: "Login required" },
        },
      },
    },
    "/api/v1/reports/{id}": {
      get: {
        tags: ["Reports"],
        summary: "Get one report (full content) — owner only",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: {
          "200": {
            description: "The report",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    success: { type: "boolean" },
                    data: { $ref: "#/components/schemas/AnalyticalReport" },
                  },
                },
              },
            },
          },
          "404": { description: "Not found (or not yours)" },
        },
      },
    },
    "/api/v1/literature/corpora": {
      get: {
        tags: ["Literature"], summary: "List accessible literature corpora", security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Corpora owned by the user or linked to an accessible project" } },
      },
      post: {
        tags: ["Literature"], summary: "Create a scoped literature corpus", security: [{ bearerAuth: [] }],
        description: "Stores topic, research goal, keywords, PICOC scope and search strategy. It does not generate or fabricate literature.",
        responses: { "201": { description: "Corpus created" }, "400": { description: "Validation failed" } },
      },
    },
    "/api/v1/literature/corpora/{id}/papers": {
      post: {
        tags: ["Literature"], summary: "Attach an existing LumiGap paper with structured evidence", security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: { "201": { description: "Corpus paper created" }, "404": { description: "Corpus or paper not found" } },
      },
    },
    "/api/v1/literature/corpora/{id}/evidence-map": {
      get: {
        tags: ["Literature"], summary: "Aggregate the recorded evidence map", security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: { "200": { description: "Counts grouped by methodology, context, outcome, research type and year" } },
      },
    },
    "/api/v1/gaps/candidates": {
      post: {
        tags: ["Research workflow"], summary: "Create a human-authored candidate research gap", security: [{ bearerAuth: [] }],
        description: "Gap confidence and research priority remain separate. Creation never marks the candidate as expert validated.",
        responses: { "201": { description: "Candidate created" }, "400": { description: "Validation failed" } },
      },
    },
    "/api/v1/review-availability/me": {
      get: { tags: ["Peer review"], summary: "Get private reviewer availability settings", security: [{ bearerAuth: [] }], responses: { "200": { description: "Availability settings and active workload" } } },
      put: { tags: ["Peer review"], summary: "Update reviewer opt-in and workload preferences", security: [{ bearerAuth: [] }], responses: { "200": { description: "Availability updated" }, "403": { description: "Lecturer or researcher profile required" } } },
    },
    "/api/v1/review-opportunities": {
      get: { tags: ["Peer review"], summary: "List double-blind review opportunities", security: [{ bearerAuth: [] }], responses: { "200": { description: "Matched opportunities with no author identity" } } },
    },
    "/api/v1/submissions/{id}/ai-pre-review": {
      post: {
        tags: ["Research workflow"], summary: "Run advisory AI pre-review", security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        description: "Returns structured advisory analysis. Evidence identifiers are supplied and validated by the Node backend; AI cannot perform privileged actions.",
        responses: { "202": { description: "Pre-review started or completed according to service contract" }, "429": { description: "Rate limit exceeded" }, "503": { description: "AI provider unavailable" } },
      },
    },
    "/api/v1/projects/{id}/contributions": {
      get: {
        tags: ["Research workflow"], summary: "List project contribution proposals and confirmation history", security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: { "200": { description: "Contribution proposals visible to project members" } },
      },
    },
    "/api/v1/bookmarks": {
      get: {
        tags: ["Bookmarks"],
        summary: "List the signed-in user's bookmarks",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Bookmarks" }, "401": { description: "Authentication required" } },
      },
      post: {
        tags: ["Bookmarks"],
        summary: "Create a paper or report bookmark",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["targetKind", "targetId"],
                properties: {
                  targetKind: { type: "string", enum: ["paper", "report"] },
                  targetId: { type: "string", format: "uuid" },
                  note: { type: "string", maxLength: 500 },
                },
              },
            },
          },
        },
        responses: { "201": { description: "Bookmark created" }, "401": { description: "Authentication required" } },
      },
    },
    "/api/v1/notifications": {
      get: {
        tags: ["Notifications"],
        summary: "List notifications visible to the signed-in user",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Notifications" }, "401": { description: "Authentication required" } },
      },
    },
    "/api/v1/notifications/read-all": {
      post: {
        tags: ["Notifications"],
        summary: "Mark all visible notifications as read",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "All notifications marked as read" }, "401": { description: "Authentication required" } },
      },
    },
    "/api/v1/credits/balance": {
      get: {
        tags: ["Credits"],
        summary: "Get the signed-in user's credit balance",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Credit balance" }, "401": { description: "Authentication required" } },
      },
    },
    "/api/v1/credits/transactions": {
      get: {
        tags: ["Credits"],
        summary: "List the signed-in user's credit transactions",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Credit transaction history" }, "401": { description: "Authentication required" } },
      },
    },
    "/api/v1/academic-profiles/me": {
      get: {
        tags: ["Academic profiles"],
        summary: "Get the signed-in user's academic profile",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Academic profile" }, "401": { description: "Authentication required" } },
      },
      patch: {
        tags: ["Academic profiles"],
        summary: "Update editable academic profile fields",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: { "application/json": { schema: { type: "object", additionalProperties: true } } },
        },
        responses: { "200": { description: "Academic profile updated" }, "401": { description: "Authentication required" } },
      },
    },
    "/api/v1/admin/embed": {
      post: {
        tags: ["Admin"],
        summary: "Trigger an embedding run (enqueues a job)",
        security: [{ bearerAuth: [] }],
        responses: { "202": { description: "Queued — returns { jobId, status }" }, "403": { description: "Admin only" } },
      },
    },
    "/api/v1/admin/embed/status": {
      get: {
        tags: ["Admin"],
        summary: "Embedding coverage — how many analyzable papers have vectors",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "{ analyzable, embedded, pending }" } },
      },
    },
    "/api/v1/admin/pipeline/status": {
      get: {
        tags: ["Admin"],
        summary: "Operational health for queues, workers, corpus readiness, and stale AI jobs",
        description:
          "Returns BullMQ queue counts, queue latency, worker heartbeat status, recent failed/dead-letter jobs, Redis availability, corpus embedding/AI-analysis coverage, latest sync run, stale report/gap counts, and deterministic recommendations.",
        security: [{ bearerAuth: [] }],
        responses: {
          "200": {
            description:
              "Pipeline status. If Redis/queue or heartbeat inspection fails, the endpoint still returns corpus diagnostics with redis.ok=false or missing worker heartbeats.",
          },
          "403": { description: "Admin only" },
        },
      },
    },
    "/api/v1/admin/evaluation/summary": {
      get: {
        tags: ["Admin"],
        summary: "AI correctness and acceptance benchmark summary",
        description:
          "Returns deterministic checks for search readiness, trend formulas, gap evidence, report grounding, paper score rubric, and corpus-backed report/gap coverage. This endpoint does not call an LLM.",
        security: [{ bearerAuth: [] }],
        responses: {
          "200": {
            description:
              "Evaluation summary with overall score, score rubric, corpus metrics, and per-feature acceptance checks.",
          },
          "403": { description: "Admin only" },
        },
      },
    },
    "/api/v1/admin/sync": {
      post: {
        tags: ["Admin"],
        summary: "Trigger an OpenAlex sync (enqueues a job)",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["searchText"],
                properties: {
                  searchText: { type: "string", example: "large language model education" },
                  yearFrom: { type: "integer", default: 2022 },
                  maxPages: { type: "integer", default: 1, maximum: 50 },
                },
              },
            },
          },
        },
        responses: { "202": { description: "Queued — returns { jobId, status }" }, "403": { description: "Admin only" } },
      },
    },
    "/api/v1/admin/sync/runs": {
      get: {
        tags: ["Admin"],
        summary: "List recent sync runs with stats",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Recent runs" }, "403": { description: "Admin only" } },
      },
    },
    "/api/v1/agent/conversations": {
      get: {
        tags: ["Agent"],
        summary: "List the caller's agent conversations",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 100, default: 30 } }],
        responses: { "200": { description: "Conversations, newest first" }, "401": { description: "Authentication required" } },
      },
      delete: {
        tags: ["Agent"],
        summary: "Delete all of the caller's agent conversations",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Conversations deleted" }, "401": { description: "Authentication required" } },
      },
    },
    "/api/v1/agent/conversations/{id}": {
      get: {
        tags: ["Agent"],
        summary: "Read one of the caller's conversations with its messages and actions",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        responses: { "200": { description: "Conversation" }, "401": { description: "Authentication required" }, "404": { description: "Not found or owned by another user" } },
      },
      delete: {
        tags: ["Agent"],
        summary: "Delete one of the caller's conversations",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        responses: { "200": { description: "Deleted" }, "401": { description: "Authentication required" }, "404": { description: "Not found or owned by another user" } },
      },
    },
    "/api/v1/agent/messages": {
      post: {
        tags: ["Agent"],
        summary: "Send a message to the LumiGap Agent",
        description: "The agent only reads while it answers; a change is stored as a PENDING action and runs only when the user confirms it. The agent never uses a personal AI connection.",
        security: [{ bearerAuth: [] }],
        requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["message", "clientKey"], properties: { conversationId: { type: "string", format: "uuid" }, message: { type: "string", minLength: 1, maxLength: 4000 }, clientKey: { type: "string", format: "uuid", description: "Idempotency key: the same key never stores the message twice" }, currentPath: { type: "string", maxLength: 300, example: "/projects" } }, additionalProperties: false } } } },
        responses: { "200": { description: "Assistant answer; proposed changes come back as PENDING actions that expire after 30 minutes" }, "400": { description: "Validation error" }, "401": { description: "Authentication required" }, "429": { description: "More than 15 messages per minute" }, "503": { description: "LumiGap Agent is unavailable right now" } },
      },
    },
    "/api/v1/agent/actions/{id}/confirm": {
      post: {
        tags: ["Agent"],
        summary: "Confirm a pending agent action and run it as the caller",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        responses: { "200": { description: "Action CONFIRMED with the result; FAILED with the reason when the target service refuses; EXPIRED (nothing runs) after 30 minutes" }, "401": { description: "Authentication required" }, "404": { description: "Action not found" }, "409": { description: "Action already handled" } },
      },
    },
    "/api/v1/agent/actions/{id}/reject": {
      post: {
        tags: ["Agent"],
        summary: "Reject a pending agent action",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        responses: { "200": { description: "Action REJECTED" }, "401": { description: "Authentication required" }, "404": { description: "Action not found" }, "409": { description: "Action already handled" } },
      },
    },
    "/api/v1/agent/settings": {
      get: {
        tags: ["Agent"],
        summary: "Read the caller's agent settings, rules and memory status",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Settings" }, "401": { description: "Authentication required" } },
      },
      patch: {
        tags: ["Agent"],
        summary: "Update memory, persona or custom instructions",
        security: [{ bearerAuth: [] }],
        requestBody: { required: true, content: { "application/json": { schema: { type: "object", properties: { memoryEnabled: { type: "boolean" }, persona: { type: "string", enum: ["assistant", "peer", "expert"] }, customInstructions: { type: "string", maxLength: 2000, nullable: true } }, additionalProperties: false } } } },
        responses: { "200": { description: "Settings updated" }, "400": { description: "Nothing to update" }, "401": { description: "Authentication required" } },
      },
    },
    "/api/v1/agent/settings/habits": {
      delete: {
        tags: ["Agent"],
        summary: "Forget the habits the agent learned",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Habits reset" }, "401": { description: "Authentication required" } },
      },
    },
    "/api/v1/agent/rules": {
      post: {
        tags: ["Agent"],
        summary: "Add a rule the agent must follow",
        security: [{ bearerAuth: [] }],
        requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["content"], properties: { content: { type: "string", minLength: 3, maxLength: 500 }, isEnabled: { type: "boolean" } }, additionalProperties: false } } } },
        responses: { "200": { description: "Rule created" }, "400": { description: "Validation error, or the limit of 30 rules is reached" }, "401": { description: "Authentication required" } },
      },
    },
    "/api/v1/agent/rules/{id}": {
      patch: {
        tags: ["Agent"],
        summary: "Edit or switch a rule",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        requestBody: { required: true, content: { "application/json": { schema: { type: "object", properties: { content: { type: "string", minLength: 3, maxLength: 500 }, isEnabled: { type: "boolean" } }, additionalProperties: false } } } },
        responses: { "200": { description: "Rule updated" }, "401": { description: "Authentication required" }, "404": { description: "Not found" } },
      },
      delete: {
        tags: ["Agent"],
        summary: "Delete a rule",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        responses: { "200": { description: "Rule deleted" }, "401": { description: "Authentication required" }, "404": { description: "Not found" } },
      },
    },
    "/api/v1/agent/memories": {
      get: {
        tags: ["Agent"],
        summary: "List the caller's agent memories",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Memories" }, "401": { description: "Authentication required" } },
      },
      post: {
        tags: ["Agent"],
        summary: "Add a memory",
        security: [{ bearerAuth: [] }],
        requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["content"], properties: { kind: { type: "string", enum: ["fact", "preference", "habit", "goal"], default: "fact" }, content: { type: "string", minLength: 3, maxLength: 500 } }, additionalProperties: false } } } },
        responses: { "200": { description: "Memory created" }, "400": { description: "Validation error, or empty after sensitive data is removed" }, "401": { description: "Authentication required" } },
      },
      delete: {
        tags: ["Agent"],
        summary: "Delete all memories",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Memories deleted" }, "401": { description: "Authentication required" } },
      },
    },
    "/api/v1/agent/memories/{id}": {
      delete: {
        tags: ["Agent"],
        summary: "Delete one memory",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        responses: { "200": { description: "Memory deleted" }, "401": { description: "Authentication required" }, "404": { description: "Not found" } },
      },
    },
    "/api/v1/admin/agent-connections": {
      get: {
        tags: ["Admin"],
        summary: "List the AI connections of the agent and the active one",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Connections (keys masked)" }, "401": { description: "Authentication required" }, "403": { description: "Admin only" } },
      },
    },
    "/api/v1/admin/agent-connections/models": {
      post: {
        tags: ["Admin"],
        summary: "List the models of a draft agent AI connection",
        security: [{ bearerAuth: [] }],
        requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["provider", "baseUrl"], properties: { connectionId: { type: "string", format: "uuid" }, provider: { type: "string", enum: ["gemini", "openai-compatible"] }, baseUrl: { type: "string", maxLength: 1000 }, apiKey: { type: "string", maxLength: 4096 } }, additionalProperties: false } } } },
        responses: { "200": { description: "Model ids" }, "400": { description: "Validation error" }, "401": { description: "Authentication required" }, "403": { description: "Admin only" } },
      },
    },
    "/api/v1/admin/agent-connections/connections": {
      post: {
        tags: ["Admin"],
        summary: "Save an AI connection for the agent",
        security: [{ bearerAuth: [] }],
        requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["provider", "baseUrl", "name", "model"], properties: { connectionId: { type: "string", format: "uuid" }, provider: { type: "string", enum: ["gemini", "openai-compatible"] }, baseUrl: { type: "string", maxLength: 1000 }, apiKey: { type: "string", maxLength: 4096 }, name: { type: "string", maxLength: 100 }, model: { type: "string", maxLength: 200 } }, additionalProperties: false } } } },
        responses: { "200": { description: "Connection saved" }, "400": { description: "Validation error, model not offered by the connection, or connection limit reached" }, "401": { description: "Authentication required" }, "403": { description: "Admin only" } },
      },
    },
    "/api/v1/admin/agent-connections/active": {
      put: {
        tags: ["Admin"],
        summary: "Choose the agent's active AI connection (null = platform default)",
        security: [{ bearerAuth: [] }],
        requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["connectionId"], properties: { connectionId: { type: "string", format: "uuid", nullable: true } }, additionalProperties: false } } } },
        responses: { "200": { description: "Active connection set" }, "401": { description: "Authentication required" }, "403": { description: "Admin only" } },
      },
    },
    "/api/v1/admin/agent-connections/connections/{id}": {
      delete: {
        tags: ["Admin"],
        summary: "Remove an agent AI connection",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        responses: { "200": { description: "Removed" }, "401": { description: "Authentication required" }, "403": { description: "Admin only" }, "404": { description: "Agent AI connection not found" } },
      },
    },
    "/api/v1/admin/ops/alerts": {
      get: {
        tags: ["Admin"],
        summary: "Early warnings of the AI operations center",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "lang", in: "query", schema: { type: "string", enum: ["en", "vi"], default: "en" } }, { name: "refresh", in: "query", schema: { type: "string", enum: ["true", "false"] } }],
        responses: { "200": { description: "Alerts computed by fixed rules over live metrics" }, "401": { description: "Authentication required" }, "403": { description: "Admin only" } },
      },
    },
    "/api/v1/admin/community-posts/targets": {
      get: {
        tags: ["Admin"],
        summary: "Forum categories and research communities a scheduled post can go to",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Active forum categories and research communities" }, "401": { description: "Authentication required" }, "403": { description: "Admin only" } },
      },
    },
    "/api/v1/admin/community-posts": {
      get: {
        tags: ["Admin"],
        summary: "List schedules of AI-written community posts",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Schedules with their next run time" }, "401": { description: "Authentication required" }, "403": { description: "Admin only" } },
      },
      post: {
        tags: ["Admin"],
        summary: "Create a schedule of AI-written community posts",
        description: "Times are HH:mm in the given IANA time zone (1-12 per day). Sources: LumiGap data and/or up to 10 HTTPS RSS feeds; at least one is required. Topics (up to 10) or a research community is required. The post is written with the agent's AI connection.",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/CommunityPostScheduleInput" },
            },
          },
        },
        responses: { "201": { description: "Schedule created" }, "400": { description: "Invalid input, or the category or community is not active" }, "401": { description: "Authentication required" }, "403": { description: "Admin only" } },
      },
    },
    "/api/v1/admin/community-posts/{id}": {
      put: {
        tags: ["Admin"],
        summary: "Replace a schedule of AI-written community posts",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/CommunityPostScheduleInput" } } } },
        responses: { "200": { description: "Schedule updated" }, "400": { description: "Invalid input" }, "401": { description: "Authentication required" }, "403": { description: "Admin only" }, "404": { description: "Schedule not found" } },
      },
      delete: {
        tags: ["Admin"],
        summary: "Delete a schedule of AI-written community posts",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        responses: { "200": { description: "Deleted" }, "401": { description: "Authentication required" }, "403": { description: "Admin only" }, "404": { description: "Schedule not found" } },
      },
    },
    "/api/v1/admin/community-posts/{id}/runs": {
      get: {
        tags: ["Admin"],
        summary: "Last 20 runs of a schedule with their outcome",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        responses: { "200": { description: "Runs, newest first" }, "401": { description: "Authentication required" }, "403": { description: "Admin only" } },
      },
    },
    "/api/v1/admin/community-posts/{id}/run": {
      post: {
        tags: ["Admin"],
        summary: "Write and publish a post for this schedule now",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        responses: { "202": { description: "Run queued" }, "401": { description: "Authentication required" }, "403": { description: "Admin only" }, "404": { description: "Schedule not found" }, "409": { description: "A post for this schedule is already being written" } },
      },
    },
    "/api/v1/community-post-images/{id}": {
      get: {
        tags: ["Forum"],
        summary: "Public illustration of a published community post",
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        responses: { "200": { description: "Image bytes, cached for one year", content: { "image/png": {}, "image/jpeg": {}, "image/webp": {} } }, "404": { description: "Image not found" } },
      },
    },
  },
} as const;
