"""One UML activity diagram (vertical swimlanes) per core workflow WF-01..WF-04, drawn from the code on main a81873c5.
Every edge is routed here as an explicit orthogonal polyline, so the .drawio opens exactly as checked; the script
counts crossings between edges and edges through nodes. Usage: python activity.py outdir"""
import html
import os
import sys

OUT = sys.argv[1]
RH, TOP, HEAD = 98, 110, 46
BW, BH, DW, DH = 230, 60, 214, 76
FONT = "fontFamily=Arial;"


class D:
    def __init__(self, key, title, lanes):
        self.key, self.title = key, title
        self.lanes = []  # (name, x0, width)
        x = 20
        for name, w in lanes:
            self.lanes.append((name, x, w))
            x += w
        self.W = x + 20
        self.nodes, self.edges = {}, []

    def node(self, nid, lane, row, kind, text="", col=0.5, w=None):
        _, x0, lw = self.lanes[lane]
        cx, cy = x0 + lw * col, TOP + HEAD + row * RH + RH / 2
        ww, hh = {"act": (w or BW, max(BH, 18 * (text.count(chr(10)) + 1) + 16)), "dec": (w or DW, DH), "start": (30, 30), "end": (34, 34), "note": (w or BW, 56)}[kind]
        self.nodes[nid] = dict(cx=cx, cy=cy, w=ww, h=hh, kind=kind, text=text, row=row)

    # anchor helpers: side of a node
    def p(self, nid, side, f=0.5):
        n = self.nodes[nid]
        x0, y0 = n["cx"] - n["w"] / 2, n["cy"] - n["h"] / 2
        return {"t": (x0 + n["w"] * f, y0), "b": (x0 + n["w"] * f, y0 + n["h"]), "l": (x0, y0 + n["h"] * f), "r": (x0 + n["w"], y0 + n["h"] * f)}[side]

    def edge(self, a, b, label="", out="b", inn="t", via=(), lab=None):
        """via: intermediate points; None coordinates are filled orthogonally from the neighbours."""
        s, t = self.p(a, out), self.p(b, inn)
        pts = [s]
        if not via:  # default: leave, run across at mid height (or straight), enter
            if abs(s[0] - t[0]) < 0.5 or abs(s[1] - t[1]) < 0.5:
                pass
            elif out in "lr" and inn == "t":
                pts.append((t[0], s[1]))
            elif out == "b" and inn in "lr":
                pts.append((s[0], t[1]))
            else:
                ym = s[1] + 18 if out == "b" else (s[1] + t[1]) / 2
                pts += [(s[0], ym), (t[0], ym)]
        else:
            pts += list(via)
        pts.append(t)
        self.edges.append(dict(a=a, b=b, label=label, out=out, inn=inn, pts=pts, lab=lab))

    def gutter_left(self, lane, d=14):
        return self.lanes[lane][1] + d

    def gutter_right(self, lane, d=14):
        return self.lanes[lane][1] + self.lanes[lane][2] - d

    # ------------------------------------------------------------------ checks
    def segments(self, e):
        return list(zip(e["pts"], e["pts"][1:]))

    def check(self):
        def inter(s1, s2):
            (a, b), (c, d) = s1, s2
            h1, h2 = abs(a[1] - b[1]) < .5, abs(c[1] - d[1]) < .5
            if h1 == h2:
                return False
            if h2:
                (a, b), (c, d) = (c, d), (a, b)
            # (a,b) horizontal, (c,d) vertical
            x, y = c[0], a[1]
            inside = lambda v, p, q, m: min(p, q) + m < v < max(p, q) - m
            return inside(x, a[0], b[0], 0.5) and inside(y, c[1], d[1], 0.5)
        cross = 0
        for i, e in enumerate(self.edges):
            for f in self.edges[i + 1:]:
                for s1 in self.segments(e):
                    for s2 in self.segments(f):
                        if inter(s1, s2):
                            cross += 1
                            print("  cross:", e["a"], e["b"], "x", f["a"], f["b"])
        through = 0
        for e in self.edges:
            for nid, n in self.nodes.items():
                if nid in (e["a"], e["b"]):
                    continue
                x0, x1, y0, y1 = n["cx"] - n["w"] / 2, n["cx"] + n["w"] / 2, n["cy"] - n["h"] / 2, n["cy"] + n["h"] / 2
                for (a, b) in self.segments(e):
                    if max(a[0], b[0]) > x0 and min(a[0], b[0]) < x1 and max(a[1], b[1]) > y0 and min(a[1], b[1]) < y1:
                        through += 1
                        print("  through:", e["a"], e["b"], "node", nid)
        return cross, through

    # ------------------------------------------------------------------ draw.io
    def drawio(self, footer):
        rows = max(n["row"] for n in self.nodes.values()) + 1
        H = TOP + HEAD + rows * RH + 20
        c = [f'<mxfile><diagram id="{self.key}" name="{self.key}"><mxGraphModel dx="1400" dy="1000" grid="0" page="0"><root>'
             '<mxCell id="0"/><mxCell id="1" parent="0"/>']

        def v(i, val, st, x, y, w, h):
            c.append(f'<mxCell id="{i}" value="{html.escape(val)}" style="{st}" vertex="1" parent="1">'
                     f'<mxGeometry x="{x:.1f}" y="{y:.1f}" width="{w:.1f}" height="{h:.1f}" as="geometry"/></mxCell>')
        v("title", f"<b>{self.title}</b>", "text;html=1;fontSize=21;align=left;verticalAlign=middle;" + FONT, 20, 20, self.W - 40, 40)
        v("sub", getattr(self, "sub", "UML activity diagram with swimlanes; drawn from the code on main a81873c5 (04/12/2026)"),
          "text;html=1;fontSize=14;align=left;fontColor=#555555;" + FONT, 20, 58, self.W - 40, 26)
        for i, (name, x0, w) in enumerate(self.lanes):
            v(f"lane{i}", "", f"rounded=0;html=1;fillColor={'#F7FAFD' if i % 2 else '#FFFFFF'};strokeColor=#8EA9C9;strokeWidth=1.5;", x0, TOP, w, H - TOP - 20)
            v(f"head{i}", f"<b>{html.escape(name)}</b>", "rounded=0;html=1;whiteSpace=wrap;fillColor=#DCE6F2;strokeColor=#8EA9C9;strokeWidth=1.5;fontSize=16;" + FONT, x0, TOP, w, HEAD)
        for nid, n in self.nodes.items():
            x, y, w, h = n["cx"] - n["w"] / 2, n["cy"] - n["h"] / 2, n["w"], n["h"]
            txt = html.escape(n["text"]).replace("\n", "<br>")
            if n["kind"] == "start":
                v(nid, "", "ellipse;html=1;fillColor=#222222;strokeColor=#222222;", x, y, w, h)
            elif n["kind"] == "end":
                v(nid, "", "ellipse;shape=endState;html=1;fillColor=#222222;strokeColor=#222222;", x, y, w, h)
            elif n["kind"] == "act":
                v(nid, txt, "rounded=1;arcSize=22;html=1;whiteSpace=wrap;fillColor=#EAF1FB;strokeColor=#2E75B6;strokeWidth=1.6;fontSize=14;spacing=4;" + FONT, x, y, w, h)
            elif n["kind"] == "note":
                v(nid, txt, "shape=note;size=14;html=1;whiteSpace=wrap;fillColor=#FFFDE7;strokeColor=#B7A33A;fontSize=13;align=left;spacingLeft=8;" + FONT, x, y, w, h)
            else:
                v(nid, txt, "rhombus;html=1;whiteSpace=wrap;fillColor=#FFF4E5;strokeColor=#C55A11;strokeWidth=1.6;fontSize=13;spacing=2;" + FONT, x, y, w, h)
        for k, e in enumerate(self.edges):
            a, b = self.nodes[e["a"]], self.nodes[e["b"]]
            s, t = e["pts"][0], e["pts"][-1]
            ex, ey = (s[0] - (a["cx"] - a["w"] / 2)) / a["w"], (s[1] - (a["cy"] - a["h"] / 2)) / a["h"]
            nx, ny = (t[0] - (b["cx"] - b["w"] / 2)) / b["w"], (t[1] - (b["cy"] - b["h"] / 2)) / b["h"]
            st = ("edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;endArrow=open;endSize=10;strokeColor=#44546A;strokeWidth=1.7;"
                  "fontSize=13;fontColor=#7A2E0E;labelBackgroundColor=#FFFFFF;" + FONT +
                  f"exitX={ex:.4f};exitY={ey:.4f};exitDx=0;exitDy=0;entryX={nx:.4f};entryY={ny:.4f};entryDx=0;entryDy=0;")
            mids = e["pts"][1:-1]
            arr = ('<Array as="points">' + "".join(f'<mxPoint x="{x:.1f}" y="{y:.1f}"/>' for x, y in mids) + "</Array>") if mids else ""
            if e["label"] and e["lab"]:  # free label placed at an absolute point near the source
                lx, ly = e["lab"]
                v(f"el{k}", html.escape(e["label"]).replace("\n", "<br>"),
                  "text;html=1;fontSize=13;fontColor=#7A2E0E;align=left;verticalAlign=middle;labelBackgroundColor=#FFFFFF;" + FONT, lx, ly - 13, 10 + 7.2 * max(len(l) for l in e["label"].split("\n")), 26 * len(e["label"].split("\n")))
                val = ""
            else:
                val = html.escape(e["label"]).replace("\n", "<br>")
            c.append(f'<mxCell id="e{k}" value="{val}" style="{st}" edge="1" parent="1" source="{e["a"]}" target="{e["b"]}">'
                     f'<mxGeometry relative="1" as="geometry">{arr}</mxGeometry></mxCell>')
        v("foot", footer, "text;html=1;whiteSpace=wrap;fontSize=13;align=left;verticalAlign=top;fontColor=#555555;" + FONT, 20, H - 10, self.W - 40, 60)
        c.append("</root></mxGraphModel></diagram></mxfile>")
        path = os.path.join(OUT, self.key + ".drawio")
        open(path, "w", encoding="utf8").write("".join(c))
        return path


diagrams = []

# ====================================================================== WF-01
d = D("R3_WF01_Activity", "WF-01 Generate an evidence-grounded analytical report",
      [("Researcher / Student", 290), ("LumiGap API", 290), ("Report worker (queue)", 520)])
d.node("s", 0, 0, "start")
d.node("a1", 0, 1, "act", "Ask a question; choose the scope\n(project papers or corpus)")
d.node("a2", 1, 2, "act", "Build the evidence preview\n(free, no credits charged)")
d.node("a3", 0, 3, "act", "Adjust papers; choose profile\nfast 20 / standard 50 / deep 100")
d.node("d1", 1, 4, "dec", "Within limits (BR-06)\nand papers in project?")
d.node("x1", 0, 5, "act", "See the error;\nbalance unchanged")
d.node("xe", 0, 6, "end")
d.node("d2", 1, 5, "dec", "Enough credits?\n(BR-03)")
d.node("a4", 1, 6, "act", "Charge credits; store report\nas queued; add queue job")
d.node("a5", 2, 7, "act", "Claim job (generating);\nretrieve evidence (embedding,\ntext search as fallback)", col=0.3)
d.node("d3", 2, 8, "dec", "Evidence\nfound?", col=0.3)
d.node("a6", 2, 9, "act", "Generate the answer with\nthe LLM (response cache)", col=0.3)
d.node("d4", 2, 10, "dec", "Answer valid?\n(markdown, 50+ chars)", col=0.3)
d.node("d5", 2, 10, "dec", "Attempts\nleft (max 5)?", col=0.78, w=170)
d.node("a7", 2, 11, "act", "Keep only citations [n] in\nrange; store report as ready", col=0.3)
d.node("f1", 2, 12, "act", "Mark failed; refund the\ncharge once (BR-04, BR-07)", col=0.78, w=210)
d.node("fe", 2, 13, "end", col=0.78)
d.node("a8", 0, 13, "act", "Open the report; each\ncitation opens its paper")
d.node("e", 0, 14, "end")
d.edge("s", "a1")
d.edge("a1", "a2")
d.edge("a2", "a3")
d.edge("a3", "d1")
d.edge("d1", "x1", "[no] HTTP 429 / 400", "l", "t", lab=(d.p("x1", "t")[0] + 6, d.nodes["d1"]["cy"] + 16))
d.edge("d1", "d2", "[yes]", lab=(d.nodes["d1"]["cx"] + 8, d.p("d1", "b")[1] + 10))
d.edge("d2", "x1", "[no] Insufficient credits", "l", "r", lab=(d.p("x1", "r")[0] + 4, d.nodes["d2"]["cy"] - 14))
d.edge("x1", "xe")
d.edge("d2", "a4", "[yes]", lab=(d.nodes["d2"]["cx"] + 8, d.p("d2", "b")[1] + 10))
d.edge("a4", "a5")
d.edge("a5", "d3")
GR1 = d.gutter_right(2, 10)
d.edge("d3", "f1", "[no] Not enough corpus data", "r", "r", via=((GR1, d.nodes["d3"]["cy"]), (GR1, d.nodes["f1"]["cy"])),
       lab=(d.p("d3", "r")[0] + 6, d.nodes["d3"]["cy"] - 14))
d.edge("d3", "a6", "[yes]", lab=(d.nodes["d3"]["cx"] + 8, d.p("d3", "b")[1] + 10))
d.edge("a6", "d4")
d.edge("d4", "d5", "[no]", "r", "l", lab=(d.p("d4", "r")[0] + 4, d.nodes["d4"]["cy"] - 14))
d.edge("d5", "a6", "[yes] retry", "t", "r", via=((d.nodes["d5"]["cx"], d.nodes["a6"]["cy"]),), lab=(d.nodes["d5"]["cx"] + 6, d.p("d5", "t")[1] - 16))
d.edge("d5", "f1", "[no]", lab=(d.nodes["d5"]["cx"] + 8, d.p("d5", "b")[1] + 10))
d.edge("d4", "a7", "[yes]", lab=(d.nodes["d4"]["cx"] + 8, d.p("d4", "b")[1] + 10))
d.edge("f1", "fe")
d.edge("a7", "a8", "", "b", "r", via=((d.nodes["a7"]["cx"], d.nodes["a8"]["cy"]),))
d.edge("a8", "e")
diagrams.append((d, "The credit charge is refunded at most once per charged transaction (BR-04). Costs are BR-03; limits of 2 pending and 10 reports per hour are BR-06. "
                   "A cache hit on generation also returns the charge (algorithm A1, Report 4 section 3.3)."))

# ====================================================================== WF-02
d = D("R3_WF02_Activity", "WF-02 Discover and assess research gaps",
      [("Project team (owner and members)", 320), ("LumiGap (API and gap worker)", 540)])
d.sub = "UML activity diagram with swimlanes; drawn from the code on main 03a03b5c (08/12/2026)"
M, SD = 0.33, 0.79
d.node("s", 0, 0, "start")
d.node("a1", 0, 1, "act", "Choose scope and papers;\nrun gap analysis (FR-17)")
d.node("d1", 1, 2, "dec", "Request valid?\n(BR-06, note)", col=M)
d.node("x1", 0, 3, "act", "See the error;\nbalance unchanged")
d.node("xe", 0, 4, "end")
d.node("d2", 1, 3, "dec", "Enough credits?\n(30, BR-03)", col=M)
d.node("a2", 1, 4, "act", "Charge 30 credits;\nqueue the analysis", col=M, w=260)
d.node("a3", 1, 5, "act", "Collect evidence;\nsave the input snapshot", col=M, w=260)
d.node("d3", 1, 6, "dec", "Enough evidence?\n(BR-08)", col=M)
d.node("f1", 1, 6, "act", "Mark failed;\nrefund once (BR-07)", col=SD, w=180)
d.node("fe", 1, 7, "end", col=SD)
d.node("a4", 1, 7, "act", "Generate up to 5 gaps; test\nunder-exploration (BR-08);\nsave candidates (PROPOSED)", col=M, w=260)
d.node("a5", 0, 8, "act", "Link reviewed SUPPORTING\nand COUNTER evidence;\nrecord feasibility (BR-27)", w=260)
d.node("a6", 0, 9, "act", "Record team support\nwith a rationale (FR-92)")
d.node("d4", 1, 10, "dec", "Support allowed?\n(BR-95)", col=M)
d.node("a7", 1, 11, "act", "Set TEAM_SUPPORTED; keep the\ncandidate status; freeze the\nevidence packet", col=M, w=260)
d.node("a8", 0, 12, "act", "Derive a research\nquestion (FR-93)")
d.node("d5", 1, 13, "dec", "Question allowed?\n(BR-96)", col=M)
d.node("x3", 0, 13, "act", "See the error;\nplan unchanged")
d.node("x3e", 0, 14, "end")
d.node("a9", 1, 14, "act", "Add the question to the plan\nwith the gap version and\nevidence revisions", col=M, w=260)
d.node("e", 1, 15, "end", col=M)
d.node("n1", 0, 6, "note", "Valid request (BR-06): at most 10 gap analyses per hour; at most GAPS_TOP_K papers; write access; for a project, an accepted synthesis; selected mode 3+ papers (2 for discovery)", w=270)
d.nodes["n1"]["h"] = 120
d.node("n2", 0, 15, "note", "Optional (UC-14, FR-20, BR-09): the owner may ask two eligible experts to validate a candidate; team support and research questions do not need it.", w=290)
d.nodes["n2"]["h"] = 92
d.nodes["n2"]["cy"] = TOP + HEAD + 15 * RH + RH / 2 - 4
d.edge("s", "a1")
d.edge("a1", "d1")
d.edge("d1", "x1", "[no]", "l", "t", lab=(d.p("x1", "t")[0] + 6, d.nodes["d1"]["cy"] + 16))
d.edge("d1", "d2", "[yes]", lab=(d.nodes["d1"]["cx"] + 8, d.p("d1", "b")[1] + 10))
d.edge("d2", "x1", "[no] Insufficient credits", "l", "r", lab=(d.p("x1", "r")[0] + 4, d.nodes["d2"]["cy"] - 14))
d.edge("x1", "xe")
d.edge("d2", "a2", "[yes]", lab=(d.nodes["d2"]["cx"] + 8, d.p("d2", "b")[1] + 10))
d.edge("a2", "a3")
d.edge("a3", "d3")
d.edge("d3", "f1", "[no]", "r", "l", lab=(d.p("d3", "r")[0] + 6, d.nodes["d3"]["cy"] - 14))
d.edge("f1", "fe")
d.edge("d3", "a4", "[yes]", lab=(d.nodes["d3"]["cx"] + 8, d.p("d3", "b")[1] + 10))
d.edge("a4", "a5")
d.edge("a5", "a6")
d.edge("a6", "d4")
GR1 = d.gutter_right(1, 16)
d.edge("d4", "a5", "[no] refused (HTTP 400 / 409);\nstatus unchanged", "r", "r",
       via=((GR1, d.nodes["d4"]["cy"]), (GR1, d.nodes["a5"]["cy"])), lab=(d.p("d4", "r")[0] + 6, d.nodes["d4"]["cy"] - 34))
d.edge("d4", "a7", "[yes]", lab=(d.nodes["d4"]["cx"] + 8, d.p("d4", "b")[1] + 10))
d.edge("a7", "a8")
d.edge("a8", "d5")
d.edge("d5", "x3", "[no]", "l", "r", lab=(d.p("x3", "r")[0] + 4, d.nodes["d5"]["cy"] - 14))
d.edge("x3", "x3e")
d.edge("d5", "a9", "[yes]", lab=(d.nodes["d5"]["cx"] + 8, d.p("d5", "b")[1] + 10))
d.edge("a9", "e")
diagrams.append((d, "Team support needs reviewed SUPPORTING evidence from included papers, a feasibility verdict that is not NOT_FEASIBLE and no CLOSED closure check (BR-95). "
                   "Revising the gap or linking new evidence returns it to PROPOSED; a changed source or extraction sets NEEDS_MORE_EVIDENCE (BR-97). A failed analysis is retried as a new analysis (FR-18)."))

# ====================================================================== WF-03
d = D("R3_WF03_Activity", "WF-03 Submit a manuscript for peer review and revise it",
      [("Author (project member)", 330), ("LumiGap", 300), ("Reviewer (verified lecturer)", 340)])
d.node("s", 0, 0, "start")
d.node("a1", 0, 1, "act", "Create submission from a\nmanuscript snapshot or PDF")
d.node("d1", 1, 2, "dec", "Valid? (project active,\nPDF up to 50 MiB)")
d.node("x1", 0, 3, "act", "See the error\n(e.g. PDF_TOO_LARGE, 413)", col=0.32, w=196)
d.node("xe", 0, 4, "end", col=0.32)
d.node("a2", 1, 3, "act", "Store submission (submitted)\nand revision 1")
d.node("a3", 0, 4, "act", "AI pre-review\n(advisory)", col=0.8, w=124)
d.node("a4", 1, 5, "act", "Pre-review completes:\nsubmission ready_for_review")
d.node("a5", 0, 6, "act", "Request review: reviewer,\npublished rubric version, revision")
d.node("d2", 1, 7, "dec", "Reviewer eligible?\n(BR-12)")
d.node("a6", 1, 8, "act", "Request REQUESTED (expires\nin 14 days); under_review")
d.node("d3", 2, 9, "dec", "Accept?", col=0.42, w=170)
d.node("ce", 2, 9, "end", col=0.86)
d.node("a7", 2, 10, "act", "Score with the versioned\nrubric (IN_REVIEW)", col=0.42)
d.node("a8", 2, 11, "act", "Submit the review round\n(immutable)", col=0.42)
d.node("d4", 2, 12, "dec", "Revision needed?", col=0.42, w=190)
d.node("ok", 2, 13, "end", col=0.42)
d.node("a9", 0, 12, "act", "Answer every required item;\nupload a newer, different revision")
d.node("a10", 1, 14, "act", "RESUBMITTED: new immutable\nrevision; old round kept")
d.edge("s", "a1")
d.edge("a1", "d1")
d.edge("d1", "x1", "[no]", "l", "t", lab=(d.p("x1", "t")[0] + 6, d.nodes["d1"]["cy"] + 16))
d.edge("x1", "xe")
d.edge("d1", "a2", "[yes]", lab=(d.nodes["d1"]["cx"] + 8, d.p("d1", "b")[1] + 10))
d.edge("a2", "a3", "", "b", "r", via=((d.nodes["a2"]["cx"], d.nodes["a3"]["cy"]),))
d.edge("a3", "a4", "", "b", "l", via=((d.nodes["a3"]["cx"], d.nodes["a4"]["cy"]),))
d.edge("a4", "a5", "", "b", "r", via=((d.nodes["a4"]["cx"], d.nodes["a5"]["cy"]),))
d.edge("a5", "d2")
GL3 = d.gutter_left(0, 12)
d.edge("d2", "a5", "[no] choose another reviewer", "l", "l", via=((GL3, d.nodes["d2"]["cy"]), (GL3, d.nodes["a5"]["cy"])),
       lab=(GL3 + 8, d.nodes["d2"]["cy"] - 14))
d.edge("d2", "a6", "[yes]", lab=(d.nodes["d2"]["cx"] + 8, d.p("d2", "b")[1] + 10))
d.edge("a6", "d3")
d.edge("d3", "ce", "[decline / expired]", "r", "l", lab=(d.p("d3", "r")[0] - 4, d.nodes["d3"]["cy"] - 20))
d.edge("d3", "a7", "[accept]", lab=(d.nodes["d3"]["cx"] + 8, d.p("d3", "b")[1] + 10))
d.edge("a7", "a8")
d.edge("a8", "d4")
d.edge("d4", "ok", "[no] COMPLETED", lab=(d.nodes["d4"]["cx"] + 8, d.p("d4", "b")[1] + 10))
d.edge("d4", "a9", "[yes] REVISION_REQUESTED", "l", "r", lab=(d.p("a9", "r")[0] + 6, d.nodes["d4"]["cy"] - 14))
d.edge("a9", "a10", "", "b", "l", via=((d.nodes["a9"]["cx"], d.nodes["a10"]["cy"]),))
GR3 = d.gutter_right(2, 12)
d.edge("a10", "a7", "re-review the new revision", "r", "r", via=((GR3, d.nodes["a10"]["cy"]), (GR3, d.nodes["a7"]["cy"])),
       lab=(d.p("a10", "r")[0] + 8, d.nodes["a10"]["cy"] + 16))
diagrams.append((d, "Reviewer eligibility (BR-12): active account, verified e-mail, verified Lecturer position, not the requester or a project contributor, no active duplicate request. "
                   "A reviewer cannot decline after submitting a round; submitted rounds and author responses are immutable."))

# ====================================================================== WF-04
d = D("R3_WF04_Activity", "WF-04 Verify a lecturer's academic position",
      [("Lecturer", 300), ("LumiGap", 310), ("Administrator", 320)])
d.node("s", 0, 0, "start")
d.node("a1", 0, 1, "act", "Set Lecturer position and\ninstitution in the profile")
d.node("a2", 0, 2, "act", "Submit position evidence\n(1-6 entries, PDF up to 10 MB)")
d.node("d1", 1, 3, "dec", "Valid and no other\nPENDING? (BR-13)")
d.node("a3", 1, 4, "act", "Store evidence PENDING;\nprofile position PENDING")
d.node("a4", 2, 5, "act", "Claim the review; check the\nevidence with the checklist")
d.node("d2", 2, 6, "dec", "Decision?", col=0.42, w=170)
d.node("a5", 1, 6, "act", "NEEDS_MORE_INFORMATION;\nnotify the lecturer")
d.node("a6", 1, 7, "act", "VERIFIED; re-evaluate\ncapabilities; notify (APPROVED)")
d.node("a7", 1, 8, "act", "REJECTED; notify\nthe lecturer")
d.node("a8", 0, 8, "act", "Can mentor projects and\nreview (BR-11, BR-12)")
d.node("re", 1, 9, "end")
d.node("e", 0, 9, "end")
d.nodes["a4"]["cx"] = d.nodes["d2"]["cx"]
GL4 = d.gutter_left(0, 12)
d.edge("s", "a1")
d.edge("a1", "a2")
d.edge("a2", "d1")
d.edge("d1", "a2", "[no] e.g. already pending (MSG33)", "l", "l", via=((GL4, d.nodes["d1"]["cy"]), (GL4, d.nodes["a2"]["cy"])),
       lab=(GL4 + 8, d.nodes["d1"]["cy"] + 16))
d.edge("d1", "a3", "[yes]", lab=(d.nodes["d1"]["cx"] + 8, d.p("d1", "b")[1] + 10))
d.edge("a3", "a4")
d.edge("a4", "d2")
d.edge("d2", "a5", "[more information]", "l", "r", lab=(d.p("a5", "r")[0] + 4, d.nodes["d2"]["cy"] - 14))
d.edge("a5", "a2", "", "l", "l", via=((GL4, d.nodes["a5"]["cy"]), (GL4, d.nodes["a2"]["cy"])))
d.edge("d2", "a6", "[approve]", "b", "r", via=((d.nodes["d2"]["cx"], d.nodes["a6"]["cy"]),), lab=(d.nodes["d2"]["cx"] + 8, d.p("d2", "b")[1] + 12))
XR4 = d.p("d2", "r")[0] + 26
d.edge("d2", "a7", "[reject]", "r", "r", via=((XR4, d.nodes["d2"]["cy"]), (XR4, d.nodes["a7"]["cy"])), lab=(d.p("d2", "r")[0] + 2, d.nodes["d2"]["cy"] - 16))
d.edge("a6", "a8", "", "l", "t", via=((d.nodes["a8"]["cx"], d.nodes["a6"]["cy"]),))
d.edge("a7", "re")
d.edge("a8", "e")
diagrams.append((d, "Only a PENDING request can be decided, and not by its own requester. Changing the position or institution invalidates PENDING or NEEDS_MORE_INFORMATION evidence "
                   "and VERIFIED evidence of the position (FR-44). A supplement after NEEDS_MORE_INFORMATION is a new revision of the request."))

if __name__ == "__main__":
    for dg, foot in diagrams:
        cr, th = dg.check()
        print(dg.key, "nodes", len(dg.nodes), "edges", len(dg.edges), "crossings", cr, "through", th, "->", dg.drawio(foot))
