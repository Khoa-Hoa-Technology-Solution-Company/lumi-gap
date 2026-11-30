import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "../../../common/exceptions/app-error.js";

const m = vi.hoisted(() => ({
  topicFindMany: vi.fn(), ruleFindMany: vi.fn(), tagFindMany: vi.fn(), tagFindUnique: vi.fn(),
}));
vi.mock("../../../infrastructure/queue.js", () => ({ taggingQueue: { add: vi.fn() } }));
vi.mock("../../taxonomy/query-tag-resolver.js", () => ({ invalidateTaxonomyDictionary: vi.fn() }));
vi.mock("../../../infrastructure/database/prisma.js", () => ({
  getPrisma: () => ({
    researchTopic: { findMany: m.topicFindMany },
    tagRule: { findMany: m.ruleFindMany },
    tag: { findMany: m.tagFindMany, findUnique: m.tagFindUnique },
  }),
}));

import { tagService } from "../tag.service.js";
import { CreateTagsFromTaxonomySchema } from "../dto/tag.schema.js";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const C = "00000000-0000-4000-8000-00000000000c";
const D = "00000000-0000-4000-8000-00000000000d";
const MISSING = "00000000-0000-4000-8000-0000000000ff";
const COVERING = "00000000-0000-4000-8000-0000000000e1";
const ARCHIVED = "00000000-0000-4000-8000-0000000000e2";

beforeEach(() => {
  vi.restoreAllMocks();
  Object.values(m).forEach((fn) => fn.mockReset());
});

describe("tagService.createFromTaxonomy", () => {
  it("creates one tag per node with a single include rule, and skips covered, taken and unknown nodes", async () => {
    m.topicFindMany.mockResolvedValue([
      { id: A, topicName: "Federated Learning", level: "topic", description: null },
      { id: B, topicName: "Computer Vision", level: "subfield", description: "Images and video." },
      { id: C, topicName: "Topic Modeling", level: "topic", description: null },
      { id: D, topicName: "Graph Neural Networks", level: "topic", description: null },
    ]);
    // C is included by an active tag; D only by an archived one, so D still gets a tag.
    m.ruleFindMany.mockResolvedValue([{ tagId: COVERING, researchTopicId: C }, { tagId: ARCHIVED, researchTopicId: D }]);
    m.tagFindMany.mockResolvedValue([{ id: COVERING }]);
    m.tagFindUnique.mockImplementation(async ({ where }) => (where.slug === "computer-vision" ? { id: "taken" } : null));
    const create = vi.spyOn(tagService, "create").mockImplementation(async (_actor, input) => ({
      id: `tag-${input.slug}`, slug: input.slug!, name: input.name, description: input.description ?? null, status: "active",
      color: null, paperCount: 0, ruleCount: 1, createdById: null, createdAt: "", updatedAt: "", rules: [],
    }));

    const result = await tagService.createFromTaxonomy("admin", [A, B, C, D, MISSING, A]);

    expect(create).toHaveBeenCalledTimes(2);
    expect(create).toHaveBeenCalledWith("admin", {
      name: "Federated Learning",
      slug: "federated-learning",
      description: "Papers classified under the OpenAlex topic “Federated Learning”.",
      rules: [{ ruleKind: "topic", researchTopicId: A, effect: "include" }],
    });
    expect(result.created.map((t) => t.slug)).toEqual(["federated-learning", "graph-neural-networks"]);
    expect(result.created[0]).not.toHaveProperty("rules");
    expect(result.skipped).toEqual([
      { nodeId: B, name: "Computer Vision", reason: "SLUG_TAKEN", tagId: "taken" },
      { nodeId: C, name: "Topic Modeling", reason: "ALREADY_COVERED", tagId: COVERING },
      { nodeId: MISSING, name: null, reason: "NOT_FOUND" },
    ]);
  });

  it("reports a slug created concurrently as taken instead of failing the batch", async () => {
    m.topicFindMany.mockResolvedValue([{ id: A, topicName: "Federated Learning", level: "topic", description: null }]);
    m.ruleFindMany.mockResolvedValue([]);
    m.tagFindUnique.mockResolvedValue(null);
    vi.spyOn(tagService, "create").mockRejectedValue(AppError.conflict("A tag with this slug already exists"));

    const result = await tagService.createFromTaxonomy("admin", [A]);
    expect(result).toEqual({ created: [], skipped: [{ nodeId: A, name: "Federated Learning", reason: "SLUG_TAKEN" }] });
  });

  it("accepts 1 to 50 node ids", () => {
    expect(CreateTagsFromTaxonomySchema.safeParse({ nodeIds: [] }).success).toBe(false);
    expect(CreateTagsFromTaxonomySchema.safeParse({ nodeIds: Array.from({ length: 51 }, () => A) }).success).toBe(false);
    expect(CreateTagsFromTaxonomySchema.safeParse({ nodeIds: [A] }).success).toBe(true);
  });
});
