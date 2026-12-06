"""Runs AI-01..AI-03 of LumiGap on the gold cases of AI_Gold_Cases.xlsx and writes the units to label.

Endpoints (checked on main a81873c5):
  POST /api/v1/auth/login            {email, password}            -> data.tokens.accessToken
  POST /api/v1/reports               {query, topic?, yearFrom?, yearTo?, language} -> 202 data.id
  GET  /api/v1/reports/:id           data.status queued|generating|ready|failed, data.markdown, data.groundingPapers, data.groundingChecks
  POST /api/v1/gaps/analyze          {topic, yearFrom?, yearTo?}   -> 202 data.analysisId
  GET  /api/v1/gaps/analyze/:id      data.status queued|analyzing|ready|failed
  GET  /api/v1/gaps?analysisId=..    the candidate gaps of that run
  GET  /api/v1/search?q=..&pageSize=20[&rerank=true]  data.papers

Credentials come from LUMIGAP_EMAIL and LUMIGAP_PASSWORD. Raw responses are kept in runs/<feature>/.
A case that already has a report_id / analysis_id / result is skipped, so a stopped run can be resumed.
"""
import argparse
import json
import os
import re
import sys
import time
from datetime import datetime

import urllib.error
import urllib.parse
import urllib.request
from openpyxl import load_workbook

HERE = os.path.dirname(os.path.abspath(__file__))
POLL_SECONDS, POLL_LIMIT = 10, 90          # 15 minutes per report or analysis
PAUSE_BETWEEN_CASES = 5


class Api:
    def __init__(self, base):
        self.base = base.rstrip("/") + "/api/v1"
        self.headers = {"Content-Type": "application/json", "Accept": "application/json"}

    def login(self):
        email, password = os.environ.get("LUMIGAP_EMAIL"), os.environ.get("LUMIGAP_PASSWORD")
        if not email or not password:
            sys.exit("Set LUMIGAP_EMAIL and LUMIGAP_PASSWORD")
        body = self.call("POST", "/auth/login", json={"email": email, "password": password})
        self.headers["Authorization"] = "Bearer " + body["tokens"]["accessToken"]

    def call(self, method, path, json=None, params=None, _retried=False):
        url = self.base + path + ("?" + urllib.parse.urlencode(params) if params else "")
        data = None if json is None else __import__("json").dumps(json).encode("utf-8")
        req = urllib.request.Request(url, data=data, method=method, headers=dict(self.headers))
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                status, raw = r.status, r.read()
        except urllib.error.HTTPError as e:
            status, raw = e.code, e.read()
        try:
            payload = __import__("json").loads(raw or b"{}")
        except ValueError:
            raise RuntimeError(f"{method} {path}: HTTP {status}, not JSON")
        if status == 401 and path != "/auth/login" and not _retried:
            self.login()  # access tokens live 15 minutes; a long poll outlives them
            return self.call(method, path, json=json, params=params, _retried=True)
        if status >= 400 or payload.get("success") is False:
            err = payload.get("error") or {}
            raise RuntimeError(f"{method} {path}: HTTP {status} {err.get('code', '')} {err.get('message', '')}".strip())
        return payload.get("data")

    def poll(self, path, done):
        for _ in range(POLL_LIMIT):
            data = self.call("GET", path)
            if data.get("status") in done:
                return data
            time.sleep(POLL_SECONDS)
        raise RuntimeError(f"GET {path}: still {data.get('status')} after {POLL_SECONDS * POLL_LIMIT} s")


# ---------------------------------------------------------------- pure helpers (checked without the API)
def rows(ws):
    head = [c.value for c in ws[1]]
    for r in range(2, ws.max_row + 1):
        yield r, {h: ws.cell(r, j + 1).value for j, h in enumerate(head) if h}


def col(ws, name):
    return [c.value for c in ws[1]].index(name) + 1


def year(v):
    return int(v) if v not in (None, "") else None


def strip_markdown(line):
    line = re.sub(r"^\s*(?:[-*+]|\d+[.)])\s+", "", line)
    line = re.sub(r"[*_`]+", "", line)
    return line.strip()


def split_claims(markdown):
    """Sentences of the report body, in order. Headings, tables and code are left out; lists keep one item per sentence group."""
    out, in_code = [], False
    for raw in (markdown or "").splitlines():
        if raw.strip().startswith("```"):
            in_code = not in_code
            continue
        if in_code or not raw.strip() or raw.lstrip().startswith(("#", "|", ">")):
            continue
        text = strip_markdown(raw)
        # split after . ! ? when followed by a space and a capital letter or digit, keeping [n] markers with their sentence
        for sentence in re.split(r"(?<=[.!?])(?:\s*\[[\d,\s–-]+\])?\s+(?=[A-Z0-9À-Ỹ\"(])", text):
            sentence = sentence.strip()
            if len(sentence) >= 25:
                out.append(sentence)
    return out


def citations(sentence):
    nums = []
    for group in re.findall(r"\[([\d,\s–-]+)\]", sentence):
        for part in re.split(r"\s*,\s*", group.strip()):
            m = re.fullmatch(r"(\d+)\s*[–-]\s*(\d+)", part)
            if m and int(m.group(2)) - int(m.group(1)) <= 20:
                nums.extend(range(int(m.group(1)), int(m.group(2)) + 1))
            elif part.isdigit():
                nums.append(int(part))
    return sorted(set(nums))


def cited_titles(nums, papers, ids):
    out = []
    for n in nums:
        if 1 <= n <= len(papers):
            p = papers[n - 1]
            out.append(f"[{n}] {p.get('title', '')} ({p.get('id', '')})")
        elif 1 <= n <= len(ids):
            out.append(f"[{n}] {ids[n - 1]}")
        else:
            out.append(f"[{n}] (no such evidence paper)")
    return "\n".join(out)


def save_raw(feature, case_id, data):
    folder = os.path.join(HERE, "runs", feature)
    os.makedirs(folder, exist_ok=True)
    with open(os.path.join(folder, f"{case_id}.json"), "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)


def paper_list(data):
    if isinstance(data, dict):
        for key in ("papers", "items", "data"):
            if isinstance(data.get(key), list):
                return data[key]
    return data if isinstance(data, list) else []


# ---------------------------------------------------------------- features
def ai01(api, wb):
    cases, claims = wb["AI-01 Cases"], wb["AI-01 Claims"]
    for r, c in rows(cases):
        if not c["query"] or c["status"] in ("ready", "failed"):
            continue
        if c["report_id"]:  # resumed case: use the earlier report if it has finished, otherwise start a new one
            try:
                prev = api.call("GET", f"/reports/{c['report_id']}")
            except RuntimeError:
                prev = {}
            if prev.get("status") in ("ready", "failed"):
                cases.cell(r, col(cases, "status"), prev.get("status"))
                rep = prev
                save_raw("ai01", c["case_id"], rep)
                cov = (rep.get("groundingChecks") or {}).get("citationCoverage") or {}
                cases.cell(r, col(cases, "citation_coverage_pct"), cov.get("pct"))
                papers, ids = rep.get("groundingPapers") or [], rep.get("groundingPaperIds") or []
                for i, sentence in enumerate(split_claims(rep.get("markdown")), start=1):
                    claims.append([c["case_id"], i, sentence, cited_titles(citations(sentence), papers, ids)])
                print(c["case_id"], rep.get("status"), "(earlier report)")
                continue
            cases.cell(r, col(cases, "note"), f"earlier report {c['report_id']} was {prev.get('status')}; new report started")
        body = {"query": str(c["query"]), "language": c["language"] or "auto"}
        if c["topic"]:
            body["topic"] = str(c["topic"])
        for k, v in (("yearFrom", year(c["year_from"])), ("yearTo", year(c["year_to"]))):
            if v:
                body[k] = v
        try:
            rid = api.call("POST", "/reports", json=body)["id"]
            cases.cell(r, col(cases, "report_id"), rid)
            rep = api.poll(f"/reports/{rid}", {"ready", "failed"})
        except RuntimeError as e:
            cases.cell(r, col(cases, "note"), str(e)[:300])
            print(c["case_id"], "error:", e)
            continue
        save_raw("ai01", c["case_id"], rep)
        cases.cell(r, col(cases, "status"), rep.get("status"))
        cov = (rep.get("groundingChecks") or {}).get("citationCoverage") or {}
        cases.cell(r, col(cases, "citation_coverage_pct"), cov.get("pct"))
        papers, ids = rep.get("groundingPapers") or [], rep.get("groundingPaperIds") or []
        for i, sentence in enumerate(split_claims(rep.get("markdown")), start=1):
            claims.append([c["case_id"], i, sentence, cited_titles(citations(sentence), papers, ids)])
        print(c["case_id"], rep.get("status"))
        time.sleep(PAUSE_BETWEEN_CASES)


def ai02(api, wb):
    topics, cands = wb["AI-02 Topics"], wb["AI-02 Candidates"]
    for r, c in rows(topics):
        if not c["topic"] or c["analysis_id"]:
            continue
        body = {"topic": str(c["topic"])}
        for k, v in (("yearFrom", year(c["year_from"])), ("yearTo", year(c["year_to"]))):
            if v:
                body[k] = v
        try:
            aid = api.call("POST", "/gaps/analyze", json=body)["analysisId"]
            topics.cell(r, col(topics, "analysis_id"), aid)
            run = api.poll(f"/gaps/analyze/{aid}", {"ready", "failed"})
            gaps = paper_list(api.call("GET", "/gaps", params={"analysisId": aid, "pageSize": 50})) if run.get("status") == "ready" else []
        except RuntimeError as e:
            topics.cell(r, col(topics, "note"), str(e)[:300])
            print(c["case_id"], "error:", e)
            continue
        save_raw("ai02", c["case_id"], {"analysis": run, "gaps": gaps})
        topics.cell(r, col(topics, "status"), run.get("status"))
        topics.cell(r, col(topics, "candidates"), len(gaps))
        for i, g in enumerate(gaps, start=1):
            support = g.get("supportingPaperIds") or []
            cands.append([c["case_id"], i, g.get("title"), g.get("description"), ", ".join(map(str, support))])
        print(c["case_id"], run.get("status"), len(gaps), "candidates")
        time.sleep(PAUSE_BETWEEN_CASES)


def ai03(api, wb):
    queries, judge = wb["AI-03 Queries"], wb["AI-03 Judgements"]
    for r, c in rows(queries):
        if not c["query"] or c["vector_top20"]:
            continue
        try:
            plain = paper_list(api.call("GET", "/search", params={"q": str(c["query"]), "pageSize": 20}))
            time.sleep(PAUSE_BETWEEN_CASES)
            ranked = paper_list(api.call("GET", "/search", params={"q": str(c["query"]), "pageSize": 20, "rerank": "true"}))
        except RuntimeError as e:
            queries.cell(r, col(queries, "note"), str(e)[:300])
            print(c["case_id"], "error:", e)
            continue
        save_raw("ai03", c["case_id"], {"vector": plain, "rerank": ranked})
        v_ids, r_ids = [str(p.get("id")) for p in plain], [str(p.get("id")) for p in ranked]
        queries.cell(r, col(queries, "vector_top20"), "\n".join(v_ids))
        queries.cell(r, col(queries, "rerank_top20"), "\n".join(r_ids))
        titles = {str(p.get("id")): p.get("title") for p in plain + ranked}
        for pid in dict.fromkeys(v_ids + r_ids):
            judge.append([c["case_id"], pid, titles.get(pid),
                          v_ids.index(pid) + 1 if pid in v_ids else None,
                          r_ids.index(pid) + 1 if pid in r_ids else None])
        print(c["case_id"], len(v_ids), "vector,", len(r_ids), "re-ranked")
        time.sleep(PAUSE_BETWEEN_CASES)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("feature", choices=["ai01", "ai02", "ai03"])
    ap.add_argument("--base", default="http://localhost:4000")
    ap.add_argument("--book", default=os.path.join(HERE, "AI_Gold_Cases.xlsx"))
    a = ap.parse_args()
    wb = load_workbook(a.book)
    api = Api(a.base)
    api.login()
    wb["Run"].append([a.feature.upper(), datetime.now().strftime("%d/%m/%Y %H:%M"), "", "", "", a.base,
                      os.environ.get("LUMIGAP_EMAIL"), "", os.path.join("runs", a.feature), "commit and models: fill in by hand"])
    try:
        {"ai01": ai01, "ai02": ai02, "ai03": ai03}[a.feature](api, wb)
    finally:
        wb.save(a.book)
        print("saved", a.book)


if __name__ == "__main__":
    main()
