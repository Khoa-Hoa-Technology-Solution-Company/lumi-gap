"""Flowcharts for R4 3.3: A1 (rag.service.ts runRagPipeline) and A2 (gap-evidence.ts computeGapEvidence).
Each box carries the pseudocode line number it draws. Usage: python flow.py <out_dir>"""
import os
import sys
from xml.sax.saxutils import quoteattr

OUT = sys.argv[1]
os.makedirs(OUT, exist_ok=True)
F = "fontFamily=Helvetica;fontSize=13;html=1;whiteSpace=wrap;"
STY = {
    "term": "rounded=1;arcSize=50;fillColor=#D5E8D4;strokeColor=#82B366;fontStyle=1;" + F,
    "end_bad": "rounded=1;arcSize=50;fillColor=#F8CECC;strokeColor=#B85450;fontStyle=1;" + F,
    "proc": "rounded=0;fillColor=#DAE8FC;strokeColor=#6C8EBF;" + F,
    "dec": "rhombus;fillColor=#FFF2CC;strokeColor=#D6B656;" + F,
    "io": "shape=parallelogram;perimeter=parallelogramPerimeter;fixedSize=1;size=18;fillColor=#E1D5E7;strokeColor=#9673A6;" + F,
    "note": "shape=note;size=14;fillColor=#FFFDE7;strokeColor=#BFB06A;align=left;spacingLeft=8;fontSize=12;fontFamily=Helvetica;html=1;whiteSpace=wrap;",
}
SIZE = {"term": (230, 50), "end_bad": (230, 50), "proc": (300, 62), "dec": (250, 104), "io": (320, 62), "note": (300, 90)}


class Chart:
    def __init__(self, title, sub):
        self.cells, self.pos, self.n = [], {}, 0
        self.cells.append(self.v("t", title, "text;html=1;align=left;fontSize=22;fontStyle=1;fontFamily=Helvetica;", 40, 20, 1100, 34))
        self.cells.append(self.v("s", sub, "text;html=1;align=left;verticalAlign=top;whiteSpace=wrap;fontSize=13;fontColor=#444444;fontFamily=Helvetica;", 40, 58, 1100, 40))

    def v(self, cid, label, style, x, y, w, h):
        return (f'<mxCell id={quoteattr(cid)} value={quoteattr(label)} style={quoteattr(style)} vertex="1" parent="1">'
                f'<mxGeometry x="{x}" y="{y}" width="{w}" height="{h}" as="geometry"/></mxCell>')

    def node(self, cid, kind, label, cx, y):
        w, h = SIZE[kind]
        self.pos[cid] = (cx, y, w, h)
        self.cells.append(self.v(cid, label, STY[kind], cx - w / 2, y, w, h))

    def e(self, a, b, label="", pts=(), ex=None, en=None):
        self.n += 1
        st = "edgeStyle=orthogonalEdgeStyle;rounded=1;html=1;endArrow=block;endFill=1;strokeColor=#4D4D4D;fontFamily=Helvetica;fontSize=12;labelBackgroundColor=#FFFFFF;"
        if ex:
            st += f"exitX={ex[0]};exitY={ex[1]};exitDx=0;exitDy=0;"
        if en:
            st += f"entryX={en[0]};entryY={en[1]};entryDx=0;entryDy=0;"
        p = "".join(f'<mxPoint x="{x}" y="{y}"/>' for x, y in pts)
        arr = f'<Array as="points">{p}</Array>' if p else ""
        self.cells.append(f'<mxCell id="e{self.n}" value={quoteattr(label)} style={quoteattr(st)} edge="1" parent="1" source="{a}" target="{b}">'
                          f'<mxGeometry relative="1" as="geometry">{arr}</mxGeometry></mxCell>')

    def page(self, pid, name, w, h):
        return (f'<diagram id="{pid}" name={quoteattr(name)}><mxGraphModel grid="0" page="1" pageWidth="{w}" pageHeight="{h}" background="#FFFFFF">'
                f'<root><mxCell id="0"/><mxCell id="1" parent="0"/>{"".join(self.cells)}</root></mxGraphModel></diagram>')


def a1():
    c = Chart("A1 Evidence-grounded report pipeline - flowchart",
              "Draws the numbered pseudocode of section 3.3 (rag.service.ts runRagPipeline). [n] = pseudocode line. Lines 3-13 run inside the retry wrapper of line 14.")
    X, R, L = 580, 960, 170
    y = 120
    c.node("s", "term", "Worker picks report job", X, y); y += 80
    c.node("l1", "proc", "[1] load report r", X, y); y += 92
    c.node("d1", "dec", "[1] r.status = ready?", X, y)
    c.node("x1", "term", "return (idempotent replay)", R, y + 27); y += 134
    c.node("l2", "proc", "[2] claim r: set generating only if status in {queued, generating}", X, y); y += 92
    c.node("d2", "dec", "[2] a row was updated?", X, y)
    c.node("x2", "term", "return (another worker owns r)", R, y + 27); y += 134
    c.node("l3", "proc", "[3] qv &lt;- embed(r.query)", X, y)
    c.node("l3b", "proc", "[3] embedding failed: qv &lt;- none (text retrieval only)", R, y); y += 92
    c.node("l4", "proc", "[4] P &lt;- papers selected for r, in order", X, y); y += 92
    c.node("l5", "proc", "[5] add retrieve(qv, query, scope) until maxEvidencePapers (vector + keyword)", X, y); y += 92
    c.node("l6", "proc", "[6] save P as r.evidenceSnapshot", X, y); y += 92
    c.node("d7", "dec", "[7] P is empty?", X, y)
    c.node("x7", "end_bad", "[7] markFailed(no evidence); refundOnce(r)", R, y + 27); y += 134
    c.node("l8", "proc", "[8] prompt &lt;- buildPrompt(query, numbered P, trend metrics)", X, y); y += 92
    c.node("l9", "proc", "[9] out &lt;- cachedGenerate(prompt) (deep mode: tool calls; truncated or malformed: classic prompt)", X, y); y += 92
    c.node("d10", "dec", "[10] markdown present and &gt;= 50 characters?", X, y)
    c.node("x10", "proc", "[10] content error (exception)", L, y + 21)
    yd10 = y; y += 134
    c.node("l11", "proc", "[11] keep citations [n] with 1 &lt;= n &lt;= |P|; record unsupported % in groundingChecks", X, y); y += 92
    c.node("l12", "proc", "[12] one transaction: markdown, gaps, model and prompt version, status ready, grounding papers", X, y); y += 92
    c.node("d13", "dec", "[13] out came from the cache?", X, y)
    c.node("l13", "proc", "[13] refund the charge once", R, y + 21); y += 134
    c.node("ok", "term", "report ready", X, y)
    # exception path (line 14), left column under the content error
    c.node("d14", "dec", "[14] exception in lines 4-13: attempt &lt; 5?", L, yd10 + 150)
    c.node("f14", "end_bad", "[14] markFailed(r); refundOnce(r)", L, yd10 + 300)
    c.e("s", "l1"); c.e("l1", "d1")
    c.e("d1", "x1", "yes"); c.e("d1", "l2", "no")
    c.e("l2", "d2"); c.e("d2", "x2", "no"); c.e("d2", "l3", "yes")
    c.e("l3", "l3b", "fails"); c.e("l3", "l4", "ok")
    c.e("l3b", "l4", "", ex=(0.5, 1), en=(1, 0.5))
    c.e("l4", "l5"); c.e("l5", "l6"); c.e("l6", "d7")
    c.e("d7", "x7", "yes"); c.e("d7", "l8", "no")
    c.e("l8", "l9"); c.e("l9", "d10")
    c.e("d10", "x10", "no"); c.e("d10", "l11", "yes")
    c.e("l11", "l12"); c.e("l12", "d13")
    c.e("d13", "l13", "yes"); c.e("d13", "ok", "no")
    c.e("l13", "ok", "", ex=(0.5, 1), en=(1, 0.5))
    c.e("x10", "d14")
    c.e("d14", "l1", "yes: retry with backoff", ex=(0, 0.5), en=(0, 0.5), pts=((10, c.pos["d14"][1] + 52), (10, 120 + 80 + 31)))
    c.e("d14", "f14", "no")
    c.cells.append(c.v("n14", "[14] Exceptions in lines 4-13 (retrieval, provider call, line 10 content error, transaction) go to this decision; a failed embedding in line 3 is caught and falls back to text retrieval.",
                       STY["note"], 30, yd10 + 380, 290, 120))
    return c.page("A1", "A1 report pipeline", 1280, y + 120)


def a2():
    c = Chart("A2 Under-explored test for a candidate gap - flowchart",
              "Draws the numbered pseudocode of section 3.3 (gap-evidence.ts computeGapEvidence, observedVsExpected). [n] = pseudocode line. Defaults maxRatio = 0.5, alpha = 0.05.")
    X, R = 420, 820
    y = 120
    c.node("i1", "io", "[1] input N, nA, nB, nAB, k probes; thresholds minParentPapers, maxRatio, alpha", X, y); y += 96
    c.node("d0", "dec", "[1] N &gt; 0 and min(nA, nB) &gt; 0?", X, y)
    c.node("x0", "end_bad", "no evidence: lowSample, not under-explored, confidence 0", R, y + 27); y += 134
    c.node("l2", "proc", "[2] E &lt;- nA * nB / N", X, y); y += 92
    c.node("l3", "proc", "[3] R &lt;- nAB / E", X, y); y += 92
    c.node("l4", "proc", "[4] p &lt;- PoissonCDF(nAB; E)", X, y); y += 92
    c.node("l5", "proc", "[5] lowSample &lt;- min(nA, nB) &lt; minParentPapers", X, y); y += 92
    c.node("d6", "dec", "[6] not lowSample and R &lt;= maxRatio and p &lt;= alpha / k?", X, y)
    c.node("n6", "proc", "local result: not under-explored", R, y + 21); y += 134
    c.node("d7", "dec", "[7] global OpenAlex counts available and not lowSample?", X, y); y += 134
    c.node("d7b", "dec", "[7] global test (lines 2-6) under-explored?", X, y)
    c.node("v7", "proc", "[7] vetoed by the global result: not under-explored", R, y + 21); y += 134
    c.node("u7", "proc", "under-explored; evidence confidence 0.5 + 0.5 * (1 - R)", X, y); y += 96
    c.node("d8", "dec", "[8] gap grounded in the evidence pack and not answered by a corpus paper found with its own text?", X, y)
    c.node("w8", "proc", "not under-explored; confidence 0.25 * (1 - R)", R, c.pos["u7"][1])
    c.node("drop", "end_bad", "[8] drop or narrow the gap", 140, y + 160); y += 150
    c.node("keep", "term", "[8] keep the gap with its evidence result", X, y)
    c.e("i1", "d0"); c.e("d0", "x0", "no"); c.e("d0", "l2", "yes")
    c.e("l2", "l3"); c.e("l3", "l4"); c.e("l4", "l5"); c.e("l5", "d6")
    c.e("d6", "n6", "no"); c.e("d6", "d7", "yes")
    c.e("d7", "u7", "no", ex=(0, 0.5), en=(0, 0.5), pts=((210, c.pos["d7"][1] + 52), (210, c.pos["u7"][1] + 31)))
    c.e("d7", "d7b", "yes")
    c.e("d7b", "v7", "no"); c.e("d7b", "u7", "yes")
    c.e("n6", "w8", "", ex=(1, 0.5), en=(1, 0.5), pts=((R + 190, c.pos["n6"][1] + 31), (R + 190, c.pos["w8"][1] + 31))); c.e("v7", "w8")
    c.e("u7", "d8"); c.e("w8", "d8", "", ex=(0.5, 1), en=(1, 0.5), pts=((R, c.pos["d8"][1] + 52),))
    c.e("d8", "drop", "no", ex=(0, 0.5), en=(0.5, 0), pts=((140, c.pos["d8"][1] + 52),)); c.e("d8", "keep", "yes")
    return c.page("A2", "A2 under-explored test", 1100, y + 120)


for name, fn in (("R4_Algorithm_A1_Flowchart.drawio", a1), ("R4_Algorithm_A2_Flowchart.drawio", a2)):
    x = '<?xml version="1.0" encoding="UTF-8"?>\n<mxfile host="app.diagrams.net" agent="LumiGap documentation generator">' + fn() + "</mxfile>\n"
    open(os.path.join(OUT, name), "w", encoding="utf8").write(x)
    print(name)
