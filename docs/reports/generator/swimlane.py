"""Overall business flow as a UML activity diagram with swimlanes -> svg, drawio, png."""
import os, sys, html
import fitz

OUT = sys.argv[1]
LANES = ["Researcher / Student", "LumiGap", "Gap validation expert", "Lecturer / Reviewer", "Administrator"]
LW, RH, TOP, LEFT = 300, 92, 130, 30
NODES = {  # id: (lane, row, kind, text)
    "s": (0, 0, "start", ""),
    "a1": (0, 1, "act", "Search papers and\npreview evidence"),
    "d1": (1, 2, "dec", "Enough credits?\n(BR-03, BR-04)"),
    "a2": (0, 3, "act", "Top up credits through\nPayOS (supporting)"),
    "a3": (1, 4, "act", "Generate evidence-grounded\nreport (WF-01, BR-06, BR-07)"),
    "a4": (0, 5, "act", "Run gap analysis\non the scope"),
    "a5": (1, 6, "act", "Analyse gaps with supporting\nand counter evidence (BR-08)"),
    "a6": (0, 7, "act", "Request expert\nvalidation"),
    "a7": (2, 8, "act", "Vote on the gap\n(BR-09, quorum 2)"),
    "d2": (1, 9, "dec", "Gap validated?"),
    "a8": (0, 10, "act", "Create project and write\nthe manuscript (BR-10)"),
    "a9": (0, 11, "act", "Submit manuscript and\nrequest peer review (WF-03)"),
    "d3": (1, 12, "dec", "Reviewer eligible?\n(BR-12)"),
    "b1": (3, 6, "act", "Submit position\nevidence (WF-04)"),
    "b2": (4, 7, "act", "Decide verification\n(BR-13)"),
    "b3": (3, 8, "act", "Verified lecturer:\nreview opportunities open"),
    "a10": (3, 13, "act", "Accept request and review\nwith the rubric version"),
    "d4": (3, 14, "dec", "Revision\nrequested?"),
    "a11": (0, 15, "act", "Revise and resubmit\n(new immutable revision)"),
    "e": (3, 16, "end", ""),
}
EDGES = [("s", "a1", ""), ("a1", "d1", ""), ("d1", "a2", "[no]"), ("a2", "d1", ""), ("d1", "a3", "[yes]"),
         ("a3", "a4", ""), ("a4", "a5", ""), ("a5", "a6", ""), ("a6", "a7", ""), ("a7", "d2", ""),
         ("d2", "a4", "[refine / rejected]"), ("d2", "a8", "[yes]"), ("a8", "a9", ""), ("a9", "d3", ""),
         ("d3", "a9", "[no: choose another reviewer]"), ("d3", "a10", "[yes]"), ("a10", "d4", ""),
         ("d4", "a11", "[yes]"), ("a11", "a10", ""), ("d4", "e", "[no: review completed]"),
         ("b1", "b2", ""), ("b2", "b3", "[approved]"), ("b3", "a10", "")]
W = LEFT * 2 + LW * len(LANES)
H = TOP + RH * 17 + 60
BW, BH, DW, DH = 236, 58, 200, 62


def cx(lane):
    return LEFT + lane * LW + LW / 2


def cy(row):
    return TOP + row * RH + RH / 2


def size(k):
    return {"act": (BW, BH), "dec": (DW, DH), "start": (26, 26), "end": (30, 30)}[k]


s = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" font-family="Arial">',
     f'<rect width="{W}" height="{H}" fill="white"/>',
     f'<text x="{W/2}" y="42" font-size="26" font-weight="bold" text-anchor="middle">Overall business flow of LumiGap (UML activity diagram)</text>']
for i, lab in enumerate(LANES):
    x = LEFT + i * LW
    s.append(f'<rect x="{x}" y="70" width="{LW}" height="{H-100}" fill="{"#FBFCFE" if i % 2 else "#FFFFFF"}" stroke="#8EA9C9" stroke-width="1.5"/>')
    s.append(f'<rect x="{x}" y="70" width="{LW}" height="44" fill="#DCE6F2" stroke="#8EA9C9" stroke-width="1.5"/>')
    s.append(f'<text x="{x+LW/2}" y="99" font-size="18" font-weight="bold" text-anchor="middle">{html.escape(lab)}</text>')


def text(x, y, t, size=15, anchor="middle", color="#1A1A1A"):
    lines = t.split("\n")
    lh = size * 1.2
    y0 = y - (len(lines) - 1) * lh / 2
    for i, l in enumerate(lines):
        s.append(f'<text x="{x:.1f}" y="{y0+i*lh+size*0.35:.1f}" font-size="{size}" text-anchor="{anchor}" fill="{color}">{html.escape(l)}</text>')


def arrowhead(x, y, d):
    pts = {"down": f"{x},{y} {x-6},{y-12} {x+6},{y-12}", "up": f"{x},{y} {x-6},{y+12} {x+6},{y+12}",
           "right": f"{x},{y} {x-12},{y-6} {x-12},{y+6}", "left": f"{x},{y} {x+12},{y-6} {x+12},{y+6}"}[d]
    s.append(f'<polygon points="{pts}" fill="#44546A"/>')


def poly(pts, label="", lpos=None):
    d = " ".join(f"{x:.1f},{y:.1f}" for x, y in pts)
    s.append(f'<polyline points="{d}" fill="none" stroke="#44546A" stroke-width="1.8"/>')
    (x1, y1), (x2, y2) = pts[-2], pts[-1]
    arrowhead(x2, y2, "down" if y2 > y1 else "up" if y2 < y1 else ("right" if x2 > x1 else "left"))
    if label:
        lx, ly = lpos if lpos else pts[1]
        text(lx, ly, label, 13, anchor="start", color="#7A2E0E")


X = lambda n: cx(NODES[n][0])
Y = lambda n: cy(NODES[n][1])
ROUTES = {
    ("a2", "d1"): lambda: [(X("a2") + BW / 2, Y("a2")), (X("d1") - 70, Y("a2")), (X("d1") - 70, Y("d1") + 9.5)],
    ("d2", "a8"): lambda: [(X("d2"), Y("d2") + DH / 2), (X("d2"), Y("a8")), (X("a8") + BW / 2, Y("a8"))],
    ("d3", "a10"): lambda: [(X("d3") + DW / 2, Y("d3")), (X("a10") - 60, Y("d3")), (X("a10") - 60, Y("a10") - BH / 2)],
    # resubmission runs below the end node and enters the review activity from the right, so it crosses no other flow
    ("a11", "a10"): lambda: [(X("a11"), Y("a11") + BH / 2), (X("a11"), Y("e") + 34), (X("a10") + BW / 2 + 26, Y("e") + 34),
                             (X("a10") + BW / 2 + 26, Y("a10")), (X("a10") + BW / 2, Y("a10"))],
}
LPOS = {("d2", "a8"): (X("d2") + 8, Y("d2") + DH / 2 + 18), ("d3", "a10"): (X("d3") + DW / 2 + 20, Y("d3") - 12)}
for a, b, lab in EDGES:
    if (a, b) in ROUTES:
        poly(ROUTES[(a, b)](), lab, LPOS.get((a, b)))
        continue
    la, ra, ka, _ = NODES[a]
    lb, rb, kb, _ = NODES[b]
    xa, ya, xb, yb = cx(la), cy(ra), cx(lb), cy(rb)
    wa, ha = size(ka)
    wb, hb = size(kb)
    if rb > ra:  # forward
        if la == lb:
            poly([(xa, ya + ha / 2), (xb, yb - hb / 2)], lab, (xa + 8, ya + ha / 2 + 14))
        else:
            if ka == "dec":  # leave decision from its side
                sx = xa + (wa / 2 if xb > xa else -wa / 2)
                poly([(sx, ya), (xb, ya), (xb, yb - hb / 2)], lab, ((sx + xb) / 2 - 40, ya - 12))
            else:
                ym = ya + ha / 2 + 14
                poly([(xa, ya + ha / 2), (xa, ym), (xb, ym), (xb, yb - hb / 2)], lab)
    else:  # back edge: route around the left (or right) side of the source lane
        side = -1 if lb <= la else 1
        if a == "a2":
            poly([(xa + wa / 2, ya), (xb, ya), (xb, yb + hb / 2)])
            continue
        gx = LEFT + min(la, lb) * LW + 14 if side < 0 else LEFT + (max(la, lb) + 1) * LW - 14
        if a == "a11":
            gx = xa + wa / 2 + 18
            poly([(xa + wa / 2, ya), (gx, ya), (gx, yb - 26), (xb - wb / 2 - 30, yb - 26), (xb - wb / 2 - 30, yb), (xb - wb / 2, yb)])
            continue
        sx = xa - wa / 2 if ka == "dec" else xa - wa / 2
        poly([(sx, ya), (gx, ya), (gx, yb), (xb - wb / 2, yb)], lab, (gx + 6, ya - 12))

for n, (lane, row, k, t) in NODES.items():
    x, y = cx(lane), cy(row)
    if k == "start":
        s.append(f'<circle cx="{x}" cy="{y}" r="13" fill="#222"/>')
    elif k == "end":
        s.append(f'<circle cx="{x}" cy="{y}" r="15" fill="white" stroke="#222" stroke-width="2"/><circle cx="{x}" cy="{y}" r="9" fill="#222"/>')
    elif k == "act":
        s.append(f'<rect x="{x-BW/2}" y="{y-BH/2}" width="{BW}" height="{BH}" rx="14" fill="#EAF1FB" stroke="#2E75B6" stroke-width="1.6"/>')
        text(x, y, t, 15)
    else:
        s.append(f'<polygon points="{x},{y-DH/2} {x+DW/2},{y} {x},{y+DH/2} {x-DW/2},{y}" fill="#FFF4E5" stroke="#C55A11" stroke-width="1.6"/>')
        text(x, y, t, 13)
s.append(f'<text x="{LEFT}" y="{H-14}" font-size="13" fill="#555">BR codes at decisions refer to Report 3 section 3. Detailed flows: core workflows WF-01..WF-04 and the supporting credit top-up flow. '
         f'WF-04 (lecturer verification) runs independently and is a precondition for formal review.</text>')
s.append("</svg>")
open(os.path.join(OUT, "R3_Overall_Business_Flow.svg"), "w", encoding="utf8").write("\n".join(s))
pdf = fitz.open("pdf", fitz.open(os.path.join(OUT, "R3_Overall_Business_Flow.svg")).convert_to_pdf())
pdf[0].get_pixmap(dpi=110).save(os.path.join(OUT, "R3_Overall_Business_Flow.png"))
print("ok")
