import os, sys, re, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from docbuild import Builder

HERE = os.path.dirname(os.path.abspath(__file__))
TPL = r"D:\K9\lumi-gap-docs\docs\reports\templates\SEP490_Report3_Software_Requirement_Specification_v2.docx"
OUT = sys.argv[1]
FIG = os.path.join(HERE, "fig")
D = json.loads(open(os.path.join(HERE, "r3_data.json"), encoding="utf8").read().replace("disagreement handling and adjudication", "disagreement handling by discussion (adjudication retired)").replace(", invited adjudicator", "").replace("invited adjudicator, ", "").replace("invited adjudicator", "").replace("Screening adjudication (", "Earlier screening adjudication cases, read-only (").replace("discussion or adjudication", "discussion between the two reviewers").replace("AC-54.2 A person who has not submitted a review cannot open an adjudication case (HTTP 403).", "AC-54.2 A request to open an adjudication case is refused with HTTP 409 because adjudication is retired; earlier cases can only be viewed."))
D = json.loads(json.dumps(D, ensure_ascii=False).replace("position, institution or institutional e-mail", "position or institution").replace("Position or institution changed", "Position or institution changed"))
FR = D["frs"]
from r3_new import NEW_FR, NEW_UC, NEW_UI, UI_EXTRA, NEW_BR, NEW_BRX, NEW_BR_FR, BR18_APPEND, NEW_NS, EV
for k, v in NEW_FR.items():
    FR[k] = dict(v, id=k, desc="", rules=[], normal=[], abnormal=[], data=[])
D["ucs"] = D["ucs"] + NEW_UC
D["screens"] = D["screens"] + NEW_UI
D["brs"] = [[r[0], r[1] + (BR18_APPEND if r[0] == "BR-18" else "")] for r in D["brs"]] + NEW_BR
D["nsf"] = D["nsf"] + [NEW_NS]
from r3_new2 import NEW_FR2, NEW_UC2, NEW_UI2, UI_EXTRA2, NEW_BR2, NEW_BRX2, NEW_BR_FR2, BR18_APPEND2, NEW_NS2
for k, v in NEW_FR2.items():
    FR[k] = dict(v, id=k, desc="", rules=[], normal=[], abnormal=[], data=[])
D["ucs"] = D["ucs"] + NEW_UC2
D["screens"] = D["screens"] + NEW_UI2
D["brs"] = [[r[0], r[1] + (BR18_APPEND2 if r[0] == "BR-18" else "")] for r in D["brs"]] + NEW_BR2
D["nsf"] = D["nsf"] + [NEW_NS2]
from r3_new3 import NEW_FR3, FR_EXT3, GWT_EXT3, NEW_UC3, NEW_UI3, UI_EXTRA3, NEW_BR3, NEW_BRX3, NEW_BR_FR3, NEW_NS3, AUTH_FULL, NEW_AUTH3
for k, v in NEW_FR3.items():
    FR[k] = dict(v, id=k, desc="", rules=[], normal=[], abnormal=[], data=[])
for k, (extra, acs) in FR_EXT3.items():
    FR[k] = dict(FR[k], summary=FR[k]["summary"].rstrip() + extra, ac=list(FR[k]["ac"]) + acs)
D["ucs"] = D["ucs"] + NEW_UC3
D["screens"] = D["screens"] + NEW_UI3
D["brs"] = D["brs"] + NEW_BR3

BR_ONE = {
    "BR-01": "Research workflows (reports, gaps, closure, projects, submissions, reviews, manuscripts, bookmarks, re-rank) require an ACTIVE account and a verified e-mail, except for administrators, and are otherwise refused with HTTP 403 EMAIL_VERIFICATION_REQUIRED.",
    "BR-02": "Administrative operations require systemRole ADMIN.",
    "BR-03": "Credit costs are: semantic search 0, AI re-rank 5, fast report 20, standard report 50, deep report 100, gap analysis 30, research directions 15, gap closure check 10, project chat message 1, paper request 100, AI paper review 10 with the system key or 3 with a personal key, mentor assessment 5, and format check 2 (defined in credits/credit-policy.ts but not charged in code).",
    "BR-04": "A charge is idempotent per idempotency key and a refund happens at most once per charged transaction.",
    "BR-05": "Plain semantic search uses no LLM and is free.",
    "BR-18": "Paper screening reviews stay independent until both reviewers have submitted, a disagreement is settled only by discussion in which each of the two reviewers confirms their own conclusion (adjudication by a third person is retired and earlier adjudication cases are read-only), and AI suggestions stay advisory (FR-54).",
    "BR-47": "A project has at most 2 mentor slots, counted over active mentors and pending invitations together (mentorshipPolicy in mentorship-positions.ts).",
    "BR-48": "A user sends at most ACADEMIC_RELATIONSHIP_REQUEST_LIMIT (default 10) mentor requests per hour, an invitation sent by the project to a lecturer expires after 7 days (mentorshipPolicy.expiryDays), and a proposal sent by a lecturer to a project has no expiry date.",
}
BR_SPLIT = [
    ["BR-60", "Only the roles USER and ADMIN exist in the access token.", "BR-02", ("Fact", "Team policy; auth token claims", "Hard", "–")],
    ["BR-61", "The last active administrator cannot be demoted or disabled.", "BR-02", ("Constraint", "Team policy; admin users service", "Hard", "–")],
    ["BR-62", "A new user receives INITIAL_USER_CREDITS (1000) credits.", "BR-04", ("Computation", "Team policy; credits service", "Hard", "–")],
    ["BR-63", "A top-up converts 1 credit = 100 VND, with a minimum of 10,000 VND and an amount that is a multiple of 100.", "BR-04", ("Computation", "Team policy; PayOS top-up", "Hard", "–")],
    ["BR-64", "LLM re-rank is opt-in, requires sign-in, charges 5 credits only on a cache miss, re-scores a fixed pool of 20 candidates and falls back to the vector order with a refund on failure.", "BR-05", ("Constraint", "Team policy; search re-rank service", "Hard", "On re-rank failure the vector order is returned and credits are refunded.")],
    ["BR-65", "In team screening mode two assigned reviewers reach a joint decision, Include or Exclude, where an exclusion needs a valid exclusion criterion and asking for more information leaves the round unresolved.", "BR-18", ("Constraint", "Team method (screening protocol)", "Hard", "–")],
    ["BR-66", "A round that cannot reach agreement can be closed as unresolved only when both reviewers confirm the closure.", "BR-18", ("Constraint", "Team method (screening protocol)", "Hard", "–")],
    ["BR-67", "The project owner can switch a team-screening round to one reviewer only when the project has exactly one eligible member, the protocol is not a systematic review or two-stage screening, and no decision has been submitted.", "BR-18", ("Constraint", "Team method; screening.service.ts adoptSoloWorkflow", "Hard", "–")],
]
D["brs"] = [[r[0], BR_ONE.get(r[0], r[1])] for r in D["brs"]] + [[x[0], x[1]] for x in BR_SPLIT]
D["nsf"] = D["nsf"] + NEW_NS3
from r3_new4 import NEW_FR4, NEW_UC4, NEW_UI4, UI_EXTRA4, NEW_BR4, NEW_BRX4, NEW_BR_FR4, NEW_NS4, NEW_AUTH4, NEW_MSG4
for k, v in NEW_FR4.items():
    FR[k] = dict(v, id=k, desc="", rules=[], normal=[], abnormal=[], data=[])
D["ucs"] = D["ucs"] + NEW_UC4
D["screens"] = D["screens"] + NEW_UI4
D["brs"] = D["brs"] + NEW_BR4
import json as _json
from r3_new5 import FR_EXT5, FR_FIX5, UC_FIX5, BR_FIX5
for k, (extra, acs) in FR_EXT5.items():
    FR[k] = dict(FR[k], summary=FR[k]["summary"].rstrip() + extra, ac=list(FR[k]["ac"]) + acs)
for k, f, o, n in FR_FIX5:
    v = FR[k][f]
    assert o in _json.dumps(v, ensure_ascii=False), (k, f, o)
    FR[k] = dict(FR[k], **{f: (v.replace(o, n) if isinstance(v, str) else [x.replace(o, n) for x in v])})
for u, o, n in UC_FIX5:
    D["ucs"] = [[c.replace(o, n) if isinstance(c, str) else c for c in r] if r and r[0] == u else r for r in D["ucs"]]
_BRFIX5 = BR_FIX5
from r3_new6 import NEW_FR6, FR_EXT6, NEW_UC6, NEW_UI6, NEW_BR6, NEW_BRX6, NEW_BR_FR6, NEW_NS6, NEW_AUTH6, NEW_MSG6, FR_FIX6, BR_TEXT6, UC_FIX6
for k, fld, o, n in FR_FIX6:
    v = FR[k][fld]
    assert (o in v) if isinstance(v, str) else any(o in x for x in v), (k, fld, o[:40])
    FR[k] = dict(FR[k], **{fld: (v.replace(o, n) if isinstance(v, str) else [x.replace(o, n) for x in v])})
D["brs"] = [[r[0], BR_TEXT6.get(r[0], r[1])] + list(r[2:]) for r in D["brs"]]
for u, o, n in UC_FIX6:
    assert any(r and r[0] == u and o in r for r in D["ucs"]), (u, o[:40])
    D["ucs"] = [[c.replace(o, n) if isinstance(c, str) else c for c in r] if r and r[0] == u else r for r in D["ucs"]]
for k, v in NEW_FR6.items():
    FR[k] = dict(v, id=k, desc="", rules=[], normal=[], abnormal=[], data=[])
for k, (extra, acs) in FR_EXT6.items():
    FR[k] = dict(FR[k], summary=FR[k]["summary"].rstrip() + extra, ac=list(FR[k]["ac"]) + acs)
D["ucs"] = D["ucs"] + NEW_UC6
D["screens"] = D["screens"] + NEW_UI6
D["brs"] = D["brs"] + NEW_BR6
D["nsf"] = D["nsf"] + NEW_NS6
D["msgs"] = D["msgs"] + NEW_MSG6
D["nsf"] = D["nsf"] + NEW_NS4
from r3_new7 import FR_EXT7, NEW_BR7, NEW_BRX7, NEW_BR_FR7, NEW_NS7
for k, (extra, acs) in FR_EXT7.items():
    FR[k] = dict(FR[k], summary=FR[k]["summary"].rstrip() + extra, ac=list(FR[k]["ac"]) + acs)
D["brs"] = D["brs"] + NEW_BR7
D["nsf"] = D["nsf"] + NEW_NS7
D["msgs"] = D["msgs"] + NEW_MSG4
from r3_new8 import FR_FIX8, FR_EXT8, BRX_FIX8, ACTOR_FIX8, UC14_PRE_FIX8
for k, fld, o, n in FR_FIX8:
    v = FR[k][fld]
    assert (o in v) if isinstance(v, str) else any(o in x for x in v), (k, fld, o[:40])
    FR[k] = dict(FR[k], **{fld: (v.replace(o, n) if isinstance(v, str) else [x.replace(o, n) for x in v])})
from r3_new8 import NEW_FR8, BR_FIX8, NEW_BR8, NEW_BRX8, NEW_BR_FR8, NEW_UC8, NEW_UI8, UI_FIX8, NEW_NS8, NEW_MSG8, NEW_AUTH8
for k, v in NEW_FR8.items():
    FR[k] = dict(v, id=k, desc="", rules=[], normal=[], abnormal=[], data=[])
for k, (extra, acs) in FR_EXT8.items():
    FR[k] = dict(FR[k], summary=FR[k]["summary"].rstrip() + extra, ac=list(FR[k]["ac"]) + acs)
for b, o, n in BR_FIX8:
    assert any(r[0] == b and o in r[1] for r in D["brs"]), (b, o)
    D["brs"] = [[r[0], r[1].replace(o, n)] + list(r[2:]) if r[0] == b else r for r in D["brs"]]
for u, o, n in UI_FIX8:
    assert any(r[0] == u and o in r[3] for r in D["screens"]), (u, o)
    D["screens"] = [r[:3] + [r[3].replace(o, n)] + r[4:] if r[0] == u else r for r in D["screens"]]
D["brs"] = D["brs"] + NEW_BR8
D["ucs"] = D["ucs"] + NEW_UC8
D["screens"] = D["screens"] + NEW_UI8
D["nsf"] = D["nsf"] + NEW_NS8
D["msgs"] = D["msgs"] + NEW_MSG8
from r3_new9 import FR_EXT9, NEW_FR9, NEW_BR9, NEW_BRX9, NEW_BR_FR9, NEW_UC9, NEW_UI9, NEW_MSG9, NEW_AUTH9
for k, v in NEW_FR9.items():
    FR[k] = dict(v, id=k, desc="", rules=[], normal=[], abnormal=[], data=[])
for k, (extra, acs) in FR_EXT9.items():
    FR[k] = dict(FR[k], summary=FR[k]["summary"].rstrip() + extra, ac=list(FR[k]["ac"]) + acs)
D["brs"] = D["brs"] + NEW_BR9
D["ucs"] = D["ucs"] + NEW_UC9
D["screens"] = D["screens"] + NEW_UI9
D["msgs"] = D["msgs"] + NEW_MSG9
from r3_new10 import FR_EXT10, NEW_FR10, NEW_BR10, NEW_BRX10, NEW_BR_FR10, NEW_UC10, NEW_AUTH10
for k, v in NEW_FR10.items():
    FR[k] = dict(v, id=k, desc="", rules=[], normal=[], abnormal=[], data=[])
for k, (extra, acs) in FR_EXT10.items():
    FR[k] = dict(FR[k], summary=FR[k]["summary"].rstrip() + extra, ac=list(FR[k]["ac"]) + acs)
D["brs"] = D["brs"] + NEW_BR10
D["ucs"] = D["ucs"] + NEW_UC10
from r3_new11 import (NEW_FR11, GWT11, FR_FIX11, FR_EXT11, NEW_BR11, NEW_BRX11, NEW_BR_FR11, BR_FIX11, BR09_EXC11, NEW_UC11,
                      UC_FIX11, NEW_AUTH11, GAP_LIFECYCLE11, GAP_FORBIDDEN11)
for k, fld, o, n in FR_FIX11:
    assert o in FR[k][fld], (k, fld, o)
    FR[k] = dict(FR[k], **{fld: FR[k][fld].replace(o, n)})
for k, v in NEW_FR11.items():
    FR[k] = dict(v, id=k, desc="", rules=[], normal=[], abnormal=[], data=[])
for k, (extra, acs) in FR_EXT11.items():
    FR[k] = dict(FR[k], summary=FR[k]["summary"].rstrip() + extra, ac=list(FR[k]["ac"]) + acs)
for b_, o, n in BR_FIX11:
    assert any(r[0] == b_ and o in r[1] for r in D["brs"]), (b_, o)
    D["brs"] = [[r[0], r[1].replace(o, n)] + list(r[2:]) if r[0] == b_ else r for r in D["brs"]]
for u, o, n in UC_FIX11:
    assert any(r and r[0] == u and o in r for r in D["ucs"]), (u, o)
    D["ucs"] = [[c.replace(o, n) if isinstance(c, str) else c for c in r] if r and r[0] == u else r for r in D["ucs"]]
D["brs"] = D["brs"] + NEW_BR11
D["ucs"] = D["ucs"] + NEW_UC11
F = lambda n: os.path.join(FIG, n)


def frnums(text):
    """FR ids mentioned in text, expanding 'FR-14 to FR-16'."""
    out = set()
    for a, b in re.findall(r"FR-(\d+) to FR-(\d+)", text):
        out |= {f"FR-{i:02d}" for i in range(int(a), int(b) + 1)}
    out |= {f"FR-{int(x):02d}" for x in re.findall(r"FR-(\d+)", text)}
    return out


def key(x):
    return int(re.sub(r"\D", "", x))


def ids(s):
    return ", ".join(sorted(s, key=key)) if s else "–"


# ---------------- workflow and priority
WF = {"WF-01": ["FR-14", "FR-15", "FR-16"], "WF-02": ["FR-17", "FR-18", "FR-19", "FR-92", "FR-93"],
      "WF-03": ["FR-48", "FR-49", "FR-50", "FR-51"], "WF-04": ["FR-43", "FR-44", "FR-45"]}
SUPPORT = ["FR-31", "FR-32", "FR-33"]
FR_WF = {f: w for w, fs in WF.items() for f in fs}
MUST = set(FR_WF) | set(SUPPORT) | {"FR-01", "FR-02", "FR-03", "FR-04", "FR-05"}


def priority(fid):
    if fid in MUST:
        return "Must"
    return "Could" if FR[fid]["status"] == "Partial" else "Should"


# ---------------- BR -> FR (by topic, checked against the rule texts)
BR_FR = {
    "BR-01": ["FR-14", "FR-15", "FR-17", "FR-21", "FR-22", "FR-48"], "BR-02": ["FR-36", "FR-37", "FR-38", "FR-39", "FR-45"],
    "BR-03": ["FR-07", "FR-13", "FR-15", "FR-17", "FR-19", "FR-21", "FR-25", "FR-29", "FR-77"], "BR-04": ["FR-16", "FR-31", "FR-32"],
    "BR-05": ["FR-07"], "BR-06": ["FR-15", "FR-17"], "BR-07": ["FR-15", "FR-16", "FR-17", "FR-19", "FR-25", "FR-29"],
    "BR-08": ["FR-17"], "BR-09": ["FR-20"], "BR-10": ["FR-22", "FR-24"], "BR-11": ["FR-47", "FR-57"],
    "BR-12": ["FR-49", "FR-50", "FR-51"], "BR-13": ["FR-43", "FR-44", "FR-45"], "BR-14": ["FR-41", "FR-42"],
    "BR-15": ["FR-13", "FR-37"], "BR-16": ["FR-33"], "BR-17": ["FR-52"], "BR-18": ["FR-54"], "BR-19": ["FR-55"],
    "BR-20": ["FR-27"], "BR-21": ["FR-56"], "BR-22": ["FR-59"],
}
BR_FR.update(NEW_BR_FR)
BR_FR.update(NEW_BR_FR2)
BR_FR.update(NEW_BR_FR3)
BR_FR.update(NEW_BR_FR4)
BR_FR.update(NEW_BR_FR6)
BR_FR.update(NEW_BR_FR7)
BR_FR.update(NEW_BR_FR8)
BR_FR.update(NEW_BR_FR9)
BR_FR.update(NEW_BR_FR10)
BR_FR.update(NEW_BR_FR11)
BR_FR["BR-27"] = BR_FR["BR-27"] + ["FR-92"]
BR_FR["BR-01"] = BR_FR["BR-01"] + ["FR-85"]
BR_FR["BR-03"] = BR_FR["BR-03"] + ["FR-85"]
BR_FR.update({k: BR_FR["BR-11"] for k in ("BR-47", "BR-48", "BR-49")})
BR_FR.update({k: BR_FR["BR-12"] for k in ("BR-50", "BR-51", "BR-52")})
BR_FR.update({k: BR_FR["BR-14"] for k in ("BR-53", "BR-54", "BR-55", "BR-56", "BR-57")})
BR_FR.update({x[0]: BR_FR[x[2]] for x in BR_SPLIT})
FR_BR = {}
for br, fs in BR_FR.items():
    for f in fs:
        FR_BR.setdefault(f, set()).add(br)

# ---------------- UC <-> FR, UI <-> FR
UC_FR, FR_UC = {}, {}
for row in D["ucs"]:
    uid = row[0]
    UC_FR[uid] = frnums(row[3])
    for f in UC_FR[uid]:
        FR_UC.setdefault(f, set()).add(uid)
UI_FR, FR_UI = {}, {}
_UI_EXTRA = {k: UI_EXTRA.get(k, []) + UI_EXTRA2.get(k, []) + UI_EXTRA3.get(k, []) for k in set(UI_EXTRA) | set(UI_EXTRA2) | set(UI_EXTRA3)}
for row in D["screens"]:
    uid = f"UI-{int(row[0]):02d}"
    UI_FR[uid] = frnums(row[3]) | set(_UI_EXTRA.get(uid, []))
    for f in UI_FR[uid]:
        FR_UI.setdefault(f, set()).add(uid)
UI_FR["UI-20"] |= {"FR-92", "FR-93"}  # project workspace, Research gaps tab
for f in ("FR-92", "FR-93"):
    FR_UI.setdefault(f, set()).add("UI-20")

# ---------------- requirement statements
IRREG = {"Lists,": "list,", "Proposes,": "propose,", "Approves,": "approve,"}


def shall(fid):
    s = FR[fid]["summary"].strip()
    first = re.split(r"(?<!e\.g\.)(?<!i\.e\.)(?<=[.;])\s", s)[0].rstrip(".;")
    w, _, rest = first.partition(" ")
    if w in IRREG:
        base = IRREG[w]
    elif re.match(r"^[A-Z][a-z]+(ies|ses|shes|ches|xes|s)$", w) and w not in ("Users", "Administrators", "Members", "Structured", "Collaborative", "Public", "Pending"):
        lw = w.lower()
        base = lw[:-3] + "y" if lw.endswith("ies") else lw[:-2] if lw.endswith(("sses", "shes", "ches", "xes")) else lw[:-1]
    else:
        t = FR[fid]["title"]
        return f"The system shall allow its users to {t[0].lower() + t[1:]}. {first}."
    rest = re.sub(r"(,|\band|\bor) (" + "|".join(VERBS) + r")\b", lambda m: m.group(1) + " " + VERBS[m.group(2)], base + " " + rest)
    return f"The system shall {rest}."


VERBS = {"sends": "send", "returns": "return", "lets": "let", "maintains": "maintain", "approves": "approve", "joins": "join",
         "leaves": "leave", "manages": "manage", "writes": "write", "stores": "store", "adds": "add", "creates": "create",
         "marks": "mark", "queues": "queue", "charges": "charge", "refunds": "refund", "shows": "show", "deletes": "delete",
         "enqueues": "enqueue", "notifies": "notify", "validates": "validate", "rejects": "reject", "computes": "compute",
         "verifies": "verify", "issues": "issue", "revokes": "revoke", "lists": "list", "keeps": "keep", "sets": "set",
         "links": "link", "exchanges": "exchange", "screens": "screen", "records": "record", "plans": "plan", "controls": "control",
         "requests": "request", "removes": "remove", "checks": "check", "updates": "update", "changes": "change", "calls": "call",
         "credits": "credit", "maintains": "maintain", "rejects": "reject", "approves": "approve", "joins": "join", "leaves": "leave", "manages": "manage", "creates": "create", "stores": "store", "enqueues": "enqueue", "charges": "charge", "queues": "queue", "refunds": "refund", "deletes": "delete", "marks": "mark", "returns": "return", "sends": "send", "lets": "let"}


# Given/When/Then acceptance for Must requirements (derived from the verified AC-xx.y of the previous SRS)
GWT = {
    "FR-01": "Given a guest on Register, when they submit a 9-character password, then HTTP 400 is returned (AC-01.1). Given an existing e-mail, when they register, then HTTP 409 is returned and no row is created (AC-01.2). Given valid data, when they register, then the account has 1000 credits (AC-01.3).",
    "FR-02": "Given a wrong password or an unknown e-mail, when the guest signs in, then HTTP 401 with the same message is returned (AC-02.1). Given a SUSPENDED account, when it signs in, then HTTP 403 is returned (AC-02.2).",
    "FR-03": "Given a refresh token already used once, when it is used again, then HTTP 401 is returned and the newer token stops working (AC-03.1). Given a user who logged out, when the old refresh token is used, then HTTP 401 is returned (AC-03.2).",
    "FR-04": "Given a Google identity with email_verified=false, when the guest completes Google sign-in, then HTTP 401 is returned (AC-04.1).",
    "FR-05": "Given a consumed verification token, when it is reused, then HTTP 400 is returned (AC-05.1). Given a used reset token, when it is used again, then it is rejected (AC-05.2).",
    "FR-14": "Given a signed-in user with a verified e-mail, when they preview evidence, then at most maxEvidencePapers papers are returned and 0 credits are debited (AC-14.1). Given a query with no evidence, when they preview, then the warning MSG21 is returned (AC-14.2). Given a paper outside the project, when it is selected, then HTTP 400 is returned (AC-14.3).",
    "FR-15": "Given enough credits, when the user creates a standard report, then 50 credits are debited and the report is queued with one job (AC-15.1). Given insufficient credits, when they create a report, then HTTP 400 is returned and no report row exists (AC-15.2). Given 10 reports created in the last hour, when an 11th is created, then HTTP 429 is returned (AC-15.3). Given 2 reports in progress, when a third is created, then HTTP 429 is returned (AC-15.4).",
    "FR-16": "Given a report that failed permanently, when the failure is handled, then the balance equals the balance before the request (AC-16.1). Given the failure handler runs twice, when the ledger is checked, then credits were refunded once (AC-16.2).",
    "FR-17": "Given enough credits, when the user starts a gap analysis, then 30 credits are debited and the analysis is queued (AC-17.1). Given 10 analyses in the last hour, when an 11th is started, then HTTP 429 is returned (AC-17.2). Given selected mode with 2 papers, when the analysis is started, then HTTP 400 is returned (AC-17.3).",
    "FR-18": "Given an analysis with status ready, when the owner retries it, then the request is rejected and the status is unchanged (AC-18.1).",
    "FR-19": "Given directions already cached for a gap, when the user requests them again, then the balance is unchanged (AC-19.1).",
    "FR-20": "Given a gap under validation, when two experts vote VALIDATE without a blocking vote, then the gap is VALIDATED (AC-20.1); when two vote REJECT, then it is REJECTED (AC-20.2). Given a user without GAP_VALIDATION, when they vote, then HTTP 403 is returned and no vote is stored (AC-20.3). Given a verified lecturer with no conflict with the project, when they open the validation queue and vote, then the vote is stored without any manual grant (AC-20.4).",
    "FR-31": "Given users A and B, when B requests credit data, then A's balance and transactions are never returned (AC-31.1). Given a new user, when the balance is read, then it is 1000 credits (AC-31.2).",
    "FR-32": "Given a top-up of 9,900 VND, when the link is requested, then it is rejected; given 10,000 VND, then a pending order with 100 credits is created (AC-32.1). Given 10,050 VND, when the link is requested, then it is rejected (AC-32.2).",
    "FR-33": "Given a webhook with a forged signature, when it arrives, then HTTP 400 is returned and no balance changes (AC-33.1). Given the same valid webhook twice, when both are processed, then credits are added once (AC-33.2).",
    "FR-43": "Given a PENDING verification request, when the lecturer submits another, then HTTP 409 is returned (AC-43.1). Given a DOCX evidence file, when it is uploaded, then it is rejected (AC-43.2).",
    "FR-44": "Given a PENDING request, when the user changes the institution, then the request becomes INVALIDATED (AC-44.1); when only the bio changes, then no evidence changes (AC-44.2).",
    "FR-45": "Given a PENDING request, when the administrator approves, asks for more information or rejects, then the status becomes VERIFIED, NEEDS_MORE_INFORMATION or REJECTED (AC-45.1). Given a non-admin, when they decide, then HTTP 403 is returned (AC-45.2).",
    "FR-48": "Given a project member, when they create a submission, then its status is submitted and no AI job runs (AC-48.1). Given a COMPLETED pre-review, when the status is read, then it is ready_for_review (AC-48.2). Given 5 pre-review requests in the last hour, when a 6th is made, then HTTP 429 is returned (AC-48.3).",
    "FR-49": "Given a submission, when the author requests review, then the request is REQUESTED and the submission is under_review (AC-49.1). Given a request past expiresAt, when the reviewer accepts, then it is EXPIRED and cannot be accepted; only the invited reviewer can accept (AC-49.2).",
    "FR-51": "Given a review template, when a rubric criterion without levels is saved, then HTTP 400 is returned (AC-51.1).",
    "FR-50": "Given an accepted request, when the reviewer saves a draft, then it is IN_REVIEW (AC-50.1). When they submit MAJOR_REVISION, then it is REVISION_REQUESTED; when they submit STRONG, then it is COMPLETED (AC-50.2). Given REVISION_REQUESTED, when the author resubmits, then it is RESUBMITTED (AC-50.3).",
}
GWT.update(GWT11)
for k in MUST:
    if k not in GWT:
        GWT[k] = " ".join(FR[k]["ac"])
missing_gwt = sorted(k for k in MUST if k not in GWT)


for _k, _v in GWT_EXT3.items():
    GWT[_k] = GWT[_k] + _v


def acceptance(fid):
    return GWT[fid] if fid in MUST else " ".join(FR[fid]["ac"])


# ---------------- build
b = Builder(TPL)
b.cover("– Ho Chi Minh, November 2026 –")
b.record_of_changes([
    ["24 Sep 2026", "A", "Nguyen Duc Hoang", "Completed Report 3 for LumiGap: actors, use cases, functional requirements FR-01..FR-53, non-functional requirements, business rules and messages."],
    ["21 Oct – 05 Nov 2026", "M", "Nguyen Duc Hoang", "Review 2 update: requirements re-verified against the code (commits ab1a6c5, c006ee1, ca8fe4d); FR-54..FR-58 added; NFRs given metrics and thresholds. FR-59 For you feed added (main 38bd889)."],
    ["16 Nov 2026", "A, M, D", "Nguyen Duc Hoang", "Restructured to the SEP490 Report 3 template v2 (ISO/IEC 29110, ISO/IEC/IEEE 29148): business glossary; actor table with type and frequency; business rules moved to section 3 with type, source, enforcement and a decision table; overall business flow added; full use-case specifications kept only for the core workflows; FR table with MoSCoW priority and Given/When/Then criteria for Must requirements; role x function matrix; entity lifecycles (moved from Report 4); non-screen functions NS-01..NS-17; AI feature requirements AI-01..AI-06; UI-01..UI-35 table and screen flows (per-screen screenshots removed); external interfaces incl. ORCID; quality requirements reduced to eight NFRs; constraints; traceability BR -> UC -> FR -> UI. Requirement content unchanged from the verified version (main 38bd889); features added later are listed as not yet specified. Core workflows reduced to WF-01..WF-04; credit top-up through PayOS (former WF-05) is a supporting flow. FR-31..FR-33 stay Must."],
    ["17–18 Nov 2026", "A, M", "Nguyen Duc Hoang", "Mobile app added: UI-38..UI-52 mobile screens with a screen flow, mobile client in external interfaces, constraint C-01 updated. Code re-checked on main 0be3737: FR-60..FR-65, UC-52..UC-56, BR-23..BR-28, UI-36..UI-37 and NS-18 added for ORCID linking, mentorship applications, manuscript integrity and AI acceptance, literature matrix with limitations and feasibility, and topic watches; team screening mode added to BR-18 and FR-54; application messages table added. Mobile screens UI-53..UI-56 added for main 59f3fe4 (PR #97): community tab and forum, project invitations, review center; five-tab navigation."],
    ["25–28 Nov 2026", "A, M", "Nguyen Duc Hoang", "Code re-checked on main 40b22ffc: FR-66..FR-71, UC-57..UC-62, BR-29..BR-33, UI-57..UI-58 and NS-19 added (project and manuscript Trash, mentor workspace and supervision roles, mentor scientific review, trend analysis phase 2 with emerging keywords and followed topics, Kanban task board); unresolved closure added to BR-18. Code re-checked on main 8f638288 (no new migration): FR-68 adds AC-68.4 (status counts, read-only items of archived or completed projects); FR-69 adds AC-69.4 (SUGGESTION items need no response) and AC-69.5 (shared integrity checklist); running system link moved to lumigap.io.vn."],
    ["30 Nov – 03 Dec 2026", "A, M, D", "Nguyen Duc Hoang", "Code re-checked on main 15d04066 (18 new migrations): FR-72..FR-77, UC-63..UC-68, BR-34..BR-46 (one rule per BR), UI-59..UI-62, NS-20..NS-21 and use case diagram 5 added (conferences and submission advice, conference catalogue and discovery, platform API key pool, ORCID import and recovery, suggested tags, two-way mentorship); AC-05.3, AC-25.2, AC-39.2, AC-55.3 and AC-69.6 added; ccf-deadlines added to the external interfaces; role x function matrix corrected (marks had moved one column to the left). Code re-checked on main 7e66d811: mobile screens UI-63..UI-67 added (onboarding, submissions list, public profile, credits, conferences) and UI-38, UI-53 extended; mobile screen flow redrawn; push services (FCM) added to the external interfaces; AC-34.2 (device tokens and push) and the knowledge-embedding key purpose (AC-74.4) added; screen flows show UI ids, an entry point, route-guard conditions in [ ] and the new screens UI-59..UI-62, with a separate colour for screens drawn in another diagram; use case diagram 5 added. Use case diagrams mark external systems with the stereotype «system». Code re-checked on main 471cffb1: ORCID recovery was removed from the code, so FR-75 and UC-66 keep only the public-record import, BR-36 now states the one-account rule for an ORCID iD (HTTP 409), BR-42 and UI-62 are withdrawn and the admin screen flow and use case diagram 5 are redrawn. Checklist review: BR-11, BR-12 and BR-14 split into one-rule BRs (BR-47..BR-57); academic profile reports added (FR-78, UC-69, UI-68, BR-58, BR-59; code on main 471cffb1); FR-43, FR-45 and BR-13 follow the lecturer-verification rules of 471cffb1 (proven institutional mailbox, administrator assessment); UI-66 tops up through PayOS. FR-44, BR-13, WF-04, UC-37 and the VerificationEvidence transitions follow the code of main 471cffb1: only a change of position or institution invalidates pending evidence; an institutional e-mail change resets the e-mail verification (DFID-03). Aligned with the code of main 471cffb1: BR-18, UC-46, FR-54 and UI-30 no longer describe adjudication as a current step (retired in code; earlier cases read-only); BR-47 counts 2 mentor slots over active and pending together; BR-48 states the 7-day expiry of project invitations and no expiry for lecturer proposals. BR-01..BR-05 and BR-18 rewritten as one-sentence rules; the extra rules are now BR-60..BR-67 (BR-67: switching a team-screening round to one reviewer, from main 471cffb1); BR-42 shown as withdrawn in the traceability table."],
    ["04 Dec 2026", "A", "Nguyen Duc Hoang", "Code re-checked on main fc7b4d98 (PRs #168, #169, #170): LumiGap Agent and the admin AI operations center added as FR-79..FR-83, UC-70..UC-74, UI-69..UI-72, BR-68..BR-75, NS-22, MSG46..MSG49, two rows of the role x function matrix and use case diagram 6. PRs #156-#167 reviewed against this report: FR-40 (votes replaced by LIKE reactions for the Helpful count), FR-42 (KEEP_HIDDEN; one decision closes every live report on the content), FR-45 (5-minute review claim), FR-77 (paid AI mentor assessment, one message thread per invitation) and BR-03 (mentor assessment 5 credits) updated; the user interface redesign changes no requirement."],
    ["04 Dec 2026", "A, M", "Nguyen Duc Hoang", "Code re-checked on main 2d16e2b5 (PRs #171 to #177): scheduled AI community posts added as FR-84, UC-75, UI-73, BR-76..BR-78, NS-23, MSG50..MSG51 and one row of the role x function matrix; FR-11 extended with topic search, sorting by slope or name, the fastest riser over all tested topics, January without year-only works and primary-topic papers (AC-11.6). FR-68, BR-31 and UC-59 corrected: supervision role proposals were retired on main fe2255c1 (30/11/2026) and are refused with HTTP 409; FR-43 corrected: affiliation requests by document were retired on main e9828fb9 (29/11/2026)."],
    ["05 Dec 2026", "M", "Nguyen Duc Hoang", "Code re-checked on main a81873c5 (PR #179): FR-69 adds a section excerpt with a one-hour preview (AC-69.7, AC-69.8). The prototype note states that no Figma file was produced."],
    ["05 Dec 2026", "M", "Nguyen Duc Hoang", "Diagrams aligned with the Report 3 guideline: one use case overview of the eight subsystems added and the use cases regrouped into at most one diagram per subsystem (the former diagram 5 of UC-57..UC-68 is split by subsystem; UC-52..UC-56, UC-69 and UC-75, which were on no diagram, are drawn, so all 75 use cases are on a diagram); one screen flow overview of the web application added, the eight detailed web screen flows are labelled as its enlargements."],
    ["05 Dec 2026", "M", "Nguyen Duc Hoang", "Section 4.1 aligned with the guideline (one overall flow and one activity diagram per core workflow): WF-01..WF-04 redrawn as one swimlane activity diagram each from the code on main a81873c5, replacing eight figures drawn at main 38bd889; the two credit top-up activity figures removed, the supporting flow stays as text."],
    ["06 Dec 2026", "M", "Nguyen Duc Hoang", "Code re-checked on main 35f91428 (2 new migrations): FR-69 adds mentor guidance without a template, the three feedback outcomes and the formal assessment purpose (AC-69.9..AC-69.12); FR-32 and FR-33 add the link expiry, sync and cancel of an order and the expiry sweep (AC-32.3, AC-33.3..AC-33.5), UC-26 updated; FR-80 adds the confirm-first administrator operations (AC-80.5, AC-80.6); FR-82 adds the extra read tools of the operations assistant and the alert notifications (AC-82.5); BR-79..BR-85 and NS-24..NS-25 added. The unified contribution list of the project workspace changes the screen only; no requirement changed. Tests were not re-run for this baseline."],
    ["07 Dec 2026", "A, M", "Nguyen Duc Hoang", "Code re-checked on main 63a7ea51 (11 new migrations): verified lecturers receive GAP_VALIDATION, so FR-20 changes from Partial to Implemented (AC-20.4, conflict-of-interest rule) and BR-09, the gap validation expert actor and UC-14 are updated; research briefs added as FR-85, UC-76, UI-74..UI-75, BR-86..BR-87, NS-27, MSG52..MSG53; the trend forecast added as FR-86, UC-77, BR-88, NS-26, with FR-11 (three tabs) and UI-04 extended; BR-03 adds research brief questions (5 credits); account invitations and activation (FR-36 extended, FR-87), research outputs and publication attempts (FR-88), project completion and reopening (FR-89), leaving a project and ownership transfer (FR-24), mentor task assignment, chat inbox and mentorship closeout (FR-68, FR-77), integrity appeals (FR-56), gap revision, research question and scope-bound closure checks (FR-17, FR-20, FR-21) and manuscript GitHub binding and research sources (FR-27) added as UC-78..UC-81, UI-76..UI-77, BR-89..BR-92, MSG54..MSG55; seven rows of the role x function matrix added."],
    ["08 Dec 2026", "A, M", "Nguyen Duc Hoang", "Code re-checked on main 85fd442e (PRs #204 to #210, no new migrations): FR-90 (re-screening proposals) and FR-91 (integrity tools on a review assignment), UC-82..UC-83, BR-93..BR-94 and two rows of the role x function matrix added; FR-62 extended with tool-assisted DOI checks; Crossref added to the external interfaces (already called for DOI lookup since FR-88; the former note that no code used it was wrong)."],
    ["08 Dec 2026", "A, M", "Nguyen Duc Hoang", "Code re-checked on main 03a03b5c: WF-02 renamed Discover and assess research gaps; the project team records team support before a research question is derived, and expert validation is optional. Added FR-92 (assess a gap candidate and record team support), FR-93 (derive a research question), UC-84..UC-85, BR-95..BR-97, two rows of the role x function matrix and the ResearchGap assessment lifecycle (section 4.4); FR-20 and UC-14 marked optional and FR-20 moved from Must to Should (still Implemented); BR-08, BR-09, the glossary and AI-02 updated; Figures 1 and 3 redrawn. Checklist fixes: BR-89 and BR-90 written as one sentence each; Crossref and push services added to the actor table; the external interfaces table aligned with the context diagram of Report 1 (client applications and internal services moved to a note); the note on screens without an FR completed; source of C-01 given; the false statement that further state diagrams are kept in docs/diagrams/report4 removed; AI use declared (section 1)."],
])
b.fill("II. Software Requirement Specification", [])

GLOSS = [
    ["Corpus", "The set of scholarly papers stored in LumiGap, imported from OpenAlex and enriched with embeddings and analyses."],
    ["Evidence", "Papers or excerpts from the corpus that support or contradict a claim in a report or a research gap."],
    ["Analytical report", "A report generated from evidence papers for a research question; every claim must link to its evidence."],
    ["Research gap", "A candidate under-explored research question, shown with supporting and counter evidence; advisory until the project team supports it."],
    ["Team support", "The project team's recorded assessment TEAM_SUPPORTED, allowed only after members reviewed the supporting evidence and assessed feasibility; a research question can be derived only from a team-supported gap."],
    ["Gap validation", "Optional voting by at least two qualified experts that turns a candidate gap into VALIDATED, REFINED or REJECTED; team support does not need it."],
    ["Gap Closure Protocol", "A check that searches and screens newer literature that may already close a validated gap."],
    ["Credit", "The platform currency charged for AI work (for example 50 credits for a standard report); 1 credit = 100 VND when bought."],
    ["Top-up", "Buying credits through a PayOS payment link."],
    ["Research project", "A team workspace with members, papers, screening, chat, AI assistant and manuscripts."],
    ["Screening", "Independent include/exclude review of papers by project members, with disagreement settled by discussion between the two reviewers; adjudication is retired."],
    ["Manuscript", "A LaTeX document written collaboratively in a project and compiled to PDF."],
    ["Submission", "A manuscript or finished report submitted for review; it keeps immutable revisions."],
    ["Revision", "An immutable version of a submitted artefact; a revision request leads to a new revision."],
    ["Review request", "An invitation to a qualified reviewer to review a submission; it can be accepted, declined, expired or cancelled."],
    ["Review round / rubric", "One structured review based on a published version of a review template (rubric)."],
    ["Verified lecturer", "A user whose lecturer position was approved by an administrator from submitted evidence; only verified lecturers mentor and review formally."],
    ["Mentorship", "A consent-based relationship in which a verified lecturer supports a project."],
    ["Community", "A moderated academic group with its own forum categories."],
    ["Contribution record", "A private record of review, supervision and other contributions; participation does not imply authorship."],
]
b.fill("1. Introduction", [
    ("p", "**Purpose.** This document specifies what LumiGap must do: its actors, business rules, business flows, use cases, functional requirements, entity lifecycles, AI behaviour, user interface, external interfaces, quality requirements and constraints. It is the input for the design in Report 4 and the tests in Report 5."),
    ("p", "**Scope.** The scope, feature groups and core workflows WF-01..WF-04 and the supporting credit top-up flow (former WF-05) are defined in Report 1, section 5. FR-01..FR-59 were verified against the source code up to main 38bd889 (05/11/2026); FR-60..FR-65 and the team screening mode of FR-54 were added on 17/11/2026 after checking the code on main 0be3737; FR-66..FR-71 were added on 25/11/2026 after checking main 40b22ffc; FR-68 and FR-69 were extended on 28/11/2026 after checking main 8f638288; FR-72..FR-77 were added and FR-05, FR-22, FR-25, FR-39, FR-55, FR-57 and FR-69 were extended on 30/11/2026 after checking main 15d04066; FR-78 was added on 03/12/2026 after checking main 471cffb1; FR-79..FR-83 (LumiGap Agent and the AI operations center) were added on 04/12/2026 after checking main fc7b4d98; FR-84 (scheduled AI community posts) was added and FR-11 extended on 04/12/2026 after checking main 2d16e2b5; UC-75 is not drawn in a use case diagram; FR-32, FR-33, FR-69, FR-80 and FR-82 were extended on 06/12/2026 after checking main 35f91428; FR-85 (research briefs) and FR-86 (trend forecast) were added, FR-11 extended and FR-20 changed from Partial to Implemented on 07/12/2026 after checking main 63a7ea51; FR-87..FR-89 were added and FR-17, FR-20, FR-21, FR-23, FR-24, FR-27, FR-36, FR-56, FR-68 and FR-77 extended on the same day from the same check; UC-76..UC-81 are not drawn in a use case diagram. FR-90 and FR-91 were added on 08/12/2026 after checking main 85fd442e; FR-92 and FR-93 (team support and research questions in WF-02) were added and FR-20 made optional on 08/12/2026 after checking main 03a03b5c; UC-82..UC-85 are not drawn in a use case diagram."),
    ("p", "**Context.** The context diagram in Report 1, Figure 1, shows the system boundary, the four user roles and the external systems."),
    ("p", "**AI use (Report 2, section 8).** Claude was used to draft the wording of requirements, acceptance criteria, diagram sources and other text of this report. The documentation lead, with the technical owner of each area, checked every requirement against the code on the commit named in the Record of Changes (main 03a03b5c for this version); identifiers, numbers, messages and limits are taken from the code, not from the AI."),
    ("table", "Business glossary", ["Term", "Definition"], GLOSS, [24, 76]),
])

b.fill("2. Actors & User Classes", [
    ("p", "Actors are roles derived from the access checks in the code. In the access token the only system roles are user and admin; Student, Researcher and Lecturer are academic profile types, and owner, member and moderator are object-scoped roles. Frequencies are expected values for planning, not measurements."),
    ("table", "Actors", ["Actor", "Type", "Description", "Goals", "Frequency of use"], [
        ["Guest", "User", "Unauthenticated visitor.", "Search the corpus, view papers, trends, the public forum and public profiles; register or sign in.", "Occasional (expected)"],
        ["Researcher / Student", "User", "Registered account with system role USER and profile type student or researcher; research workflows need a verified e-mail.", "Generate reports and gap analyses, run projects, write manuscripts, submit for review, buy credits.", "Several times a week during a project (expected)"],
        ["Lecturer", "User", "A user with academic role LECTURER; after administrator verification receives the review and mentoring capabilities.", "Get verified, mentor projects, review submissions with rubrics.", "Weekly (expected)"],
        ["Gap validation expert", "User", ACTOR_FIX8[1], "Vote on candidate research gaps.", "When validation is requested"],
        ["Project owner / member / author", "User (object-scoped)", "Membership roles inside a project; authors of a submission are project members.", "Collaborate on literature, manuscripts and submissions.", "Daily to weekly during a project (expected)"],
        ["Community moderator", "User (object-scoped)", "Owner or moderator of a community.", "Moderate reports and members of the community.", "When reports arrive"],
        ["External reviewer", "User (invited)", "A person invited by an e-mail token (valid 14 days) to review an artefact.", "Accept the invitation and review.", "Per invitation"],
        ["Administrator", "User", "System role ADMIN.", "Manage users, corpus, ingestion, pipeline, lecturer verification and moderation.", "Daily (expected)"],
        ["Scheduler", "Time actor", "Repeatable BullMQ jobs inside LumiGap (for example EMBED_CRON 03:00, PAPER_ANALYSIS_CRON 04:00, TAGGING_CRON 03:15, SYNC_CRON 02:00).", "Trigger embeddings, paper analyses, tagging, sync and stuck-job sweeps (NS-xx).", "Daily or periodic"],
        ["OpenAlex", "External system", "Scholarly metadata API.", "Provide works, authors and topics.", "On sync and ingestion"],
        ["LLM providers", "External system", "Google Gemini (default), optional Ollama, user-supplied Gemini or OpenAI-compatible providers.", "Generate text and embeddings.", "On every AI job"],
        ["PayOS", "External system", "Payment provider for VND top-ups.", "Create payment links and send signed webhooks.", "Per top-up"],
        ["Google OIDC, ORCID, Crossref, SMTP, push services (FCM, Expo), LibreTranslate, object storage, GitHub, ccf-deadlines dataset", "External systems", "Sign-in, account linking and ORCID public record, DOI and retraction lookup, e-mail, push notifications, translation, file storage, manuscript sync, conference calls for papers.", "Support the functions in section 6.", "As used"],
    ], [16, 11, 29, 28, 16]),
    ("p", "Stakeholders who are not actors: the supervisor and the university's research community, who benefit from traceable research work but do not use the system as a role of their own."),
])

BRX = {  # type, source, enforcement, exceptions
    "BR-01": ("Constraint", "Team policy; auth middleware requireVerifiedAuth", "Hard", "Administrators are exempt."),
    "BR-02": ("Constraint", "Team policy; requireSystemRole(ADMIN)", "Hard", "The last active admin cannot be demoted or disabled."),
    "BR-03": ("Computation", "Team policy; credits/credit-policy.ts", "Hard", "AI paper review costs 3 credits with a personal key; the format-check cost is defined but not charged."),
    "BR-04": ("Computation", "Team policy; credits service", "Hard", "–"),
    "BR-05": ("Constraint", "Team policy; search re-rank service", "Hard", "On re-rank failure the vector order is returned and credits are refunded."),
    "BR-06": ("Constraint", "Team policy (cost control); rate limiters", "Hard", "–"),
    "BR-07": ("Constraint", "Team policy (academic integrity)", "Hard for refunds; soft for advisory use", "–"),
    "BR-08": ("Inference", "Team method; GAP_UNDEREXPLORED_MAX_RATIO", "Hard", "–"),
    "BR-09": ("Constraint", "Team policy; GAP_VALIDATION_QUORUM", "Hard", "No grant path for GAP_VALIDATION exists yet (known defect)."),
    "BR-10": ("Constraint", "Team policy; projects service", "Hard", "–"),
    "BR-11": ("Constraint", "Team policy; mentorship service", "Hard", "–"),
    "BR-12": ("Constraint", "Team policy (review integrity); reviews service", "Hard", "–"),
    "BR-13": ("Constraint", "Team policy; academic-profiles verification", "Hard", "–"),
    "BR-14": ("Constraint", "Team policy; communities service", "Hard", "Administrators can create communities without approval."),
    "BR-15": ("Constraint", "Team policy; paper requests", "Hard", "–"),
    "BR-16": ("Action enabler", "PayOS webhook contract; payos.service.ts", "Hard", "–"),
    "BR-17": ("Fact", "Team policy", "Soft (not enforced in code)", "–"),
    "BR-18": ("Constraint", "Team method (screening protocol)", "Hard", "–"),
    "BR-19": ("Constraint", "Team policy; contribution evaluation", "Hard", "–"),
    "BR-20": ("Action enabler", "Team policy; manuscript attribution", "Hard", "–"),
    "BR-21": ("Constraint", "Team policy; research integrity cases", "Hard", "–"),
    "BR-22": ("Fact", "Team policy; personalization", "Hard", "–"),
}
BRX.update(NEW_BRX)
BRX.update(NEW_BRX2)
BRX.update(NEW_BRX3)
BRX["BR-02"] = BRX["BR-02"][:3] + ("–",)
BRX["BR-05"] = BRX["BR-05"][:3] + ("–",)
BRX.update({x[0]: x[3] for x in BR_SPLIT})
BRX.update({k: tuple(v) for k, v in NEW_BRX4.items()})
BRX.update({k: tuple(v) for k, v in NEW_BRX6.items()})
BRX.update({k: tuple(v) for k, v in NEW_BRX7.items()})
BRX.update({k: tuple(v) for k, v in NEW_BRX8.items()})
BRX.update({k: tuple(v) for k, v in NEW_BRX9.items()})
BRX.update({k: tuple(v) for k, v in NEW_BRX10.items()})
BRX.update(BRX_FIX8)
BRX.update({k: tuple(v) for k, v in NEW_BRX11.items()})
BRX["BR-09"] = BRX["BR-09"][:3] + (BRX["BR-09"][3] + BR09_EXC11,)
br_rows = [[r[0], r[1], *BRX[r[0]]] for r in D["brs"]]
b.fill("3. Business Rules", [
    ("p", "Each rule is written once and referenced by ID from use cases, functional requirements, state transitions and tests. Types follow Wiegers: fact, constraint, action enabler, computation, inference. "
          "Source names who set the rule and where the code enforces it; no rule comes from an external law or customer policy."),
    ("table", "Business rules", ["ID", "Rule", "Type", "Source", "Enforcement", "Exceptions"], br_rows, [8, 40, 13, 16, 10, 13], 9),
    ("p", "**Decision table for BR-12 (formal peer review).** A review request is created and can be accepted only when every condition holds; any N blocks it. A mentor guidance request (FR-69) needs no template (BR-79); a formal mentor assessment follows this table."),
    ("table", "Decision table: who may perform a formal review (BR-12)", ["Condition and action", "R1", "R2", "R3", "R4", "R5"], [
        ["Reviewer has a verified lecturer position and a verified e-mail", "Y", "N", "Y", "Y", "Y"],
        ["Reviewer is not the author and not a project contributor", "Y", "–", "N", "Y", "Y"],
        ["A published template version is selected", "Y", "–", "–", "N", "Y"],
        ["The reviewer accepted before expiry (14 days)", "Y", "–", "–", "–", "N"],
        ["Allow the review round", "X", "", "", "", ""],
        ["Block with MSG34 (not verified)", "", "X", "", "", ""],
        ["Block with MSG35 (self review)", "", "", "X", "", ""],
        ["Block the request (no published template)", "", "", "", "X", ""],
        ["Request expires; acceptance refused", "", "", "", "", "X"],
    ], [50, 10, 10, 10, 10, 10]),
])

b.fill("4. Functional Requirements", [])
b.fill("4.1 Business Flows", [
    ("p", "The first figure below shows the overall business flow; each of the next four figures shows one core workflow WF-01..WF-04 as a UML activity diagram with swimlanes, drawn from the code on main a81873c5 (04/12/2026); the overall flow and WF-02 were redrawn from main 03a03b5c (08/12/2026). Each flow starts from a person's action, and decisions carry the business rule that decides them. The supporting credit top-up flow is described in text only; its webhook processing is drawn as a sequence diagram in Report 4, section 3.2."),
    ("fig", F("R3_Overall_Business_Flow.png"), "Overall business flow of LumiGap (UML activity diagram with swimlanes)", 16),
    ("p", "**WF-01 Generate an evidence-grounded analytical report.** Trigger: a researcher asks a question and previews evidence (FR-14). Result: a ready report whose claims link to evidence papers (FR-15). Exceptions: insufficient credits or rate limits block creation (BR-03, BR-06); a permanent failure refunds the credits once (FR-16, BR-04, BR-07)."),
    ("fig", F("R3_WF01_Activity.png"), "WF-01 activity: evidence preview, report creation, generation by the worker and failure handling", 16),
    ("p", "**WF-02 Discover and assess research gaps.** Trigger: a project team runs gap analysis on a scope (FR-17). Result: a candidate gap that the team supports after reviewing its evidence and feasibility (FR-92, BR-95), and a research question derived from it in the research plan (FR-93, BR-96). Exceptions: a failed analysis is refunded and can be retried as a new analysis (FR-18, BR-07); revising the gap or linking new evidence returns it to PROPOSED and a changed source sets NEEDS_MORE_EVIDENCE (BR-97). Expert validation with a quorum of two (FR-20, BR-09) is optional and not part of this workflow."),
    ("fig", F("R3_WF02_Activity.png"), "WF-02 activity: gap analysis, team assessment and team support, and research question", 14),
    ("p", "**WF-03 Submit a manuscript for peer review and revise it.** Trigger: an author creates a submission (FR-48). Result: a completed review round on an immutable revision (FR-50). Exceptions: reviewer eligibility (BR-12), expiry after 14 days, revision requests that loop back to resubmission."),
    ("fig", F("R3_WF03_Activity.png"), "WF-03 activity: submission, review request, review rounds and revision", 15),
    ("p", "**WF-04 Verify a lecturer's academic position.** Trigger: a lecturer submits position evidence (FR-43). Result: an administrator decision VERIFIED, NEEDS_MORE_INFORMATION or REJECTED (FR-45, BR-13). Exception: changing position or institution invalidates pending evidence, while changing the institutional e-mail only resets the e-mail verification (FR-44)."),
    ("fig", F("R3_WF04_Activity.png"), "WF-04 activity: lecturer position verification", 15),
    ("p", "**Supporting flow: top up credits through PayOS (former WF-05).** Trigger: a user requests a payment link (FR-32). Result: the order is paid and credits are added once (FR-33, BR-16). Exceptions: amounts below 10,000 VND or not a multiple of 100 are rejected (BR-04); forged or duplicate webhooks change nothing."),
    ("note", "Note: the four workflow activity diagrams replace the earlier per-workflow figures drawn at main 38bd889 (two or three figures per workflow). Their sources are in docs/diagrams/report3 (R3_WF01..WF04_Activity.drawio)."),
])

uc_rows = []
for row in D["ucs"]:
    wfs = sorted({FR_WF[f] for f in UC_FR[row[0]] if f in FR_WF})
    uc_rows.append([row[0], row[1], row[2], row[3], ", ".join(wfs) if wfs else "–"])


def ucspec(uid, name, actor, trigger, pre, post, normal, alt, exc, brs):
    return ("table", f"Use case specification {uid}", ["Field", "Content"], [
        ["Use case ID and name", f"{uid} {name}"], ["Actor", actor], ["Trigger", trigger], ["Pre-condition", pre],
        ["Post-condition", post], ["Normal flow", normal], ["Alternative flows", alt], ["Exceptions", exc], ["Business rules", brs]], [24, 76])


b.fill("4.2 Use Cases", [
    ("p", "The use cases are named from the actor's point of view. All " + str(len(uc_rows)) + " use cases are listed below; full specifications are given for the use cases of the core workflows and of the supporting credit top-up flow. After the table, one overview diagram shows the actors and the eight subsystems, followed by one diagram per subsystem; together the eight subsystem diagrams cover UC-01..UC-75, and UC-76..UC-85 are not yet drawn."),
    ("table", "Use cases", ["ID", "Use case", "Actor", "Description", "Core workflow"], uc_rows, [8, 20, 20, 41, 11], 9),
    ("fig", F("R3_UseCase_0_Overview.png"), "Use case overview: actors and the eight LumiGap subsystems (an actor is linked to a subsystem only when no actor it specialises is already linked)", 10),
    ("fig", F("R3_UseCase_1a_Account_Credits.png"), "Use case diagram 1: account, profile and credits", 12),
    ("fig", F("R3_UseCase_1b_Paper_Discovery.png"), "Use case diagram 2: paper discovery, trends and conferences", 12),
    ("fig", F("R3_UseCase_2a_Reports_Gaps.png"), "Use case diagram 3: reports, research gaps and AI paper review", 12),
    ("fig", F("R3_UseCase_2b_Projects.png"), "Use case diagram 4: research projects", 12),
    ("fig", F("R3_UseCase_3a_Community_Lecturer.png"), "Use case diagram 5: community, lecturer verification and mentoring", 11),
    ("fig", F("R3_UseCase_3b_Submission_Review.png"), "Use case diagram 6: submission and peer review", 11),
    ("fig", F("R3_UseCase_4_Administration.png"), "Use case diagram 7: administration", 12),
    ("fig", F("R3_UseCase_6_AI_Agent.png"), "Use case diagram 8: LumiGap Agent and AI operations", 11),
    ("h4", "Use case specifications (core workflows)"),
    ucspec("UC-12", "Generate Research Report (WF-01)", "Researcher / Student; LLM provider", "The user asks a research question on Reports (/reports).",
           "Signed in, ACTIVE, e-mail verified (BR-01).", "A report is queued and later ready with evidence links, or failed with credits refunded.",
           "1. User enters the question and scope. 2. System previews evidence papers without charge (FR-14). 3. User selects depth (fast, standard, deep) and confirms. 4. System checks credits and limits, debits the cost and queues the report (FR-15). 5. Report worker retrieves evidence, calls the LLM and stores the report. 6. User reads the report and inspects the evidence.",
           "2a. No evidence found: system shows MSG21 and the user changes the query.",
           "E1 Insufficient credits: MSG12, no report (BR-03). E2 Limit reached: MSG13 or MSG14 (BR-06). E3 Provider fails after retries: report failed and credits refunded once (FR-16, BR-04, BR-07).",
           "BR-01, BR-03, BR-04, BR-06, BR-07"),
    ucspec("UC-13", "Discover Research Gaps (WF-02)", "Researcher / Student, project member; LLM provider", "The user starts an analysis on Research gaps (/research-gaps).",
           "Signed in with a verified e-mail; enough credits.", "Candidate gaps with supporting and counter evidence are stored, or the analysis failed and was refunded.",
           "1. User defines the scope (topic or selected papers). 2. System previews evidence free of charge. 3. User starts the analysis; system debits 30 credits and queues it (FR-17). 4. Gaps worker applies the observed/expected test and external evidence (BR-08) and stores candidates. 5. User reviews candidates and may generate research directions (FR-19).",
           "4a. Analysis failed: user retries, which creates a new analysis (FR-18).",
           "E1 Selected mode with fewer than 3 papers: HTTP 400. E2 Limit reached: MSG15 (BR-06). E3 Insufficient credits: MSG12.",
           "BR-01, BR-03, BR-06, BR-07, BR-08"),
    ucspec("UC-84", "Assess Research Gap Candidate (WF-02)", "Project member (write access)", "A member opens a candidate in the Research gaps tab of the project workspace.",
           "The gap belongs to the project; the member has write access.", "The assessment is recorded with its rationale and the evidence packet of the gap version is frozen; with team support the gap is TEAM_SUPPORTED and its validation status is unchanged.",
           "1. Member links reviewed SUPPORTING and COUNTER evidence from included papers. 2. Members record their feasibility assessments; the team verdict is computed (BR-27). 3. Member records the assessment TEAM_SUPPORTED with a rationale and confirms the reviewed AI-suggested evidence (FR-92). 4. System checks BR-95 and records the status.",
           "3a. Member records IN_REVIEW, NEEDS_MORE_EVIDENCE, REJECTED or PROPOSED instead; no evidence confirmation is needed. 4a. The gap is later revised or new evidence is linked: the status returns to PROPOSED (BR-97).",
           "E1 Unconfirmed AI-suggested evidence: HTTP 409. E2 No feasibility assessment or a NOT_FEASIBLE verdict: HTTP 400 (BR-95). E3 No reviewed SUPPORTING evidence: HTTP 400 (BR-95). E4 Gap found CLOSED by a closure check: HTTP 409. E5 Stale version: HTTP 409.",
           "BR-27, BR-95, BR-97"),
    ucspec("UC-85", "Derive Research Question (WF-02)", "Project member (write access)", "A member derives a question from a team-supported gap.",
           "The gap is TEAM_SUPPORTED and not CLOSED, with current SUPPORTING evidence.", "The research plan holds the new question with the gap version and the evidence revisions it rests on.",
           "1. Member writes the question text. 2. System checks BR-96 and the plan version. 3. System adds the question to the research plan (FR-93).",
           "2a. The same request is sent again with the same client key and text: the existing question is returned.",
           "E1 Gap not TEAM_SUPPORTED: HTTP 400 (BR-96). E2 Plan already holds 20 questions: HTTP 400 (BR-96). E3 Client key reused with another text: HTTP 409. E4 Supporting evidence changed: HTTP 409.",
           "BR-96"),
    ucspec("UC-14", "Validate Research Gap (optional)", "Gap validation expert; gap owner", "The gap owner requests validation; the gap appears in the validation queue.",
           "Gap is CANDIDATE, REFINED or DRAFT; " + UC14_PRE_FIX8[1], "Gap is VALIDATED, REFINED, REJECTED or still UNDER_VALIDATION.",
           "1. Owner requests validation. 2. System sets UNDER_VALIDATION. 3. Expert opens the queue and reads the evidence. 4. Expert votes VALIDATE, REJECT, REFINE_SCOPE, CHALLENGE or REQUEST_EVIDENCE. 5. System recomputes the status with quorum 2 (FR-20).",
           "4a. REFINE_SCOPE: gap becomes REFINED and the owner edits it, which resets it to CANDIDATE.",
           "E1 User without the capability: HTTP 403, no vote stored (BR-09).", "BR-09"),
    ucspec("UC-40 / UC-41 / UC-42", "Submit, request review and perform structured review (WF-03)", "Author (project member); verified lecturer or external reviewer",
           "The author creates a submission on Submissions (/submissions/new).", "Author is a project member; the reviewer is a verified lecturer with a verified e-mail.",
           "A completed review round on the current revision, or a revision request answered by a resubmission.",
           "1. Author uploads the PDF; system stores the submission and revision 1 (FR-48). 2. Author optionally requests AI pre-review; system marks ready_for_review when it completes. 3. Author requests review from a reviewer with a published template version (FR-49). 4. Reviewer accepts. 5. Reviewer drafts and submits the review (FR-50). 6. System records the outcome: COMPLETED or REVISION_REQUESTED.",
           "6a. Revision requested: author adds a new immutable revision and resubmits; the reviewer reviews again (RESUBMITTED).",
           "E1 Reviewer not verified: MSG34. E2 Self review: MSG35. E3 Request not accepted within 14 days: EXPIRED. E4 Edit of a submitted round: MSG36.",
           "BR-12, BR-17"),
    ucspec("UC-37 / UC-33", "Submit and review lecturer verification (WF-04)", "Lecturer candidate; Administrator", "The lecturer opens Settings > Lecturer verification.",
           "User has academic role LECTURER and no PENDING request.", "Request is VERIFIED, NEEDS_MORE_INFORMATION, REJECTED or INVALIDATED.",
           "1. Lecturer uploads 1-6 PDF evidence entries (max 10 MB each) and submits (FR-43). 2. System creates a PENDING request. 3. Administrator reviews the evidence with the checklist (FR-45). 4. Administrator approves, asks for more information or rejects. 5. System updates the status and the lecturer's capabilities.",
           "4a. More information: lecturer resubmits; the old request is superseded and a new PENDING revision is created.",
           "E1 Second request while pending: MSG33 (BR-13). E2 Non-PDF evidence rejected. E3 Position or institution changed: pending evidence INVALIDATED (FR-44).",
           "BR-13"),
    ucspec("UC-26", "Top Up Credits (supporting flow)", "Researcher / Student; PayOS", "The user chooses an amount on Settings > Credits.",
           "Signed in; PayOS keys configured.", "Order paid and credits added exactly once, or the order is closed as cancelled or expired.",
           "1. User enters an amount. 2. System validates it (minimum 10,000 VND, multiple of 100) and creates a pending order and a PayOS payment link (FR-32). 3. User pays on PayOS. 4. PayOS sends a signed webhook. 5. System verifies the signature, code 00 and amount, adds credits with idempotency key payos:orderCode and marks the order paid (FR-33).",
           "3a. User cancels on Settings > Credits: the system asks PayOS first and credits a payment already made, otherwise cancels the link and marks the order cancelled (FR-33). 3b. User abandons payment: after PAYOS_ORDER_TTL_MINUTES (default 15) plus 2 minutes the notification worker reconciles the order with PayOS and marks it expired (BR-81). 3c. User returns from PayOS: the app checks the order again (FR-33).",
           "E1 Invalid amount rejected (BR-04). E2 Wrong signature: HTTP 400, no change (MSG32). E3 Duplicate webhook: credits added once (BR-16). E4 Payment confirmed for an order already closed: credits added once (BR-82).",
           "BR-04, BR-16, BR-81, BR-82"),
])

fr_rows = []
for fid in sorted(FR, key=key):
    f = FR[fid]
    fr_rows.append([fid, f"**{f['title']}.** {shall(fid)}", f["actors"], ids(FR_UC.get(fid, set())), ids(FR_BR.get(fid, set())), priority(fid), acceptance(fid)])
counts = {p: sum(1 for x in fr_rows if x[5] == p) for p in ("Must", "Should", "Could")}
auth_rows = AUTH_FULL + NEW_AUTH3 + NEW_AUTH4 + NEW_AUTH6 + NEW_AUTH8 + NEW_AUTH9 + NEW_AUTH10 + NEW_AUTH11
b.fill("4.3 Functional Requirements", [
    ("p", f"Priority (MoSCoW): Must = requirements of the core workflows WF-01..WF-04, of the supporting credit top-up flow and of account access ({counts['Must']}); Should = other implemented requirements ({counts['Should']}); Could = requirements verified as Partial in the code ({counts['Could']}). "
          "Must requirements have Given/When/Then criteria; the others keep their verified acceptance criteria. Implementation status per requirement (Implemented or Partial) is unchanged from the verified version, except FR-20, which became Implemented on main 63a7ea51 when verified lecturers started to receive GAP_VALIDATION. "
          "On 08/12/2026 FR-20 moved from Must to Should because WF-02 no longer needs expert validation in the code on main 03a03b5c (team support, FR-92, and research questions, FR-93, do not depend on it); its status stays Implemented."),
    ("table", "Functional requirements", ["ID", "Requirement", "Actor", "UC", "BR", "Priority", "Acceptance criteria"], fr_rows, [8, 27, 12, 7, 7, 8, 31], 9),
    ("p", "**Common requirements.** Success and error responses use one envelope ({success, data} / {success:false, error:{code, message}}); every write route validates its input with strict schemas; identifiers are UUIDs; list endpoints are paginated (page size at most 50, 30 for the forum, 100 for admin lists); asynchronous AI work charges with an idempotency key, runs as a queued job with retries and is refunded on failure; sensitive actions are written to the audit log; web text goes through the i18n dictionaries (11 locales). Application messages MSG01..MSG45 are listed in the table at the end of this section."),
    ("p", "**Role x function matrix.** X = allowed; C = conditional (project membership or ownership, assignment, capability, verified lecturer status or community role); blank = not allowed."),
    ("table", "Role x function matrix", ["Function", "Guest", "User", "Lecturer", "Moderator", "Admin"], auth_rows, [45, 11, 11, 11, 11, 11], 9),
    ("p", "**Requirements added on 30/11/2026.** FR-72..FR-77 cover conference calls for papers with submission advice, the conference catalogue and its automatic discovery, the platform API key pool, ORCID public-record import, suggested tags with permanent deletion of archived tags, and two-way mentorship proposals. Their acceptance criteria were derived from the checks in the code on main 15d04066; no committed test case covers them yet. The role x function matrix was rewritten with all five role columns: the previous version had lost its empty cells, which moved some marks one column to the left."),
    ("p", "**Requirements added on 25/11/2026.** FR-66..FR-71 cover the project and manuscript Trash, the mentor workspace with internal mentor suggestions and supervision roles, mentor scientific reviews, the second phase of trend analysis (IT scope, lifecycle verdicts, emerging keywords, followed topics) and the Kanban task board. Their acceptance criteria were derived from the checks in the code on main 40b22ffc; no committed test case covers them yet. FR-11 is kept for the topic statistics; FR-70 describes the new verdict method."),
    ("p", "**Requirements added on 17/11/2026.** FR-60..FR-65 cover features merged after main 38bd889 (ORCID linking, mentorship applications, manuscript integrity and AI acceptance, literature matrix with limitations and feasibility, topic watches). Their acceptance criteria were derived from the checks in the code on main 0be3737; no committed test case covers them yet (Report 5)."),
    ("table", "Application messages", ["#", "Code", "Type", "Context", "Content"], D["msgs"], [5, 9, 16, 34, 36], 9),
])

b.fill("4.4 Entity Lifecycle", [
    ("p", "Four entities have lifecycles that matter to the core workflows: the assessment of a ResearchGap (WF-02), ReviewRequest and Submission (WF-03) and VerificationEvidence (WF-04). Each allowed and each forbidden transition below needs a test in Report 5. The ResearchGap assessment is specified by its transition table only; no state diagram is drawn for it."),
    ("h4", "ResearchGap assessment"),
    ("p", "States: PROPOSED (default for a new project gap), IN_REVIEW, NEEDS_MORE_EVIDENCE, TEAM_SUPPORTED, REJECTED (database check gap_assessment_check on research_gaps.assessment_status). The assessment is separate from the expert validation status (GapValidationStatus: DRAFT, CANDIDATE, UNDER_VALIDATION, REFINED, VALIDATED, REJECTED, ARCHIVED); recording an assessment keeps REFINED and otherwise sets the validation status to CANDIDATE."),
    ("table", "ResearchGap assessment transitions", ["From", "Event", "Guard (BR)", "To", "Actor"], GAP_LIFECYCLE11, [16, 30, 24, 16, 14]),
    ("p", GAP_FORBIDDEN11),
    ("h4", "ReviewRequest"),
    ("p", "States: REQUESTED (sent, waiting for the reviewer), ACCEPTED, IN_REVIEW (draft saved), REVISION_REQUESTED, RESUBMITTED, COMPLETED, DECLINED, CANCELLED, EXPIRED. SUBMITTED exists in the database check but is never written."),
    ("fig", F("R4_State_ReviewRequest_a.png"), "State machine: ReviewRequest (a) request and answer", 13),
    ("fig", F("R4_State_ReviewRequest_b.png"), "State machine: ReviewRequest (b) review rounds", 13),
    ("table", "ReviewRequest transitions", ["From", "Event", "Guard (BR)", "To", "Actor"], [
        ["[start]", "Request review", "BR-12 (verified reviewer, no self review, published template, due within 180 days)", "REQUESTED", "Author or project owner"],
        ["[start]", "Accept external invitation", "Invited e-mail verified; token valid 14 days", "ACCEPTED", "External reviewer"],
        ["REQUESTED", "Accept", "Only the invited reviewer; before expiresAt", "ACCEPTED", "Reviewer"],
        ["REQUESTED / ACCEPTED / IN_REVIEW", "Decline", "No round submitted yet", "DECLINED", "Reviewer"],
        ["REQUESTED (ACCEPTED, IN_REVIEW after deadline)", "Cancel", "canCancelReviewRequest", "CANCELLED", "Requester or Administrator"],
        ["REQUESTED", "Expiry", "expiresAt passed (14 days)", "EXPIRED", "Scheduler"],
        ["ACCEPTED / RESUBMITTED", "Save draft", "Assigned reviewer", "IN_REVIEW", "Reviewer"],
        ["ACCEPTED / IN_REVIEW / RESUBMITTED", "Submit review", "Outcome MINOR/MAJOR_REVISION or revision items", "REVISION_REQUESTED", "Reviewer"],
        ["ACCEPTED / IN_REVIEW / RESUBMITTED", "Submit review", "Any other outcome", "COMPLETED", "Reviewer"],
        ["REVISION_REQUESTED", "Resubmit", "New revision exists", "RESUBMITTED", "Author"],
    ], [22, 14, 32, 16, 16]),
    ("p", "Forbidden: EXPIRED -> ACCEPTED (an expired request cannot be accepted); COMPLETED -> IN_REVIEW (submitted rounds are immutable, BR-12, MSG36); DECLINED after a round was submitted; any request where the reviewer is the author or a project contributor (BR-12, MSG35)."),
    ("h4", "Submission"),
    ("p", "States: submitted, ready_for_review (AI pre-review completed or report-based artefact), under_review, revision_requested, revised, completed. accepted, rejected and withdrawn are used only as closed-state guards and are never set."),
    ("fig", F("R4_State_Submission.png"), "State machine: Submission", 13),
    ("table", "Submission transitions", ["From", "Event", "Guard (BR)", "To", "Actor"], [
        ["[start]", "Create submission", "Author is a project member; PDF valid", "submitted", "Author"],
        ["submitted", "AI pre-review completed", "Pre-review COMPLETED", "ready_for_review", "System (ai-jobs worker)"],
        ["any not closed", "Review request created or external invitation accepted", "BR-12", "under_review", "Author / External reviewer"],
        ["any not closed", "Review outcome recomputed", "From assignments and request statuses", "under_review / revision_requested / completed / revised", "System"],
        ["any not closed", "New version or revision added", "Submission not closed", "revised", "Author"],
    ], [18, 26, 24, 18, 14]),
    ("p", "Forbidden: adding a revision to a closed submission; changing an existing revision (revisions are immutable); completed without a submitted review of the current revision (becomes revised instead)."),
    ("h4", "VerificationEvidence"),
    ("p", "States: PENDING, VERIFIED, NEEDS_MORE_INFORMATION, REJECTED, INVALIDATED. UNVERIFIED, NOT_SUBMITTED and EXPIRED are allowed by the database check but never written on this table."),
    ("fig", F("R4_State_VerificationEvidence.png"), "State machine: VerificationEvidence", 13),
    ("table", "VerificationEvidence transitions", ["From", "Event", "Guard (BR)", "To", "Actor"], [
        ["[start]", "Submit verification", "BR-13 (one PENDING at a time; 1-6 PDF entries, 10 MB each)", "PENDING", "Lecturer"],
        ["[start]", "Institutional e-mail domain matches", "Automatic affiliation verification", "VERIFIED", "System"],
        ["PENDING", "Approve", "BR-13 (complete administrator checklist)", "VERIFIED", "Administrator"],
        ["PENDING", "Ask for more information", "BR-13", "NEEDS_MORE_INFORMATION", "Administrator"],
        ["PENDING", "Reject", "BR-13", "REJECTED", "Administrator"],
        ["PENDING / NEEDS_MORE_INFORMATION", "Position or institution changed", "BR-13", "INVALIDATED", "Lecturer (profile change)"],
        ["NEEDS_MORE_INFORMATION", "Resubmit", "BR-13", "superseded; new PENDING revision", "Lecturer"],
    ], [20, 26, 26, 16, 12]),
    ("p", "Forbidden: a second PENDING request (MSG33); deciding a request that is not PENDING (the update is guarded by status PENDING); any decision by a non-administrator (HTTP 403)."),
])

ns_rows = []
TRIG = {1: "Event: report job queued", 2: "Event: gap-analysis job queued", 3: "Schedule: EMBED_CRON (default 03:00 daily)",
        4: "Schedule: PAPER_ANALYSIS_CRON (default 04:00 daily)", 5: "Schedule: SYNC_CRON (default 02:00) or administrator call",
        6: "Administrator starts an ingestion campaign", 7: "Event: ingestion finished", 8: "Event: notification created; timer every 60 s",
        9: "Event: AI job queued (pre-review, screening suggestion, contribution evaluation, writing report)", 10: "Event: community summary requested",
        11: "Event: compile requested in the manuscript editor", 12: "Call from the backend with X-Internal-Key", 13: "Call from PayOS",
        14: "Call from the web client (SSE)", 15: "Call from the orchestrator / monitor", 16: "Schedule: TAGGING_CRON (default 03:15 daily)",
        17: "Event: search topic with few local papers"}
IO = {1: ("Queued report, scope", "Stored report or failed report with refund"), 2: ("Queued analysis", "Candidate gaps or failed analysis"),
      3: ("Papers without embeddings", "768-dimension embeddings"), 4: ("Papers without analysis", "Structured AI analysis"),
      5: ("OpenAlex query window", "New or updated papers"), 6: ("Campaign partitions", "Imported papers; dead letters on failure"),
      7: ("Imported papers", "Corpus quality results"), 8: ("Notifications", "In-app notifications and e-mails"),
      9: ("AI job record", "Pre-review, suggestions, evaluation or writing report"), 10: ("Community content", "AI summary"),
      11: ("Manuscript files", "Compiled PDF and log"), 12: ("PDF, preset", "Review, format check, pre-review"),
      13: ("Signed webhook", "Paid order and credits"), 14: ("Chat messages", "Real-time events"), 15: ("–", "Liveness / readiness status"),
      16: ("Papers, tag rules", "Paper tags"), 17: ("Topic", "Imported papers for the topic")}
TRIG[18] = "Schedule: SYNC_CRON (default 02:00) or administrator run"
IO[18] = ("Watched catalogue entries", "New papers within the daily budget")
TRIG[19] = "Timer in the notification worker"
IO[19] = ("Projects in Trash past purgeAt", "Permanently deleted projects")
TRIG[20] = "Schedule: CONFERENCE_DISCOVERY_CRON (default 02:30) or administrator run"
IO[20] = ("ccf-deadlines dataset", "New or updated conferences; administrator-edited ones skipped")
TRIG[21] = "Event: administrator refresh or tagging run (suggest-tags job)"
IO[21] = ("OpenAlex topics and keywords of papers in scope", "Pending tag suggestions (at most TAG_SUGGEST_MAX)")
TRIG[22] = "Event: every third user message to the agent, when memory is on (agent_memory job on the ai-jobs queue)"
IO[22] = ("Recent messages of the conversation (redacted)", "New or updated agent memories; obsolete ones removed")
TRIG[23] = "Schedule: a tick every minute on the community-posts queue; one run job per due slot or Post now"
IO[23] = ("Due schedules; recent papers, shareable gaps and RSS items", "One forum post per run, its illustration and the run record")
TRIG[24] = "Schedule: OPS_MONITOR_INTERVAL_MS (default 5 minutes) and OPS_DIGEST_CRON (default 01:00 UTC); off when OPS_MONITOR_ENABLED=false"
IO[24] = ("Live metrics, previous alert state in Redis, worker heartbeats", "Admin notifications for alert changes, worker loss and the daily digest")
TRIG[25] = "Timer: maintenance tick of the notification worker every minute"
IO[25] = ("Pending PayOS orders older than the expiry plus 2 minutes (oldest first)", "Orders credited, cancelled or expired")
TRIG[26] = "Schedule: TREND_FORECAST_CRON (default Monday 05:00 UTC) or administrator refresh (at most one job per hour)"
IO[26] = ("Topic-by-year panel of the corpus", "Forecast run, ranked and flagged topics, AI explanations in TREND_FORECAST_LANGUAGES")
TRIG[27] = "Event: user asks for research brief questions (job on the ai-jobs queue)"
IO[27] = ("Brief topic, direction and seed papers", "Suggested research questions, or failure with a one-time refund")
NSBR = {26: "BR-88", 27: "BR-86", 24: "BR-85", 25: "BR-81, BR-82", 21: "BR-37", 20: "BR-46", 19: "BR-29", 18: "BR-28", 1: "BR-04, BR-07", 2: "BR-07, BR-08", 9: "BR-07, BR-18", 13: "BR-16", 12: "BR-03"}
for row in D["nsf"]:
    n = int(row[0])
    ns_rows.append([f"NS-{n:02d}", f"{row[2]} ({row[1]}): {row[3]}", TRIG[n], IO[n][0], IO[n][1], NSBR.get(n, "–")])
b.fill("4.5 Non-Screen Functions", [
    ("table", "Non-screen functions", ["ID", "Function", "Trigger", "Input", "Output", "BR"], ns_rows, [8, 36, 18, 13, 16, 9], 9),
])


def aitab(rows):
    aid = rows[0][1].split(" ")[0]
    rows = [[f, c.replace("TBD", f"TBD [CẦN SỐ LIỆU: ngưỡng {aid} do nhóm chốt]", 1) if f == "Acceptance threshold" else c] for f, c in rows]
    return ("table", "AI feature requirement " + aid, ["Field", "Content"], rows, [24, 76])


b.fill("4.6 AI Feature Requirements", [
    ("p", "LumiGap uses LLMs and embeddings from external providers. Acceptance thresholds marked TBD must be agreed by the team and measured in Report 5 on a labelled set; no accuracy figure has been measured yet."),
    ("h4", "AI-01 Evidence-grounded analytical report (FR-14, FR-15, FR-16)"),
    aitab([["AI feature ID and name", "AI-01 Evidence-grounded analytical report"], ["Input / output", "Input: research question, scope and evidence papers retrieved by vector and keyword search. Output: markdown report whose claims cite evidence papers; shown to the user as an advisory report."],
           ["Acceptance threshold", "Share of claims with a matching evidence excerpt: TBD (team to set; measured on gold cases)."],
           ["On error / uncertainty / timeout", "5 attempts with exponential backoff; then the report is failed and credits are refunded once (BR-04, BR-07). No evidence: warning MSG21 and no report."],
           ["Human role", "The researcher judges the report; it is advisory (BR-07, LI-01)."],
           ["Data sent outside", "Question and paper excerpts (titles, abstracts, analyses) to the configured LLM provider (Gemini by default, or the user's own provider)."]]),
    ("h4", "AI-02 Research-gap analysis and directions (FR-17, FR-18, FR-19)"),
    aitab([["AI feature ID and name", "AI-02 Research-gap analysis and directions"], ["Input / output", "Input: scope (topic or selected papers) and evidence. Output: candidate gaps with supporting and counter evidence, and research directions."],
           ["Acceptance threshold", "Every candidate passes the observed/expected test (GAP_UNDEREXPLORED_MAX_RATIO) and has external evidence (BR-08); quality threshold: TBD."],
           ["On error / uncertainty / timeout", "Not enough evidence: analysis failed and refunded; stuck jobs are failed after 5 min (analyzing) or 30 min (queued)."],
           ["Human role", "Candidates stay advisory until the project team reviews their evidence and records team support (FR-92, BR-95); expert validation with quorum 2 is optional (FR-20, BR-09)."], ["Data sent outside", "Scope text and paper excerpts to the LLM provider."]]),
    ("h4", "AI-03 Search re-ranking (FR-07)"),
    aitab([["AI feature ID and name", "AI-03 Opt-in LLM re-rank"], ["Input / output", "Input: query and a fixed pool of 20 candidates. Output: re-scored order."],
           ["Acceptance threshold", "TBD (ranking quality); cost 5 credits only on a cache miss (BR-05)."],
           ["On error / uncertainty / timeout", "Falls back to the vector order and refunds the credits (BR-05)."], ["Human role", "The user chooses whether to use re-rank."],
           ["Data sent outside", "Query and candidate titles/abstracts to the LLM provider."]]),
    ("h4", "AI-04 AI paper review, format check and submission pre-review (FR-29, FR-30, FR-48)"),
    aitab([["AI feature ID and name", "AI-04 AI paper review and pre-review"], ["Input / output", "Input: uploaded PDF and a format preset or strictness. Output: structured review, format findings or pre-review report."],
           ["Acceptance threshold", "TBD; timeouts 60 s (format check) and 180 s (review, pre-review)."],
           ["On error / uncertainty / timeout", "Pre-review: 3 attempts, then FAILED; the submission can still go to human review."],
           ["Human role", "Formal decisions come only from verified human reviewers (BR-12); AI output is advisory."],
           ["Data sent outside", "The manuscript text goes to the internal AI reviewer service, which calls the configured LLM provider."]]),
    ("h4", "AI-05 Project AI assistant (FR-25)"),
    aitab([["AI feature ID and name", "AI-05 Project AI assistant"], ["Input / output", "Input: a member's question and project papers. Output: grounded answer streamed by SSE."],
           ["Acceptance threshold", "TBD; 1 credit per message; at most 40 messages per hour."],
           ["On error / uncertainty / timeout", "Provider unreachable: HTTP 503 MSG30."], ["Human role", "Members decide what to use."],
           ["Data sent outside", "Question and project paper excerpts to the LLM provider."]]),
    ("h4", "AI-06 Screening suggestions and contribution evaluation (FR-54, FR-55)"),
    aitab([["AI feature ID and name", "AI-06 Screening suggestions and contribution evaluation"], ["Input / output", "Input: papers and screening criteria, or contribution data. Output: advisory suggestions."],
           ["Acceptance threshold", "TBD."], ["On error / uncertainty / timeout", "The ai-jobs worker runs one attempt; members continue manually."],
           ["Human role", "Disagreements are settled by discussion between the two reviewers, never by AI (BR-18); authorship is never assigned automatically (BR-19)."],
           ["Data sent outside", "Paper metadata and criteria, or contribution summaries, to the LLM provider."]]),
])

MOBILE_UI = [
    ["UI-38", "Splash, Login (also Google sign-in with PKCE), Register, Forgot password (/splash, /login, /register, /forgot-password)", "Guest", "FR-01, FR-02, FR-04, FR-05"],
    ["UI-39", "Home tab (/)", "User", "–"],
    ["UI-40", "Explore tab and keyword view (/explore, /keyword/:keyword)", "User", "FR-07"],
    ["UI-41", "Search (/search)", "User", "FR-07"],
    ["UI-42", "Paper detail (/paper/:id)", "User", "FR-08"],
    ["UI-43", "Trends (/trends)", "User", "FR-11"],
    ["UI-44", "Reports and report detail (/reports, /report/:id)", "User", "FR-14, FR-15"],
    ["UI-45", "Research gaps (/gaps)", "User", "FR-17"],
    ["UI-46", "Projects tab and project detail with team chat (/projects, /project/:id)", "Project member", "FR-22, FR-26"],
    ["UI-47", "Bookmarks (/bookmarks)", "User", "FR-12"],
    ["UI-48", "Notifications (/notifications)", "User", "FR-34"],
    ["UI-49", "Rankings (/rankings)", "User", "FR-35"],
    ["UI-50", "Profile tab and account (/profile, /account)", "User", "FR-06"],
    ["UI-51", "My papers and submit paper (/my-papers, /submit-paper)", "User", "FR-13"],
    ["UI-52", "Admin sync with pipeline tab (/admin/sync)", "Administrator", "FR-38, FR-39"],
    ["UI-53", "Community tab with the For you feed, and community detail (/community, /communities/:slug)", "User", "FR-41, FR-59"],
    ["UI-63", "Account setup and academic onboarding (/onboarding)", "User", "FR-06"],
    ["UI-64", "Submissions list with status filters and sort (/submissions)", "Project member (author)", "FR-48"],
    ["UI-65", "Public academic profile (/academics/:userId, /u/:handle)", "Guest, User", "FR-53"],
    ["UI-66", "Credits and usage: balance, totals, ledger and top-up through PayOS (/credits)", "User", "FR-31, FR-32"],
    ["UI-67", "Conferences: open calls, filters and AI advice per project (/conferences)", "Guest, User", "FR-72"],
    ["UI-54", "Forum post, new post and edit post (/forum/post/:id, /forum/new, /forum/edit)", "User", "FR-40, FR-42"],
    ["UI-55", "Project invitation (/invitations/:token)", "Invitee", "FR-24"],
    ["UI-56", "Review center and review request (/reviews, /review-requests/:id): accept or decline", "Lecturer / Reviewer", "FR-49"],
]
for r in MOBILE_UI:
    for f in re.findall(r"FR-\d+", r[3]):
        FR_UI.setdefault(f, set()).add(r[0])
ui_rows = []
for row in D["screens"]:
    uid = f"UI-{int(row[0]):02d}"
    actor = ("Guest, User" if row[1] in ("Public discovery", "Trend analysis") else "Administrator" if row[1] == "Administration"
             else "Guest" if row[1] == "Account and access" and any(k in row[2] for k in ("Login", "OAuth", "Verify")) else "User / Lecturer" if row[1] in ("Lecturer support", "Peer review")
             else "All" if row[1] == "System" else "User")
    ui_rows.append([uid, f"{row[2]} - {row[3]}", actor, ids(UI_FR[uid])])
b.fill("5. User Interface Requirements", [
    ("p", "**General.** Two applications: the web application for desktop browsers and a Flutter mobile app for Android and iOS (apps/flutter_mobile) with Vietnamese and English text. The web application has 11 interface languages (de, en, es, fr, id, ja, ko, pt, ru, vi, zh); private pages need sign-in, a verified e-mail and completed onboarding; /admin is limited to administrators. "
          "Prototype: the running system at https://lumigap.io.vn is the reference; the team did not produce a Figma file. Screenshots of the main screens are in Report 4 (UI design) and Report 6, not here."),
    ("table", "Screens", ["UI ID", "Screen", "Actor", "Linked FR"], ui_rows, [8, 62, 14, 16], 9),
    ("p", "UI-01 (Home), UI-05 (Docs), UI-10 (Dashboard), UI-35 (Not found) and the mobile UI-39 (Home tab) link to no FR: they are navigation or information screens that change no data. UI-21 (plan review, allocation, contribution review) is not yet specified screen by screen. UI-62 was withdrawn on main 471cffb1."),
    ("p", "**Web application.** The screen flow below is the one flow of the web application: each box is a group of screens and each arrow a link between screens of two groups. The figures after it are enlargements of the boxes, one per box, with every screen, route and route-guard condition."),
    ("fig", F("R3_ScreenFlow_0_Web_Overview.png"), "Screen flow of the web application (overview)", 16),
    ("fig", F("R3_ScreenFlow_1a_Public.png"), "Screen flow 1(a), enlargement of the web overview: public discovery and academic profiles", 11),
    ("fig", F("R3_ScreenFlow_1b_Auth.png"), "Screen flow 1(b), enlargement of the web overview: sign-in, registration and onboarding", 11),
    ("fig", F("R3_ScreenFlow_1c_Account.png"), "Screen flow 1(c), enlargement of the web overview: account, notifications and bookmarks", 11),
    ("fig", F("R3_ScreenFlow_2a_Reports_Gaps.png"), "Screen flow 2(a), enlargement of the web overview: reports, research gaps and paper tools", 11),
    ("fig", F("R3_ScreenFlow_2b_Projects.png"), "Screen flow 2(b), enlargement of the web overview: research projects", 11),
    ("fig", F("R3_ScreenFlow_3a_Forum_Communities.png"), "Screen flow 3(a), enlargement of the web overview: forum and communities", 11),
    ("fig", F("R3_ScreenFlow_3b_Submissions_Review.png"), "Screen flow 3(b), enlargement of the web overview: submissions, peer review and academic support", 11),
    ("fig", F("R3_ScreenFlow_4_Admin.png"), "Screen flow 4, enlargement of the web overview: administration console", 11),
    ("p", "**Mobile app.** The app opens on a splash screen, signs in with e-mail and password (tokens kept in secure storage), and uses a bottom navigation with five tabs: Home, Explore, Projects, Community and Profile. Lecturers see their verification status in the account screen; submitting evidence opens the web page /settings/verification/lecturer. It registers a device token with POST /notifications/device-token; no push-notification sender was found in the backend, so notifications are read in the app."),
    ("table", "Mobile app screens", ["UI ID", "Screen", "Actor", "Linked FR"], MOBILE_UI, [8, 62, 14, 16], 9),
    ("fig", F("R3_ScreenFlow_Mobile.png"), "Screen flow of the mobile app", 15),
])

# One row per external system of the context diagram (Report 1, Figure 1); "Data exchanged" uses its arrow labels.
ext_rows = [
    ["OpenAlex", "HTTPS REST api.openalex.org (OPENALEX_API_KEY, OPENALEX_MAILTO)", "Out: metadata queries. In: works, authors and topics metadata.", "Outbound", "Sync, ingestion, trends and gap evidence"],
    ["ccf-deadlines dataset", "HTTPS GET of a YAML file (CONFERENCE_DISCOVERY_URL)", "In: conference deadlines and CORE / CCF ranks.", "Outbound", "Daily discovery in the sync worker (FR-73)"],
    ["Crossref", "HTTPS GET api.crossref.org/works (polite pool, CROSSREF_MAILTO)", "Out: DOIs and references. In: work metadata and retraction notices.", "Outbound", "DOI lookup for research outputs (FR-88), manuscript integrity checks (FR-62) and the review reference checker (FR-91); off under LOCAL_CORPUS_ONLY"],
    ["LLM providers (Gemini, Ollama, user-supplied)", "LLM and embedding APIs (gemini-embedding-2, 768 dimensions; LLM_PROVIDER gemini or ollama)", "Out: prompts and paper excerpts. In: generated text and embeddings.", "Outbound", "Per-user keys encrypted with AES-256-GCM"],
    ["PayOS", "HTTPS API; webhook with HMAC signature to /credits/payos/webhook", "Out: payment-link request. In: signed payment-status webhook.", "Outbound and inbound", "FR-32, FR-33"],
    ["Google OAuth / OIDC", "OAuth 2.0 / OIDC authorization code flow", "Out: sign-in request. In: identity token.", "Browser and API", "FR-04"],
    ["ORCID", "OAuth 2.0 authorization code (HTTPS); public record API", "Out: authorization request. In: ORCID iD and public record (works, education, employment).", "Browser and API", "FR-60 and FR-75"],
    ["SMTP e-mail server", "SMTP (EMAIL_DELIVERY_MODE disabled, log or smtp)", "Out: notification e-mails (verification, reset, invitations, mentorship and review).", "Outbound", "–"],
    ["Push services (FCM, Expo)", "HTTPS: FCM HTTP v1 with a service account; Expo push for tokens of the former Expo app", "Out: push notifications to registered mobile devices.", "Outbound", "Skipped when FCM_SERVICE_ACCOUNT_JSON_BASE64 is unset (FR-34)"],
    ["GitHub (optional)", "OAuth; repository sync for manuscripts", "Out and in: manuscript files.", "Outbound and inbound", "Manuscript repository sync (FR-27)"],
    ["LibreTranslate (optional)", "HTTP API (TRANSLATION_PROVIDER disabled, libretranslate or gemini)", "Out: titles and abstracts. In: translated text.", "Outbound", "FR-09; Gemini can be used instead"],
    ["Object storage: R2 / Cloudinary (optional)", "Cloudflare R2 (S3 API, signed URL TTL 300 s default) or Cloudinary; local disk otherwise", "Out: uploaded files. In: stored files.", "Outbound", "PDFs and evidence files"],
]
b.fill("6. External Interfaces", [
    ("p", "Each row matches one external system and its arrows on the context diagram (Report 1, Figure 1); the data column repeats the arrow labels."),
    ("table", "External interfaces", ["System / device", "Interface type", "Data exchanged", "Direction", "Notes"], ext_rows, [16, 20, 34, 12, 18], 9),
    ("p", "Not external interfaces: the web client (HTTPS REST /api/v1 JSON with a 1 MB body limit, 8 MB for the GitHub repository route; SSE for chat; WebSocket (Yjs) for the manuscript editor) and the mobile app (the same REST API with a JWT bearer token, API_BASE_URL set at build time) are LumiGap's own clients inside the system boundary. The AI Reviewer (FastAPI, header X-Internal-Key, timeouts 5 s for presets, 60 s for the format check and 180 s for review and pre-review) and the LaTeX compiler sidecar are internal services."),
    ("p", "A Semantic Scholar API key exists in the configuration but no application code calls the Semantic Scholar API; papers only keep a Semantic Scholar identifier when OpenAlex provides one."),
])

b.fill("7. Quality Requirements", [
    ("p", "Eight quality requirements matter most for LumiGap (ISO/IEC 25010:2023). Former IDs from the previous version are kept in brackets for traceability; values marked PROPOSED have no measured baseline yet."),
    ("table", "Quality requirements", ["ID", "Characteristic", "Metric", "Threshold", "Condition", "Method"], [
        ["NFR-01 (SEC-01)", "Security - authenticity", "Token lifetimes and refresh-token reuse", "Access 15 min, refresh 7 days (RS256); a reused rotated refresh token is rejected and revokes the family in 100% of runs", "Any signed-in session", "Vitest on token and auth services with a fake clock"],
        ["NFR-02 (SEC-02)", "Security - integrity", "Share of forged PayOS webhooks rejected", "100% return HTTP 400 and change no balance; without PAYOS_CHECKSUM_KEY every webhook gets HTTP 503", "Signed and tampered payloads", "Vitest (payos.service.test.ts) in CI"],
        ["NFR-03 (SEC-04)", "Security - confidentiality", "Admin routes reachable by non-admins", "0 routes", "Every /admin route, user token", "Route tests (supertest) per router"],
        ["NFR-04 (REL-01)", "Reliability - fault tolerance", "Attempts and ledger outcome when the LLM fails permanently", "5 attempts, backoff base 2000 ms; then failed and refunded exactly once in 10 of 10 injected failures", "Stubbed provider", "Vitest with a stubbed provider asserting attempts and ledger rows"],
        ["NFR-05 (REL-05)", "Reliability - recoverability of money flows", "Duplicate ledger rows per idempotency key", "0 duplicates (charge, refund, payos:<orderCode>)", "Duplicate PayOS orders and replays", "Vitest with mocked persistence; credit-service persistence test"],
        ["NFR-06 (REL-03)", "Reliability - availability", "Readiness when a dependency is down", "GET /ready returns HTTP 503 SERVICE_NOT_READY when PostgreSQL or Redis fails", "Redis or PostgreSQL stopped", "Integration test or manual stop of Redis"],
        ["NFR-07 (PER-01)", "Performance efficiency - capacity", "Requests accepted per user per hour", "Reports <= 10/h and gap analyses <= 10/h; request 11 returns HTTP 429 in 100% of runs", "One user, one hour window", "Vitest/supertest loop of 11 requests in CI"],
        ["NFR-08 (PER-02)", "Performance efficiency - time behaviour", "p95 latency of POST /reports/evidence-preview", "PROPOSED: p95 <= 3 s", "10 concurrent users, seeded staging corpus", "k6 script against staging (Report 5)"],
    ], [12, 15, 18, 25, 14, 16], 9),
    ("p", "Further quality-related limits (page sizes, external-call timeouts, upload types and sizes, password policy, login rate limits, interface locales) are part of the common requirements in section 4.3 and of the business rules."),
])

b.fill("8. Constraints", [
    ("table", "Constraints", ["ID", "Constraint", "Source"], [
        ["C-01", "The product is a web application with a companion mobile app for Android and iOS.", "Approved capstone register FA26SE004 (17/08/2026) as changed in Report 1, section 10 (one web application and a Flutter mobile app, agreed 12/09/2026, commit 3085ebbd)"],
        ["C-02", "The project is delivered in one semester (12 weeks) by five students.", "SEP490 course rules"],
        ["C-03", "Documentation follows the SEP490 templates based on ISO/IEC 29110-5-1-2:2025.", "SEP490 course rules"],
        ["C-04", "OpenAlex use follows its API policy: polite access with OPENALEX_MAILTO and an optional API key, within its rate limits.", "OpenAlex API terms"],
        ["C-05", "Online payment is in VND through PayOS, with webhook signatures verified by the PayOS checksum key.", "PayOS merchant integration terms"],
        ["C-06", "Personal data of users (e-mail, academic profile, evidence files) must be processed and protected according to Vietnamese personal data protection rules; evidence files are deleted after the retention period.", "Decree 13/2023/ND-CP on personal data protection"],
        ["C-07", "LLM usage is limited by the provider's quota and terms; user-supplied keys stay the user's responsibility and are stored encrypted (AES-256-GCM).", "LLM provider terms (Google Gemini and others)"],
    ], [8, 62, 30]),
    ("p", "Technology choices made by the team (TypeScript, PostgreSQL with pgvector, Redis/BullMQ, Gemini) are not constraints; they are explained as architecture decisions in Report 4."),
])

tr_rows = []
for br in sorted(BR_FR, key=key):
    fs = set(BR_FR[br])
    ucs = set().union(*[FR_UC.get(f, set()) for f in fs])
    uis = set().union(*[FR_UI.get(f, set()) for f in fs])
    tr_rows.append([br, ids(ucs), ids(fs), ids(uis)])
if "BR-42" not in BR_FR:
    tr_rows.append(["BR-42", "–", "– (withdrawn on main 471cffb1)", "–"])
    tr_rows.sort(key=lambda r: key(r[0]))
uncovered_fr = sorted({f for f in FR} - set().union(*BR_FR.values()), key=key)
must_no_uc = sorted(f for f in MUST if not FR_UC.get(f))
b.fill("9. Requirements Traceability", [
    ("p", "Every business rule traces to at least one use case and functional requirement, and to a screen where the rule has one. The columns Class/Service and Entity are added in Report 4, and the test cases in Report 5."),
    ("table", "Traceability BR -> UC -> FR -> UI", ["BR", "UC", "FR", "UI"], tr_rows, [10, 26, 34, 30], 9),
    ("p", "Empty UI cells: BR-16 and BR-82 are enforced by non-screen functions (NS-13, PayOS webhook, and NS-25, PayOS order sweep); BR-93 (FR-90) works in the screening pages of the project workspace, which are not yet listed as their own screen; FR-55 and FR-56 run inside the project workspace pages (UI-20, UI-21), which are not yet specified screen by screen."),
    ("p", f"Functional requirements governed by no business rule ({len(uncovered_fr)}): {', '.join(uncovered_fr)}. They are traced through their use cases and screens in section 4.3 and section 5. "
          + ("Every Must requirement has a use case." if not must_no_uc else f"Must requirements without a use case: {', '.join(must_no_uc)}.")),
])

print("left-over guidance:", b.check_clean())
print("priorities:", counts, "missing GWT:", missing_gwt, "Must:", sorted(MUST, key=key))
empty = [r for r in tr_rows if "–" in r]
print("traceability rows with gaps:", empty)
b.save(OUT)
print("saved", OUT, "figures", b.n_fig, "tables", b.n_tab)
