"""Regroup the R3 use case diagrams as the guideline asks: one overview and at most one diagram per subsystem.
Diagram 5 (UC-57..UC-68, grouped by date) is split into the subsystem diagrams; UC-52..56, UC-69 and UC-75, which
were on no diagram, are added with the actors of the R3 use case table. Diagram 6 becomes subsystem 8.
Writes the .uc.json files in place (docs worktree) and R3_UseCase_0_Overview.uc.json."""
import copy
import json
import os

SRC = r"D:\K9\lumi-gap-docs\docs\diagrams\report3"


def load(n):
    return json.load(open(os.path.join(SRC, n + ".uc.json"), encoding="utf8"))


def save(n, d):
    json.dump(d, open(os.path.join(SRC, n + ".uc.json"), "w", encoding="utf8"), ensure_ascii=False)


D5 = load("R3_UseCase_5_Added_Features")
NAME5 = {u[0]: u for u in D5["ucs"]}
LINK5 = D5["links"]
ACT5 = {a[0]: a[1] for a in D5["actors"]}
EXT5 = {e[0]: e for e in D5["exts"]}

# subsystem diagram, new title, UCs from diagram 5, extra UCs (id, name, [(actor or ext name)])
PLAN = [
    ("R3_UseCase_1a_Account_Credits", "Use Case Diagram 1 - Account, profile and credits", ["UC66"],
     [("UC52", "UC-52", "Link ORCID iD", ["User", "ORCID"])]),
    ("R3_UseCase_1b_Paper_Discovery", "Use Case Diagram 2 - Paper discovery, trends and conferences", ["UC61", "UC63"], []),
    ("R3_UseCase_2a_Reports_Gaps", "Use Case Diagram 3 - Reports, research gaps and AI paper review", [], []),
    ("R3_UseCase_2b_Projects", "Use Case Diagram 4 - Research projects", ["UC57", "UC58", "UC62"],
     [("UC55", "UC-55", "Build literature matrix and assess feasibility", ["Project member"])]),
    ("R3_UseCase_3a_Community_Lecturer", "Use Case Diagram 5 - Community, lecturer verification and mentoring", ["UC59", "UC68"],
     [("UC53", "UC-53", "Apply to mentor a project", ["Verified lecturer", "Project owner"]),
      ("UC69", "UC-69", "Report an academic profile", ["User", "Administrator"])]),
    ("R3_UseCase_3b_Submission_Review", "Use Case Diagram 6 - Submission and peer review", ["UC60"],
     [("UC54", "UC-54", "Record manuscript integrity", ["Author"])]),
    ("R3_UseCase_4_Administration", "Use Case Diagram 7 - Administration", ["UC64", "UC65", "UC67"],
     [("UC56", "UC-56", "Manage topic watches", ["Administrator", "OpenAlex"])]),
    ("R3_UseCase_6_AI_Agent", "Use Case Diagram 8 - LumiGap Agent and AI operations", [],
     [("UC75", "UC-75", "Schedule AI-written community posts", ["Administrator"])]),
]

# actor names of diagram 5 / the UC table -> how each target diagram names that role
ALIAS = {"Guest": ["Guest"], "User": ["User", "User\n(Student / Researcher)"], "Project owner": ["Project owner"],
         "Project member": ["Project member", "Author\n(project member)"], "Verified lecturer": ["Lecturer", "Verified lecturer"],
         "Author": ["Author\n(project member)"], "Administrator": ["Administrator"]}
EXT_ALIAS = {"ORCID": ("OR", "ORCID"), "OpenAlex": ("OA", "OpenAlex"), "Scheduler": ("SC", "Scheduler", "time"),
             "ccf-deadlines\ndataset": ("CC", "ccf-deadlines\ndataset")}


def actor_id(d, name):
    for a in d["actors"]:
        if a[1] in ALIAS.get(name, [name]):
            return a[0]
    new = "X" + str(len(d["actors"]))
    d["actors"].append([new, {"Verified lecturer": "Lecturer"}.get(name, name)])
    return new


def ext_id(d, name):
    spec = EXT_ALIAS[name]
    for e in d["exts"]:
        if e[1] == spec[1]:
            return e[0]
    d["exts"].append(list(spec))
    return spec[0]


summary = {}
for name, title, from5, extra in PLAN:
    d = load(name)
    d["title"] = title
    have = {u[0] for u in d["ucs"]}
    for uc in from5:
        if uc in have:
            continue
        d["ucs"].append(list(NAME5[uc]))
        for a, b in LINK5:
            if b == uc and a in ACT5:
                d["links"].append([actor_id(d, ACT5[a]), uc])
            if a == uc and b in EXT5:
                d["links"].append([uc, ext_id(d, EXT5[b][1])])
    for uid, label, nm, who in extra:
        if uid in have:
            continue
        d["ucs"].append([uid, label, nm])
        for w in who:
            if w in EXT_ALIAS:
                d["links"].append([uid, ext_id(d, w)])
            else:
                d["links"].append([actor_id(d, w), uid])
    d["links"] = [list(x) for x in dict.fromkeys(tuple(l[:2]) for l in d["links"])]
    save(name, d)
    summary[name] = d

# ---------------------------------------------------------------- overview
SUBS = [("S1", "R3_UseCase_1a_Account_Credits", "Manage account, profile and credits"),
        ("S2", "R3_UseCase_1b_Paper_Discovery", "Discover papers, trends and conferences"),
        ("S3", "R3_UseCase_2a_Reports_Gaps", "Generate reports and find research gaps"),
        ("S4", "R3_UseCase_2b_Projects", "Run research projects"),
        ("S5", "R3_UseCase_3a_Community_Lecturer", "Join the community, verify lecturers, mentor"),
        ("S6", "R3_UseCase_3b_Submission_Review", "Submit manuscripts for review"),
        ("S7", "R3_UseCase_4_Administration", "Administer the platform"),
        ("S8", "R3_UseCase_6_AI_Agent", "Use LumiGap Agent and AI operations")]
NORM = {"User\n(Student / Researcher)": "User", "Author\n(project member)": "Project member", "Verified lecturer": "Lecturer",
        "Gap validation expert\n(capability)": "User", "Community moderator\n(community role)": "User",
        "External reviewer\n(invitation token)": "External reviewer"}
ACTORS = [("G", "Guest"), ("U", "User"), ("PM", "Project member"), ("PO", "Project owner"), ("L", "Lecturer"),
          ("XR", "External reviewer"), ("AD", "Administrator")]
AID = {n: i for i, n in ACTORS}
ov = {"title": "Use Case Overview - LumiGap subsystems (UC-01..UC-75)", "ucs": [], "actors": [list(a) for a in ACTORS],
      "exts": [], "gens": [["U", "G"], ["PM", "U"], ["PO", "PM"], ["L", "U"], ["XR", "U"], ["AD", "U"]], "links": []}
exts = {}
for sid, name, label in SUBS:
    d = summary[name]
    ids = sorted(int(u[1].split()[0][3:]) for u in d["ucs"])
    ov["ucs"].append([sid, f"Subsystem {sid[1]}", label])
    used = {a for a, b in d["links"]} | {b for a, b in d["links"]}
    for a in d["actors"]:
        if a[0] in used:
            n = NORM.get(a[1], a[1])
            if n in AID:
                ov["links"].append([AID[n], sid])
    for e in d["exts"]:
        if e[0] in used:
            key = e[1].replace("\n", " ")
            eid = exts.setdefault(key, ("E%d" % len(exts), e))
            ov["links"].append([sid, eid[0]])
ov["exts"] = [[eid] + list(e[1:]) for _, (eid, e) in exts.items()]
ov["links"] = [list(x) for x in dict.fromkeys(tuple(l) for l in ov["links"])]
save("R3_UseCase_0_Overview", ov)
for n, d in summary.items():
    print(n, len(d["ucs"]), "UCs,", len(d["actors"]), "actors,", len(d["exts"]), "external")
allu = sorted({u[1].split()[0] for d in summary.values() for u in d["ucs"]}, key=lambda s: int(s[3:]))
print("UCs on diagrams:", len(allu), "missing:", [f"UC-{i:02d}" for i in range(1, 76) if f"UC-{i:02d}" not in allu])
print("overview links:", ov["links"])
