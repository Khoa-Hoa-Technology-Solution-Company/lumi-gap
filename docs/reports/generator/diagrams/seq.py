"""Sequence diagram -> draw.io, same look as the PlantUML sequences of Report 4.
Usage: python seq.py out.drawio   (diagram defined in DIAGRAM below)
Steps: ("msg", src, dst, text, kind) kind in sync | async | ret; src == dst draws a self call.
       ("alt", label) / ("else", label) / ("opt", label) / ("end",) open, split and close a fragment.
       ("note", over, text)."""
import sys, html

COLW, TOP, HEAD_H, ROW, LEFT = 165, 60, 52, 40, 30
FILL = {"queue": "#EFE6F8", "worker": "#FFF1DC", "service": "#E3F2E5", "db": "#EFE6F8", "ext": "#F0F1F3"}

DIAGRAM = {
    "title": "WF01 Report worker: claim, retrieve, generate, persist, notify",
    "parts": [("Q", "report\nqueue", "queue"), ("K", "report.worker\n<<worker>>", "worker"), ("P", "ragService", "service"),
              ("DB", "PostgreSQL", "db"), ("E", "embedding\nProvider\n<<external>>", "ext"), ("L", "llmRun (Gemini)\n<<external>>", "ext"),
              ("G", "gapsService", "service"), ("N", "notification\nService", "service")],
    "steps": [
        ("msg", "Q", "K", "deliver job generate-report", "async"),
        ("msg", "K", "P", "runRagPipeline(reportId) inside withUserAi", "sync"),
        ("msg", "P", "DB", "claim: status queued to generating", "sync"),
        ("msg", "P", "E", "embed(query)", "sync"),
        ("alt", "embedding fails"),
        ("msg", "E", "P", "error (text-search fallback)", "ret"),
        ("else", "embedding ok"),
        ("msg", "E", "P", "query vector", "ret"),
        ("end",),
        ("msg", "P", "DB", "collectReportEvidence (vector and text search)", "sync"),
        ("msg", "DB", "P", "evidence papers", "ret"),
        ("msg", "P", "DB", "save evidenceSnapshot", "sync"),
        ("alt", "no evidence"),
        ("msg", "P", "DB", "markReportFailed, refundCreditsOnce", "sync"),
        ("msg", "P", "K", "done", "ret"),
        ("else", "evidence found"),
        ("msg", "P", "L", "cachedGenerate(prompt)", "sync"),
        ("msg", "L", "P", "markdown + gaps (or cache hit)", "ret"),
        ("msg", "P", "P", "check citations, grounding", "sync"),
        ("alt", "citations invalid or LLM error"),
        ("msg", "P", "K", "throw (BullMQ retries, then markReportFailed + refund)", "ret"),
        ("else", "valid"),
        ("msg", "P", "DB", "tx: reports status ready, replace report_papers", "sync"),
        ("opt", "cache hit"),
        ("msg", "P", "DB", "refundCreditsOnce", "sync"),
        ("end",),
        ("msg", "P", "DB", "insert rag_queries, rag_query_results", "sync"),
        ("msg", "P", "N", "create(report_ready)", "sync"),
        ("msg", "P", "G", "enqueueReportGapFanout (gaps queue)", "async"),
        ("end",),
        ("msg", "P", "K", "done", "ret"),
        ("end",),
    ],
}


def build(d):
    cells, nid = [], [10]

    def add(xml):
        cells.append(xml)

    def new():
        nid[0] += 1
        return f"c{nid[0]}"

    def esc(t):
        return html.escape(t).replace("\n", "&#xa;")

    col = {p[0]: LEFT + i * COLW + COLW // 2 for i, p in enumerate(d["parts"])}
    width = LEFT * 2 + COLW * len(d["parts"])
    add(f'<mxCell id="{new()}" value="{esc(d["title"])}" style="text;html=0;align=left;verticalAlign=middle;fontSize=16;fontStyle=1;fontFamily=Segoe UI;" vertex="1" parent="1"><mxGeometry x="{LEFT}" y="10" width="{width}" height="30" as="geometry"/></mxCell>')
    y = TOP + HEAD_H + 26
    frames, n, items = [], 0, []
    for st in d["steps"]:
        k = st[0]
        if k == "msg":
            _, a, b, text, kind = st
            n += 1
            items.append(("msg", y, a, b, f"{n}. {text}", kind))
            y += ROW + (14 if a == b else 0)
        elif k in ("alt", "opt"):
            frames.append({"kind": k, "label": st[1], "top": y - 16, "els": [], "cols": set(), "depth": len(frames)})
            y += 32
        elif k == "else":
            frames[-1]["els"].append((y - 26, st[1]))
            y += 18
        elif k == "end":
            f = frames.pop()
            f["bottom"] = y - 22
            items.append(("frame", f))
            for g in frames:
                g["cols"] |= f["cols"]
            y += 14
        elif k == "note":
            items.append(("note", y, st[1], st[2]))
            y += ROW
        for g in frames:
            if k == "msg":
                g["cols"] |= {st[1], st[2]}
    bottom = y + 10
    for pid, label, kind in d["parts"]:
        x = col[pid]
        add(f'<mxCell id="{new()}" value="" style="endArrow=none;dashed=1;strokeColor=#9DB3CC;" edge="1" parent="1"><mxGeometry relative="1" as="geometry"><mxPoint x="{x}" y="{TOP + HEAD_H}" as="sourcePoint"/><mxPoint x="{x}" y="{bottom}" as="targetPoint"/></mxGeometry></mxCell>')
        shape = "shape=cylinder3;boundedLbl=1;size=8;" if kind == "db" else "rounded=1;"
        add(f'<mxCell id="{new()}" value="{esc(label)}" style="{shape}whiteSpace=wrap;html=0;fillColor={FILL[kind]};strokeColor=#2F6DB5;fontFamily=Segoe UI;fontSize=12;" vertex="1" parent="1"><mxGeometry x="{x - 68}" y="{TOP}" width="136" height="{HEAD_H}" as="geometry"/></mxCell>')
    for it in items:
        if it[0] != "frame":
            continue
        f = it[1]
        xs = [col[c] for c in f["cols"]] or [LEFT]
        pad = 14 + 8 * (2 - min(f["depth"], 2))
        x0, x1 = min(xs) - 70 - pad + 8 * f["depth"], max(xs) + 70 + pad - 8 * f["depth"]
        x0 = max(x0, 4)
        add(f'<mxCell id="{new()}" value="" style="rounded=0;fillColor=none;strokeColor=#7F93A8;" vertex="1" parent="1"><mxGeometry x="{x0}" y="{f["top"]}" width="{x1 - x0}" height="{f["bottom"] - f["top"]}" as="geometry"/></mxCell>')
        add(f'<mxCell id="{new()}" value="{f["kind"]}" style="shape=card;size=8;direction=south;flipV=1;fillColor=#DCE8F6;strokeColor=#7F93A8;fontStyle=1;fontSize=11;fontFamily=Segoe UI;" vertex="1" parent="1"><mxGeometry x="{x0}" y="{f["top"]}" width="40" height="18" as="geometry"/></mxCell>')
        add(f'<mxCell id="{new()}" value="[{esc(f["label"])}]" style="text;align=left;verticalAlign=middle;fontSize=11;fontStyle=1;fontFamily=Segoe UI;fontColor=#33475B;" vertex="1" parent="1"><mxGeometry x="{x0 + 46}" y="{f["top"]}" width="320" height="18" as="geometry"/></mxCell>')
        for ey, lab in f["els"]:
            add(f'<mxCell id="{new()}" value="" style="endArrow=none;dashed=1;strokeColor=#7F93A8;" edge="1" parent="1"><mxGeometry relative="1" as="geometry"><mxPoint x="{x0}" y="{ey + 4}" as="sourcePoint"/><mxPoint x="{x1}" y="{ey + 4}" as="targetPoint"/></mxGeometry></mxCell>')
            add(f'<mxCell id="{new()}" value="[{esc(lab)}]" style="text;align=left;verticalAlign=middle;fontSize=11;fontStyle=1;fontFamily=Segoe UI;fontColor=#33475B;" vertex="1" parent="1"><mxGeometry x="{x0 + 6}" y="{ey + 5}" width="320" height="18" as="geometry"/></mxCell>')
    for it in items:
        if it[0] == "msg":
            _, my, a, b, text, kind = it
            xa, xb = col[a], col[b]
            dash = "dashed=1;" if kind == "ret" else ""
            arrow = "endArrow=open;endFill=0;" if kind in ("async", "ret") else "endArrow=block;endFill=1;"
            if a == b:
                add(f'<mxCell id="{new()}" value="" style="{arrow}strokeColor=#4A5A6A;rounded=0;" edge="1" parent="1"><mxGeometry relative="1" as="geometry"><mxPoint x="{xa}" y="{my}" as="sourcePoint"/><mxPoint x="{xa}" y="{my + 16}" as="targetPoint"/><Array as="points"><mxPoint x="{xa + 34}" y="{my}"/><mxPoint x="{xa + 34}" y="{my + 16}"/></Array></mxGeometry></mxCell>')
                add(f'<mxCell id="{new()}" value="{esc(text)}" style="text;align=left;verticalAlign=bottom;fontSize=11;fontFamily=Segoe UI;" vertex="1" parent="1"><mxGeometry x="{xa + 40}" y="{my - 14}" width="260" height="18" as="geometry"/></mxCell>')
                continue
            add(f'<mxCell id="{new()}" value="" style="{dash}{arrow}strokeColor=#4A5A6A;" edge="1" parent="1"><mxGeometry relative="1" as="geometry"><mxPoint x="{xa}" y="{my}" as="sourcePoint"/><mxPoint x="{xb}" y="{my}" as="targetPoint"/></mxGeometry></mxCell>')
            lx = min(xa, xb) + 6
            wlab = max(abs(xb - xa) - 8, 300)
            add(f'<mxCell id="{new()}" value="{esc(text)}" style="text;align=left;verticalAlign=bottom;fontSize=11;fontFamily=Segoe UI;" vertex="1" parent="1"><mxGeometry x="{lx}" y="{my - 18}" width="{wlab}" height="17" as="geometry"/></mxCell>')
        elif it[0] == "note":
            _, ny, over, text = it
            add(f'<mxCell id="{new()}" value="{esc(text)}" style="shape=note;size=8;fillColor=#FFF9E5;strokeColor=#E0B200;fontSize=11;fontFamily=Segoe UI;" vertex="1" parent="1"><mxGeometry x="{col[over] - 80}" y="{ny - 14}" width="160" height="26" as="geometry"/></mxCell>')
    h = bottom + 20
    body = "".join(cells)
    return (f'<mxfile host="app.diagrams.net"><diagram id="p0" name="seq"><mxGraphModel dx="1200" dy="800" grid="0" page="1" pageWidth="{width}" pageHeight="{h}" background="#FFFFFF"><root>'
            f'<mxCell id="0"/><mxCell id="1" parent="0"/>{body}</root></mxGraphModel></diagram></mxfile>')


if __name__ == "__main__":
    open(sys.argv[1], "w", encoding="utf8").write(build(DIAGRAM))
    print("wrote", sys.argv[1])
