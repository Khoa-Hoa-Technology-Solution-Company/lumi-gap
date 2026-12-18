"""Computes the AI-01..AI-06 metrics from the labels in AI_Gold_Cases.xlsx and writes them to the Summary sheet.
Only rows with a 'final' label count. Intervals: 95% percentile bootstrap, resampling gold cases (not single claims),
2,000 resamples, fixed seed. Agreement and Cohen's kappa compare label_a with label_b (or human with AI for AI-06)."""
import argparse
import math
import os
import random
from collections import Counter, defaultdict
from datetime import datetime

from openpyxl import load_workbook

HERE = os.path.dirname(os.path.abspath(__file__))
RESAMPLES, SEED = 2000, 490


# ---------------------------------------------------------------- pure functions
def kappa(pairs):
    """Cohen's kappa for a list of (a, b) labels; None when it cannot be computed."""
    pairs = [(a, b) for a, b in pairs if a not in (None, "") and b not in (None, "")]
    if not pairs:
        return None, None
    n = len(pairs)
    po = sum(a == b for a, b in pairs) / n
    ca, cb = Counter(a for a, _ in pairs), Counter(b for _, b in pairs)
    pe = sum(ca[k] * cb[k] for k in set(ca) | set(cb)) / (n * n)
    return po, (None if pe == 1 else (po - pe) / (1 - pe))


def ratio_by_case(groups):
    """groups: {case: (hits, total)} -> pooled ratio."""
    hits = sum(h for h, _ in groups.values())
    total = sum(t for _, t in groups.values())
    return hits / total if total else None


def bootstrap(groups, stat, rng):
    keys = list(groups)
    if len(keys) < 2:
        return None, None
    values = []
    for _ in range(RESAMPLES):
        sample = {i: groups[rng.choice(keys)] for i in range(len(keys))}
        v = stat(sample)
        if v is not None:
            values.append(v)
    values.sort()
    return values[int(0.025 * len(values))], values[int(0.975 * len(values)) - 1]


def dcg(rels):
    return sum((2 ** r - 1) / math.log2(i + 2) for i, r in enumerate(rels))


def ndcg_at(ranked_ids, rel, k=10):
    """ranked_ids: paper ids in system order; rel: {paper_id: 0|1|2} over every judged paper of the query."""
    ideal = dcg(sorted(rel.values(), reverse=True)[:k])
    if ideal == 0:
        return None
    return dcg([rel.get(p, 0) for p in ranked_ids[:k]]) / ideal


# ---------------------------------------------------------------- workbook access
def table(wb, name):
    ws = wb[name]
    head = [c.value for c in ws[1]]
    out = []
    for r in range(2, ws.max_row + 1):
        row = {h: ws.cell(r, j + 1).value for j, h in enumerate(head) if h}
        if any(v not in (None, "") for k, v in row.items() if k != "case_id"):
            out.append(row)
    return out


def labelled_ratio(rows, positive, excluded=()):
    groups = defaultdict(lambda: [0, 0])
    for r in rows:
        f = r.get("final")
        if f in (None, "") or f in excluded:
            continue
        groups[r["case_id"]][0] += f == positive
        groups[r["case_id"]][1] += 1
    return {k: tuple(v) for k, v in groups.items()}


def score(wb):
    rng = random.Random(SEED)
    out = []

    for feature, sheet, positive, excluded, metric in [
        ("AI-01", "AI-01 Claims", "SUPPORTED", ("NOT_A_CLAIM",), "claim support rate"),
        ("AI-02", "AI-02 Candidates", "GENUINE", (), "genuine-gap precision"),
        ("AI-05", "AI-05 Questions", "GROUNDED", (), "grounded answer rate"),
    ]:
        rows = table(wb, sheet)
        groups = labelled_ratio(rows, positive, excluded)
        lo, hi = bootstrap(groups, ratio_by_case, rng)
        po, k = kappa([(r.get("label_a"), r.get("label_b")) for r in rows if r.get("label_a") not in excluded])
        n = sum(t for _, t in groups.values())
        out.append([feature, metric, n, ratio_by_case(groups), lo, hi, po, k,
                    f"{len(groups)} cases" + ("; PARTIAL counted as not supported" if feature == "AI-01" else "")])

    # AI-03: nDCG@10 of both orders, and the gain
    queries = {r["case_id"]: r for r in table(wb, "AI-03 Queries") if r.get("vector_top20")}
    rel = defaultdict(dict)
    judged = table(wb, "AI-03 Judgements")
    for r in judged:
        if r.get("final") not in (None, ""):
            rel[r["case_id"]][str(r["paper_id"])] = int(r["final"])
    per = {}
    for cid, q in queries.items():
        if cid not in rel:
            continue
        v = ndcg_at(str(q["vector_top20"]).split("\n"), rel[cid])
        g = ndcg_at(str(q["rerank_top20"] or "").split("\n"), rel[cid])
        if v is not None and g is not None:
            per[cid] = (v, g)
    mean = lambda s, i: (sum(x[i] for x in s.values()) / len(s)) if s else None
    gain = lambda s: (sum(b - a for a, b in s.values()) / len(s)) if s else None
    po, k = kappa([(r.get("rel_a"), r.get("rel_b")) for r in judged])
    for metric, stat in [("nDCG@10 vector order", lambda s: mean(s, 0)), ("nDCG@10 re-ranked", lambda s: mean(s, 1)), ("nDCG@10 gain (re-rank - vector)", gain)]:
        lo, hi = bootstrap(per, stat, rng)
        out.append(["AI-03", metric, len(per), stat(per), lo, hi, po, k, "queries with at least one relevant paper"])

    # AI-04: recall of known format issues, false findings per PDF
    pdfs = [r for r in table(wb, "AI-04 PDFs") if r.get("known_count") not in (None, "") and r.get("found_known") not in (None, "")]
    groups = {r["case_id"]: (int(r["found_known"]), int(r["known_count"])) for r in pdfs}
    lo, hi = bootstrap(groups, ratio_by_case, rng)
    out.append(["AI-04", "format-issue recall", sum(t for _, t in groups.values()), ratio_by_case(groups), lo, hi, None, None, f"{len(groups)} PDFs"])
    ff = [int(r["false_findings"]) for r in pdfs if r.get("false_findings") not in (None, "")]
    out.append(["AI-04", "false findings per PDF", len(ff), (sum(ff) / len(ff)) if ff else None, None, None, None, None, ""])

    # AI-06: agreement of the AI suggestion with the human decision
    rows = [r for r in table(wb, "AI-06 Screening") if r.get("human_decision") and r.get("ai_suggestion")]
    groups = {r["case_id"]: (int(r["human_decision"] == r["ai_suggestion"]), 1) for r in rows}
    lo, hi = bootstrap(groups, ratio_by_case, rng)
    po, k = kappa([(r["human_decision"], r["ai_suggestion"]) for r in rows])
    out.append(["AI-06", "agreement with human decision", len(rows), po, lo, hi, po, k, "kappa: human vs AI"])
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--book", default=os.path.join(HERE, "AI_Gold_Cases.xlsx"))
    a = ap.parse_args()
    wb = load_workbook(a.book)
    result = score(wb)
    ws = wb["Summary"]
    ws.delete_rows(2, ws.max_row)
    stamp = datetime.now().strftime("%d/%m/%Y %H:%M")
    fmt = lambda v: "-" if v is None else (f"{v:.3f}" if isinstance(v, float) else str(v))
    for row in result:
        ws.append(row[:8] + [stamp, row[8]])
        print(f"{row[0]:6} {row[1]:34} n={fmt(row[2]):>5}  value={fmt(row[3])}  95% [{fmt(row[4])}, {fmt(row[5])}]  agreement={fmt(row[6])}  kappa={fmt(row[7])}")
    wb.save(a.book)
    print("saved", a.book)


if __name__ == "__main__":
    main()
