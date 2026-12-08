"""Horizontal-swimlane UML activity diagrams (lanes are rows, flow runs left to right) for WF-01..WF-04, for the slides.
Same steps, guards and rules as activity.py (vertical version, Report 3); the code paths behind them were unchanged up to main c7e109ae.
Every edge is an explicit orthogonal polyline; check() counts edge crossings and edges through nodes. Usage: python activity_h.py outdir"""
import html
import os
import sys

OUT = sys.argv[1] if len(sys.argv) > 1 else "."
CW, X0, HEADW, TOP = 168, 190, 130, 92  # column pitch, x of column 0, lane-name column width, y of the first lane
SH, PAD = 92, 20                        # sub-row height inside a lane, gutter above and below
BW, DW, DH = 150, 152, 78
FONT = "fontFamily=Arial;"
SUB = "UML activity diagram with swimlanes; drawn from the code on main c7e109ae (08/12/2026)"


class D:
    def __init__(self, key, title, lanes, sub=SUB):
        self.key, self.title, self.sub = key, title, sub
        self.lanes = []  # (name, y0, height, n_sub)
        y = TOP
        for name, n in lanes:
            h = n * SH + 2 * PAD
            self.lanes.append((name, y, h, n))
            y += h
        self.H = y
        self.nodes, self.edges = {}, []

    def X(self, col):
        return X0 + col * CW

    def Y(self, lane, sub=0):
        return self.lanes[lane][1] + PAD + sub * SH + SH / 2

    def gt(self, lane, d=9):  # gutter at the top of a lane
        return self.lanes[lane][1] + d

    def gb(self, lane, d=9):  # gutter at the bottom of a lane
        return self.lanes[lane][1] + self.lanes[lane][2] - d

    def node(self, nid, lane, col, kind, text="", sub=0, w=None, h=None):
        lines = text.count("\n") + 1
        ww, hh = {"act": (w or BW, h or max(50, 15 * lines + 16)), "dec": (w or DW, h or DH), "start": (26, 26), "end": (30, 30)}[kind]
        self.nodes[nid] = dict(cx=self.X(col), cy=self.Y(lane, sub), w=ww, h=hh, kind=kind, text=text)

    def p(self, nid, side, f=0.5):
        n = self.nodes[nid]
        x0, y0 = n["cx"] - n["w"] / 2, n["cy"] - n["h"] / 2
        return {"t": (x0 + n["w"] * f, y0), "b": (x0 + n["w"] * f, y0 + n["h"]), "l": (x0, y0 + n["h"] * f), "r": (x0 + n["w"], y0 + n["h"] * f)}[side]

    def edge(self, a, b, label="", out="r", inn="l", via=(), lab=None, fo=0.5, fi=0.5):
        s, t = self.p(a, out, fo), self.p(b, inn, fi)
        pts = [s]
        if via:
            pts += list(via)
        elif abs(s[0] - t[0]) < 0.5 or abs(s[1] - t[1]) < 0.5:
            pass
        elif out in "lr" and inn in "tb":
            pts.append((t[0], s[1]))
        elif out in "tb" and inn in "lr":
            pts.append((s[0], t[1]))
        elif out in "lr":
            xm = (s[0] + t[0]) / 2
            pts += [(xm, s[1]), (xm, t[1])]
        else:
            ym = (s[1] + t[1]) / 2
            pts += [(s[0], ym), (t[0], ym)]
        pts.append(t)
        if label and lab is None:  # default label spot next to the source end
            lab = {"r": (s[0] + 5, s[1] - 12), "l": (s[0] - 8 - 6.6 * len(label), s[1] - 12),
                   "t": (s[0] + 5, s[1] - 14), "b": (s[0] + 5, s[1] + 14)}[out]
        self.edges.append(dict(a=a, b=b, label=label, pts=pts, lab=lab))

    # ------------------------------------------------------------------ checks
    def check(self):
        def segs(e):
            return list(zip(e["pts"], e["pts"][1:]))

        def inter(s1, s2):
            (a, b), (c, d) = s1, s2
            h1, h2 = abs(a[1] - b[1]) < .5, abs(c[1] - d[1]) < .5
            if h1 == h2:
                return False
            if h2:
                (a, b), (c, d) = (c, d), (a, b)
            x, y = c[0], a[1]
            inside = lambda v, p, q: min(p, q) + .5 < v < max(p, q) - .5
            return inside(x, a[0], b[0]) and inside(y, c[1], d[1])
        def overlap(s1, s2):  # collinear segments sharing more than a point
            (a, b), (c, d) = s1, s2
            for k in (0, 1):
                o = 1 - k
                if abs(a[k] - b[k]) < .5 and abs(c[k] - d[k]) < .5 and abs(a[k] - c[k]) < .5:
                    lo, hi = max(min(a[o], b[o]), min(c[o], d[o])), min(max(a[o], b[o]), max(c[o], d[o]))
                    if hi - lo > 1:
                        return True
            return False
        cross = through = 0
        for i, e in enumerate(self.edges):
            for (a, b) in segs(e):
                if abs(a[0] - b[0]) > .5 and abs(a[1] - b[1]) > .5:
                    print("  diagonal:", e["a"], e["b"])
            for f in self.edges[i + 1:]:
                for s1 in segs(e):
                    for s2 in segs(f):
                        if inter(s1, s2):
                            cross += 1
                            print("  cross:", e["a"], e["b"], "x", f["a"], f["b"])
                        if overlap(s1, s2) and not (e["b"] == f["b"] and s1[1] == s2[1]):
                            cross += 1
                            print("  overlap:", e["a"], e["b"], "x", f["a"], f["b"])
        for e in self.edges:
            for nid, n in self.nodes.items():
                if nid in (e["a"], e["b"]):
                    continue
                x0, x1, y0, y1 = n["cx"] - n["w"] / 2, n["cx"] + n["w"] / 2, n["cy"] - n["h"] / 2, n["cy"] + n["h"] / 2
                for (a, b) in segs(e):
                    if max(a[0], b[0]) > x0 and min(a[0], b[0]) < x1 and max(a[1], b[1]) > y0 and min(a[1], b[1]) < y1:
                        through += 1
                        print("  through:", e["a"], e["b"], "node", nid)
        for i, (k, m) in enumerate(self.nodes.items()):  # node overlaps
            for k2, m2 in list(self.nodes.items())[i + 1:]:
                if abs(m["cx"] - m2["cx"]) < (m["w"] + m2["w"]) / 2 + 4 and abs(m["cy"] - m2["cy"]) < (m["h"] + m2["h"]) / 2 + 4:
                    through += 1
                    print("  overlap:", k, k2)
        return cross, through

    # ------------------------------------------------------------------ draw.io
    def drawio(self, footer):
        right = max(n["cx"] + n["w"] / 2 for n in self.nodes.values()) + 40
        W = max(right, 900)
        c = [f'<mxfile><diagram id="{self.key}" name="{self.key}"><mxGraphModel dx="1400" dy="800" grid="0" page="0"><root>'
             '<mxCell id="0"/><mxCell id="1" parent="0"/>']

        def v(i, val, st, x, y, w, h):
            c.append(f'<mxCell id="{i}" value="{html.escape(val)}" style="{st}" vertex="1" parent="1">'
                     f'<mxGeometry x="{x:.1f}" y="{y:.1f}" width="{w:.1f}" height="{h:.1f}" as="geometry"/></mxCell>')
        v("title", f"<b>{self.title}</b>", "text;html=1;fontSize=20;align=left;verticalAlign=middle;" + FONT, 20, 14, W - 40, 36)
        v("sub", self.sub, "text;html=1;fontSize=13;align=left;fontColor=#555555;" + FONT, 20, 50, W - 40, 24)
        for i, (name, y0, h, _) in enumerate(self.lanes):
            v(f"lane{i}", "", f"rounded=0;html=1;fillColor={'#F7FAFD' if i % 2 else '#FFFFFF'};strokeColor=#8EA9C9;strokeWidth=1.5;", 20, y0, W - 20, h)
            v(f"head{i}", f"<b>{html.escape(name)}</b>", "rounded=0;html=1;whiteSpace=wrap;fillColor=#DCE6F2;strokeColor=#8EA9C9;strokeWidth=1.5;fontSize=14;" + FONT, 20, y0, HEADW, h)
        for nid, n in self.nodes.items():
            x, y, w, h = n["cx"] - n["w"] / 2, n["cy"] - n["h"] / 2, n["w"], n["h"]
            txt = html.escape(n["text"]).replace("\n", "<br>")
            if n["kind"] == "start":
                v(nid, "", "ellipse;html=1;fillColor=#222222;strokeColor=#222222;", x, y, w, h)
            elif n["kind"] == "end":
                v(nid, "", "ellipse;shape=endState;html=1;fillColor=#222222;strokeColor=#222222;", x, y, w, h)
            elif n["kind"] == "act":
                v(nid, txt, "rounded=1;arcSize=20;html=1;whiteSpace=wrap;fillColor=#EAF1FB;strokeColor=#2E75B6;strokeWidth=1.5;fontSize=12;spacing=3;" + FONT, x, y, w, h)
            else:
                v(nid, txt, "rhombus;html=1;whiteSpace=wrap;fillColor=#FFF4E5;strokeColor=#C55A11;strokeWidth=1.5;fontSize=11;spacing=1;" + FONT, x, y, w, h)
        for k, e in enumerate(self.edges):
            a, b = self.nodes[e["a"]], self.nodes[e["b"]]
            s, t = e["pts"][0], e["pts"][-1]
            ex, ey = (s[0] - (a["cx"] - a["w"] / 2)) / a["w"], (s[1] - (a["cy"] - a["h"] / 2)) / a["h"]
            nx, ny = (t[0] - (b["cx"] - b["w"] / 2)) / b["w"], (t[1] - (b["cy"] - b["h"] / 2)) / b["h"]
            st = ("edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;endArrow=open;endSize=9;strokeColor=#44546A;strokeWidth=1.5;" + FONT +
                  f"exitX={ex:.4f};exitY={ey:.4f};exitDx=0;exitDy=0;entryX={nx:.4f};entryY={ny:.4f};entryDx=0;entryDy=0;")
            mids = e["pts"][1:-1]
            arr = ('<Array as="points">' + "".join(f'<mxPoint x="{x:.1f}" y="{y:.1f}"/>' for x, y in mids) + "</Array>") if mids else ""
            if e["label"]:
                lx, ly = e["lab"]
                lines = e["label"].split("\n")
                v(f"el{k}", html.escape(e["label"]).replace("\n", "<br>"),
                  "text;html=1;fontSize=11;fontColor=#7A2E0E;align=left;verticalAlign=middle;labelBackgroundColor=#FFFFFF;spacing=0;" + FONT,
                  lx, ly - 8 * len(lines), 6 + 6.2 * max(len(l) for l in lines), 16 * len(lines))
            c.append(f'<mxCell id="e{k}" value="" style="{st}" edge="1" parent="1" source="{e["a"]}" target="{e["b"]}">'
                     f'<mxGeometry relative="1" as="geometry">{arr}</mxGeometry></mxCell>')
        v("foot", footer, "text;html=1;whiteSpace=wrap;fontSize=12;align=left;verticalAlign=top;fontColor=#555555;" + FONT, 20, self.H + 8, W - 40, 50)
        c.append("</root></mxGraphModel></diagram></mxfile>")
        path = os.path.join(OUT, self.key + ".drawio")
        open(path, "w", encoding="utf8").write("".join(c))
        return path


diagrams = []

# ====================================================================== WF-01
d = D("WF01_Activity_H", "WF-01 Generate an evidence-grounded analytical report",
      [("Researcher /\nStudent", 1), ("LumiGap\n(API and\nreport worker)", 2)])
d.node("s", 0, 0, "start")
d.node("a1", 0, 1, "act", "Ask a question; choose\nthe scope (project\npapers or corpus)")
d.node("a2", 1, 2, "act", "Build the evidence\npreview (free, no\ncredits charged)")
d.node("a3", 0, 3, "act", "Adjust papers; choose\nprofile fast 20 /\nstandard 50 / deep 100")
d.node("d1", 1, 4, "dec", "Within limits\nand papers in\nproject? (BR-06)")
d.node("x1", 0, 5, "act", "See the error;\nbalance unchanged")
d.node("xe", 0, 6, "end")
d.node("d2", 1, 5, "dec", "Enough credits?\n(BR-03)")
d.node("a4", 1, 6, "act", "Charge credits; store\nreport as queued;\nadd queue job")
d.node("a5", 1, 7, "act", "Worker claims job;\nretrieve evidence\n(embedding, text\nsearch as fallback)")
d.node("d3", 1, 8, "dec", "Evidence\nfound?\n(BR-07)")
d.node("a6", 1, 9, "act", "Generate the answer\nwith the LLM\n(response cache)")
d.node("d4", 1, 10, "dec", "Answer valid?\n(markdown, 50+\nchars; BR-07)")
d.node("d5", 1, 10, "dec", "Attempts left?\n(max 5; BR-07)", sub=1)
d.node("a7", 1, 11, "act", "Keep only citations\n[n] in range; store\nreport as ready")
d.node("f1", 1, 11, "act", "Mark failed; refund\nthe charge once\n(BR-04, BR-07)", sub=1)
d.node("fe", 1, 12, "end", sub=1)
d.node("a8", 0, 12, "act", "Open the report; each\ncitation opens its paper")
d.node("e", 0, 13, "end")
d.edge("s", "a1")
d.edge("a1", "a2", "", "b", "l")
d.edge("a2", "a3", "", "t", "l")
d.edge("a3", "d1", "", "b", "l")
d.edge("d1", "x1", "[no] HTTP 429 / 400", "t", "l", lab=(d.X(4) + 5, d.Y(0) + 26))
d.edge("d1", "d2", "[yes]", lab=(d.p("d1", "r")[0] + 2, d.Y(1) - 12))
d.edge("d2", "x1", "[no] Insufficient\ncredits", "t", "b", lab=(d.X(5) + 5, d.Y(1) - 64))
d.edge("x1", "xe")
d.edge("d2", "a4", "[yes]", lab=(d.p("d2", "r")[0] + 2, d.Y(1) - 12))
d.edge("a4", "a5")
d.edge("a5", "d3")
d.edge("d3", "a6", "[yes]", lab=(d.p("d3", "r")[0] + 2, d.Y(1) - 12))
d.edge("d3", "f1", "[no] Not enough corpus data", "b", "b", via=((d.X(8), d.gb(1)), (d.X(11), d.gb(1))), lab=(d.X(8) + 5, d.gb(1) - 12))
d.edge("a6", "d4")
d.edge("d4", "a7", "[yes]", lab=(d.p("d4", "r")[0] + 2, d.Y(1) - 12))
d.edge("d4", "d5", "[no]", "b", "t", lab=(d.X(10) + 5, d.p("d4", "b")[1] + 9))
d.edge("d5", "a6", "[yes] retry", "l", "b", lab=(d.X(9) + 5, d.Y(1, 1) - 12))
d.edge("d5", "f1", "[no]", lab=(d.p("d5", "r")[0] + 2, d.Y(1, 1) - 12))
d.edge("f1", "fe")
d.edge("a7", "a8", "", "r", "b")
d.edge("a8", "e")
diagrams.append((d, "The charge is refunded at most once per charged transaction (BR-04). Costs are BR-03; at most 2 pending and 10 reports per hour (BR-06). "
                   "A cache hit on generation also returns the charge (algorithm A1, Report 4 section 3.3)."))

# ====================================================================== WF-02
d = D("WF02_Activity_H", "WF-02 Discover and assess research gaps",
      [("Project team\n(owner and\nmembers)", 1), ("LumiGap\n(API and\ngap worker)", 2)])
d.node("s", 0, 0, "start")
d.node("a1", 0, 1, "act", "Choose scope and\npapers; run gap\nanalysis (FR-17)")
d.node("d1", 1, 2, "dec", "Request valid?\n(BR-06)")
d.node("x1", 0, 3, "act", "See the error;\nbalance unchanged")
d.node("xe", 0, 4, "end")
d.node("d2", 1, 3, "dec", "Enough credits?\n(30, BR-03)")
d.node("a2", 1, 4, "act", "Charge 30 credits;\nqueue the analysis")
d.node("a3", 1, 5, "act", "Collect evidence;\nsave the input\nsnapshot")
d.node("d3", 1, 6, "dec", "Enough\nevidence?\n(BR-08)")
d.node("f1", 1, 6, "act", "Mark failed;\nrefund once (BR-07)", sub=1)
d.node("fe", 1, 7, "end", sub=1)
d.node("a4", 1, 7, "act", "Generate up to 5 gaps;\ntest under-exploration\n(BR-08); save\ncandidates (PROPOSED)")
d.node("a5", 0, 8, "act", "Link reviewed\nSUPPORTING and\nCOUNTER evidence;\nrecord feasibility\n(BR-27)", h=86)
d.node("a6", 0, 9, "act", "Record team support\nwith a rationale\n(FR-92)")
d.node("d4", 1, 10, "dec", "Support\nallowed?\n(BR-95)")
d.node("a7", 1, 11, "act", "Set TEAM_SUPPORTED;\nkeep the candidate\nstatus; freeze the\nevidence packet")
d.node("a8", 0, 12, "act", "Derive a research\nquestion (FR-93)")
d.node("d5", 1, 13, "dec", "Question\nallowed?\n(BR-96)")
d.node("x3", 0, 14, "act", "See the error;\nplan unchanged")
d.node("x3e", 0, 15, "end")
d.node("a9", 1, 14, "act", "Add the question to\nthe plan with the gap\nversion and evidence\nrevisions")
d.node("e", 1, 15, "end")
d.edge("s", "a1")
d.edge("a1", "d1", "", "b", "l")
d.edge("d1", "x1", "[no]", "t", "l", lab=(d.X(2) + 5, d.Y(0) + 26))
d.edge("d1", "d2", "[yes]", lab=(d.p("d1", "r")[0] + 2, d.Y(1) - 12))
d.edge("d2", "x1", "[no] Insufficient\ncredits", "t", "b", lab=(d.X(3) + 5, d.Y(1) - 66))
d.edge("x1", "xe")
d.edge("d2", "a2", "[yes]", lab=(d.p("d2", "r")[0] + 2, d.Y(1) - 12))
d.edge("a2", "a3")
d.edge("a3", "d3")
d.edge("d3", "f1", "[no]", "b", "t", lab=(d.X(6) + 5, d.p("d3", "b")[1] + 9))
d.edge("f1", "fe")
d.edge("d3", "a4", "[yes]", lab=(d.p("d3", "r")[0] + 2, d.Y(1) - 12))
d.edge("a4", "a5", "", "t", "l")
d.edge("a5", "a6")
d.edge("a6", "d4", "", "r", "t")
d.edge("d4", "a5", "[no] refused (HTTP 400 / 409);\nstatus unchanged", "l", "b", lab=(d.X(8) + 8, d.Y(1) + 18))
d.edge("d4", "a7", "[yes]", lab=(d.p("d4", "r")[0] + 2, d.Y(1) - 12))
d.edge("a7", "a8", "", "t", "l")
d.edge("a8", "d5", "", "b", "l")
d.edge("d5", "x3", "[no]", "t", "l", lab=(d.X(13) + 5, d.Y(0) + 26))
d.edge("x3", "x3e")
d.edge("d5", "a9", "[yes]", lab=(d.p("d5", "r")[0] + 2, d.Y(1) - 12))
d.edge("a9", "e")
diagrams.append((d, "Valid request (BR-06): at most 10 gap analyses per hour, at most GAPS_TOP_K papers, write access, an accepted synthesis for a project, 3+ papers in selected mode (2 for discovery). "
                   "Team support needs reviewed SUPPORTING evidence, feasibility not NOT_FEASIBLE and no CLOSED closure check (BR-95). New evidence or a revised gap returns it to PROPOSED (BR-97). "
                   "Optional (FR-20, BR-09): the owner may ask two eligible experts to validate a candidate; team support does not need it."))

# ====================================================================== WF-03
d = D("WF03_Activity_H", "WF-03 Submit a manuscript for peer review and revise it",
      [("Author\n(project\nmember)", 1), ("LumiGap", 1), ("Reviewer\n(verified\nlecturer)", 2)])
d.node("s", 0, 0, "start")
d.node("a1", 0, 1, "act", "Create submission\nfrom a manuscript\nsnapshot or PDF")
d.node("d1", 1, 2, "dec", "Valid? (project\nactive, PDF up to\n50 MiB; BR-01, BR-10)", w=176)
d.node("x1", 0, 3, "act", "See the error (e.g.\nPDF_TOO_LARGE, 413)")
d.node("xe", 0, 4, "end")
d.node("a2", 1, 3, "act", "Store submission\n(submitted) and\nrevision 1")
d.node("a3", 0, 5, "act", "AI pre-review\n(advisory)")
d.node("a4", 1, 6, "act", "Pre-review completes:\nsubmission\nready_for_review")
d.node("a5", 0, 7, "act", "Request review:\nreviewer, published\nrubric version,\nrevision")
d.node("d2", 1, 8, "dec", "Reviewer\neligible?\n(BR-12, BR-50)")
d.node("a6", 1, 9, "act", "Request REQUESTED;\nsubmission\nunder_review")
d.node("d3", 2, 10, "dec", "Accept within\n14 days?\n(BR-51)")
d.node("ce", 2, 10, "end", sub=1)
d.node("a7", 2, 11, "act", "Score with the\nversioned rubric\n(IN_REVIEW)")
d.node("a8", 2, 12, "act", "Submit the review\nround (immutable)")
d.node("d4", 2, 13, "dec", "Revision\nneeded?\n(BR-52)")
d.node("ok", 2, 14, "end")
d.node("a9", 0, 14, "act", "Answer every required\nitem; upload a newer,\ndifferent revision")
d.node("a10", 1, 15, "act", "RESUBMITTED: new\nimmutable revision;\nold round kept")
d.edge("s", "a1")
d.edge("a1", "d1", "", "b", "l")
d.edge("d1", "x1", "[no]", "t", "l", lab=(d.X(2) + 5, d.Y(0) + 26))
d.edge("x1", "xe")
d.edge("d1", "a2", "[yes]", lab=(d.p("d1", "r")[0] + 2, d.Y(1) - 12))
d.edge("a2", "a3", "", "r", "b")
d.edge("a3", "a4", "", "r", "t")
d.edge("a4", "a5", "", "r", "b", fi=0.25)
d.edge("a5", "d2", "", "r", "t")
d.edge("d2", "a5", "[no] choose another\nreviewer", "l", "b", fi=0.75, lab=(d.X(7) + 44, d.Y(1) + 40))
d.edge("d2", "a6", "[yes]", lab=(d.p("d2", "r")[0] + 2, d.Y(1) - 12))
d.edge("a6", "d3", "", "r", "t")
d.edge("d3", "ce", "[decline / expired]", "b", "t", lab=(d.X(10) + 5, d.p("d3", "b")[1] + 10))
d.edge("d3", "a7", "[accept]", lab=(d.p("d3", "r")[0] + 2, d.Y(2) - 12))
d.edge("a7", "a8")
d.edge("a8", "d4")
d.edge("d4", "ok", "[no]\nCOMPLETED", lab=(d.p("d4", "r")[0] + 2, d.Y(2) - 22))
d.edge("d4", "a9", "[yes] REVISION_REQUESTED", "t", "l", lab=(d.X(13) + 5, d.Y(1) - 4))
d.edge("a9", "a10", "", "r", "t")
d.edge("a10", "a7", "re-review the new revision", "b", "b", via=((d.X(15), d.Y(2, 1)), (d.X(11), d.Y(2, 1))), lab=(d.X(11) + 40, d.Y(2, 1) - 11))
diagrams.append((d, "Reviewer eligibility (BR-12): active account, verified e-mail, verified Lecturer position, not the requester or a project contributor, no active duplicate request. "
                   "A reviewer cannot decline after submitting a round; submitted rounds and author responses are immutable."))

# ====================================================================== WF-04
d = D("WF04_Activity_H", "WF-04 Verify a lecturer's academic position",
      [("Lecturer", 1), ("LumiGap", 1), ("Administrator", 1)])
d.node("s", 0, 0, "start")
d.node("a1", 0, 1, "act", "Set Lecturer position\nand institution in\nthe profile")
d.node("a2", 0, 2, "act", "Submit position\nevidence (1-6 entries,\nPDF up to 10 MB)")
d.node("d1", 1, 3, "dec", "Valid and no\nother PENDING?\n(BR-13)")
d.node("a3", 1, 4, "act", "Store evidence\nPENDING; profile\nposition PENDING")
d.node("a4", 2, 5, "act", "Claim the review;\ncheck the evidence\nwith the checklist")
d.node("d2", 2, 6, "dec", "Decision?\n(BR-13)")
d.node("a6", 1, 6, "act", "VERIFIED; re-evaluate\ncapabilities; notify\n(APPROVED)")
d.node("a8", 0, 6, "act", "Can mentor projects\nand review\n(BR-11, BR-12)")
d.node("e", 0, 7, "end")
d.node("a7", 1, 7.15, "act", "REJECTED; notify\nthe lecturer", w=132)
d.node("re", 1, 7.8, "end")
d.node("a5", 1, 8.75, "act", "NEEDS_MORE_\nINFORMATION;\nnotify the lecturer", w=140)
d.edge("s", "a1")
d.edge("a1", "a2")
d.edge("a2", "d1", "", "r", "t")
d.edge("d1", "a2", "[no] e.g. already\npending (MSG33)", "l", "b", lab=(d.X(2) + 6, d.Y(1) + 20))
d.edge("d1", "a3", "[yes]", lab=(d.p("d1", "r")[0] + 2, d.Y(1) - 12))
d.edge("a3", "a4", "", "r", "t")
d.edge("a4", "d2")
d.edge("d2", "a6", "[approve]", "t", "b", lab=(d.X(6) + 5, d.p("d2", "t")[1] - 13))
d.edge("a6", "a8", "", "t", "b")
d.edge("a8", "e")
d.edge("d2", "a7", "[reject]", "r", "b", lab=(d.p("d2", "r")[0] + 2, d.Y(2) - 12))
d.edge("a7", "re")
d.edge("d2", "a5", "[more information]", "b", "b", via=((d.X(6), d.gb(2)), (d.X(8.75), d.gb(2))), lab=(d.X(6) + 8, d.gb(2) - 11))
d.edge("a5", "a2", "supplement = new revision", "t", "t", via=((d.X(8.75), d.gt(0)), (d.X(2), d.gt(0))), lab=(d.X(4), d.gt(0) + 10))
diagrams.append((d, "Only a PENDING request can be decided, and not by its own requester. Changing the position or institution invalidates PENDING or NEEDS_MORE_INFORMATION evidence "
                   "and VERIFIED evidence of the position (FR-44)."))

if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    for dg, foot in diagrams:
        cr, th = dg.check()
        print(dg.key, "nodes", len(dg.nodes), "edges", len(dg.edges), "crossings", cr, "through/overlap", th, "->", dg.drawio(foot))
