import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: vi.fn(), profile: vi.fn(), topics: vi.fn(), findUserId: vi.fn() }));
vi.mock("../../../infrastructure/database/prisma.js", () => ({ getPrisma: () => ({ user: { findUnique: mocks.user }, academicProfile: { findUnique: mocks.profile } }) }));
vi.mock("../trend.service.js", () => ({ findUserId: mocks.findUserId }));
vi.mock("../trend.scope.js", async (importActual) => ({ ...(await importActual<object>()), itScopeTopics: mocks.topics }));

import { PROFILE_AREA_RULES, PROFILE_COMMON_RULES, PROFILE_INTEREST_RULES, SUBFIELD_NOISE_TOPIC_IDS } from "../trend.profile-map.js";
import { getPersonalScope, resolvePersonalTopics, type ProfileResearchTerms } from "../trend.profile-scope.js";
import { IT_SCOPE, type ScopeTopic } from "../trend.scope.js";

const rules = [...PROFILE_AREA_RULES, ...PROFILE_INTEREST_RULES, ...PROFILE_COMMON_RULES];
const topic = (id: string, name = id, subfieldId = "1710", subfieldName = "Information Systems"): ScopeTopic => ({ id, name, taxonomy: { openalexTopicId: id, subfieldId, subfieldName } });
/** Every topic named by a rule, plus the subfields the tests expand. */
const SCOPE: ScopeTopic[] = [
  ...[...new Set(rules.flatMap((rule) => rule.topicIds ?? []))].map((id) => topic(id, `Topic ${id}`)),
  topic("T90001", "Deep Widgets", "1702", "Artificial Intelligence"),
  topic("T13018", "Seismology and Earthquake Studies", "1702", "Artificial Intelligence"),
  topic("T90002", "Gaze Widgets", "1709", "Human-Computer Interaction"),
].filter((row, index, all) => all.findIndex((other) => other.id === row.id) === index || row.taxonomy.subfieldId !== "1710");
const profile = (value: Partial<ProfileResearchTerms>): ProfileResearchTerms => ({ areas: [], interests: [], specializations: [], keywords: [], nodes: [], ...value });
const rule = (name: string) => rules.find((item) => item.names.includes(name))!;

describe("profile topic map", () => {
  it("uses each name once, only scope subfields, and lists no topic twice in a rule", () => {
    const names = rules.flatMap((item) => item.names.map((name) => name.toLowerCase()));
    expect(new Set(names).size).toBe(names.length);
    for (const item of rules) {
      expect((item.topicIds ?? []).every((id) => /^T\d{5}$/.test(id))).toBe(true);
      expect(new Set(item.topicIds).size).toBe(item.topicIds?.length ?? 0);
      expect((item.subfieldIds ?? []).every((id) => IT_SCOPE.some((subfield) => subfield.id === id))).toBe(true);
      expect((item.topicIds?.length ?? 0) + (item.subfieldIds?.length ?? 0)).toBeGreaterThan(0);
    }
  });
});

describe("resolvePersonalTopics", () => {
  it("joins the topics of every area and interest, ignoring case", () => {
    const result = resolvePersonalTopics(profile({ areas: ["cybersecurity"], interests: ["Code Review"] }), SCOPE);
    expect(result.status).toBe("matched");
    expect(result.fields).toEqual(["cybersecurity", "Code Review"]);
    expect(result.groups).toEqual([{ name: "cybersecurity", topicIds: [...rule("Cybersecurity").topicIds!].sort() }, { name: "Code Review", topicIds: [...rule("Code Review").topicIds!].sort() }]);
    expect(result.topicIds).toEqual([...new Set([...rule("Cybersecurity").topicIds!, ...rule("Code Review").topicIds!])].sort());
  });

  it("leaves Computer Science out when the other choices give enough topics, and uses it when they do not", () => {
    const narrow = resolvePersonalTopics(profile({ areas: ["Computer Science"], interests: ["Natural Language Processing"] }), SCOPE);
    expect(narrow.fields).toEqual(["Natural Language Processing"]);
    expect(narrow.topicIds).toEqual([...rule("Natural Language Processing").topicIds!].sort());
    const wide = resolvePersonalTopics(profile({ areas: ["Computer Science"], interests: ["Code Review"] }), SCOPE);
    expect(wide.fields).toEqual(["Computer Science", "Code Review"]);
    expect(wide.topicIds).toContain("T90001");
  });

  it("knows common fields, abbreviations and Vietnamese names typed on the profile page", () => {
    for (const name of ["Machine Learning", "Deep Learning", "Knowledge Graphs", "Web Systems", "Học máy"]) {
      expect(resolvePersonalTopics(profile({ interests: [name] }), SCOPE)).toMatchObject({ status: "matched", fields: [name], unmatched: [] });
    }
    const ids = (name: string) => resolvePersonalTopics(profile({ interests: [name] }), SCOPE).topicIds;
    expect(ids("NLP")).toEqual(ids("Natural Language Processing"));
    expect(ids("an ninh mạng")).toEqual(ids("Network Security"));
    expect(ids("Công nghệ thông tin")).toEqual(ids("Computer Science"));
  });

  it("skips misfiled topics when it takes a whole subfield", () => {
    expect(SUBFIELD_NOISE_TOPIC_IDS.has("T13018")).toBe(true);
    const { topicIds } = resolvePersonalTopics(profile({ areas: ["Artificial Intelligence"] }), SCOPE);
    expect(topicIds).toContain("T90001");
    expect(topicIds).not.toContain("T13018");
  });

  it("narrows nothing below the minimum and reports fields outside IT", () => {
    expect(resolvePersonalTopics(profile({ areas: ["Chemistry"] }), SCOPE)).toEqual({ status: "too_few", fields: [], groups: [], unmatched: ["Chemistry"], topicIds: [] });
    expect(resolvePersonalTopics(profile({ areas: ["Agricultural and Biological Sciences"] }), SCOPE)).toMatchObject({ status: "too_few", topicIds: [] });
    expect(resolvePersonalTopics(profile({}), SCOPE).status).toBe("no_profile");
  });

  it("takes exact topic names and catalogue ids; free keywords that match nothing are not reported", () => {
    const result = resolvePersonalTopics(profile({
      areas: ["Cybersecurity"],
      interests: ["deep widgets"],
      keywords: ["something I typed"],
      nodes: [{ level: "topic", name: "Renamed since", externalId: "t90002" }, { level: "topic", name: "Outside IT", externalId: "T1" }],
    }), SCOPE);
    expect(result.topicIds).toEqual(expect.arrayContaining(["T90001", "T90002"]));
    expect(result.unmatched).toEqual(["Outside IT"]);
  });
});

describe("getPersonalScope", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findUserId.mockResolvedValue("user-1");
    mocks.topics.mockResolvedValue(SCOPE);
    mocks.user.mockResolvedValue({ researchInterests: ["Network Security"] });
    mocks.profile.mockResolvedValue({ expertiseAreas: ["Computer Science"], researchSpecializations: [], researchKeywords: [], researchClassification: {} });
  });

  it("reads the caller's own profile", async () => {
    await expect(getPersonalScope("sub")).resolves.toMatchObject({ status: "matched", fields: ["Network Security"] });
    expect(mocks.profile).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: "user-1" } }));
  });

  it("only uses the catalogue entries the user picked, not their parents", async () => {
    mocks.profile.mockResolvedValue({ expertiseAreas: [], researchSpecializations: [], researchKeywords: [], researchClassification: { nodeIds: ["n1"], nodes: [{ id: "n1", level: "topic", name: "Gaze Widgets", externalId: "T90002" }, { id: "n2", level: "field", name: "Education", externalId: "33" }] } });
    const { fields } = await getPersonalScope("sub");
    expect(fields).toEqual(["Network Security", "Gaze Widgets"]);
  });

  it("falls back to the whole scope for anonymous callers, unfinished profiles and an OpenAlex outage", async () => {
    await expect(getPersonalScope(undefined)).resolves.toMatchObject({ status: "anonymous", topicIds: [] });
    expect(mocks.findUserId).not.toHaveBeenCalled();
    mocks.topics.mockRejectedValueOnce(new Error("down"));
    await expect(getPersonalScope("sub")).resolves.toMatchObject({ status: "unavailable", topicIds: [] });
    mocks.profile.mockResolvedValue(null);
    mocks.user.mockResolvedValue({ researchInterests: [] });
    await expect(getPersonalScope("sub")).resolves.toMatchObject({ status: "no_profile" });
  });
});
