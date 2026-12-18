"""Convert the generated SVG diagrams into editable draw.io files.

Every SVG primitive becomes a draw.io cell with the same geometry: rect -> rectangle (rounded when rx > 0),
circle / ellipse -> ellipse, 4-point polygon -> rhombus, text -> text cell, line / polyline / path -> connector line
with waypoints. A small triangle that sits on the end of a line becomes that line's arrow head (filled = block,
white = open triangle, as in UML generalisation). Usage: python svg2drawio.py <in.svg> [<out.drawio>]"""
import math, os, re, sys
import xml.etree.ElementTree as ET
from xml.sax.saxutils import escape

NS = "{http://www.w3.org/2000/svg}"


def num(v, d=0.0):
    try:
        return float(re.findall(r"-?\d*\.?\d+(?:e-?\d+)?", str(v))[0])
    except (IndexError, TypeError):
        return d


def style_of(el, inherited):
    st = dict(inherited)
    for k in ("fill", "stroke", "stroke-width", "stroke-dasharray", "font-size", "font-weight", "font-style", "font-family", "text-anchor", "opacity"):
        if el.get(k) is not None:
            st[k] = el.get(k)
    for kv in (el.get("style") or "").split(";"):
        if ":" in kv:
            k, v = kv.split(":", 1)
            st[k.strip()] = v.strip()
    return st


def transform_of(el, base):
    tx, ty, sx, sy = base
    t = el.get("transform") or ""
    m = re.search(r"translate\(\s*(-?[\d.]+)[ ,]*(-?[\d.]*)\s*\)", t)
    if m:
        tx, ty = tx + sx * float(m.group(1)), ty + sy * float(m.group(2) or 0)
    m = re.search(r"scale\(\s*(-?[\d.]+)[ ,]*(-?[\d.]*)\s*\)", t)
    if m:
        a = float(m.group(1))
        sx, sy = sx * a, sy * float(m.group(2) or a)
    return tx, ty, sx, sy


def color(v, default="none"):
    if v is None:
        return default
    v = v.strip()
    if v in ("none", "transparent"):
        return "none"
    if re.fullmatch(r"#[0-9a-fA-F]{3}", v):
        v = "#" + "".join(c * 2 for c in v[1:])
    named = {"white": "#FFFFFF", "black": "#000000", "red": "#FF0000", "gray": "#808080", "grey": "#808080"}
    return named.get(v.lower(), v)


def path_points(d):
    toks = re.findall(r"[MLHVCSQTAZmlhvcsqtaz]|-?\d*\.?\d+(?:e-?\d+)?", d)
    pts, cur, start, cmd, i = [], (0.0, 0.0), (0.0, 0.0), "M", 0
    while i < len(toks):
        t = toks[i]
        if re.match(r"[A-Za-z]", t):
            cmd = t
            i += 1
            if cmd in "Zz":
                pts.append(start)
                cur = start
            continue
        rel, c = cmd.islower(), cmd.upper()
        n = {"M": 2, "L": 2, "T": 2, "H": 1, "V": 1, "C": 6, "S": 4, "Q": 4, "A": 7}.get(c, 2)
        v = [float(x) for x in toks[i:i + n]]
        i += n
        if c == "H":
            x, y = (cur[0] + v[0] if rel else v[0]), cur[1]
        elif c == "V":
            x, y = cur[0], (cur[1] + v[0] if rel else v[0])
        else:
            x, y = v[-2], v[-1]
            if rel:
                x, y = cur[0] + x, cur[1] + y
        cur = (x, y)
        if c == "M":
            start = cur
            cmd = "l" if rel else "L"
        pts.append(cur)
    return pts


class Doc:
    def __init__(self, w, h):
        self.w, self.h = w, h
        self.cells = []
        self.n = 1

    def nid(self):
        self.n += 1
        return f"c{self.n}"


def tri_area(p):
    (x1, y1), (x2, y2), (x3, y3) = p
    return abs((x2 - x1) * (y3 - y1) - (x3 - x1) * (y2 - y1)) / 2


def convert(svg_path):
    root = ET.parse(svg_path).getroot()
    vb = [num(x) for x in (root.get("viewBox") or "").replace(",", " ").split()]
    W = vb[2] if len(vb) == 4 else num(root.get("width"), 1000)
    H = vb[3] if len(vb) == 4 else num(root.get("height"), 1000)
    root_style = style_of(root, {"font-family": "Arial", "font-size": "16", "fill": "black"})
    shapes, lines, tris, texts = [], [], [], []

    def walk(el, st, tf):
        tag = el.tag.replace(NS, "")
        if tag in ("defs", "marker", "title", "desc", "style", "metadata"):
            return
        st = style_of(el, st)
        tf = transform_of(el, tf)
        tx, ty, sx, sy = tf
        P = lambda x, y: (tx + sx * x, ty + sy * y)
        order = len(shapes) + len(lines) + len(texts)
        if tag == "rect":
            x, y = P(num(el.get("x")), num(el.get("y")))
            w, h = num(el.get("width")) * sx, num(el.get("height")) * sy
            if w >= W - 1 and h >= H - 1 and x <= 0.5 and y <= 0.5:
                pass  # page background
            else:
                shapes.append(("rect", order, x, y, w, h, num(el.get("rx")) * sx, st))
        elif tag in ("circle", "ellipse"):
            cx, cy = P(num(el.get("cx")), num(el.get("cy")))
            rx = num(el.get("r") or el.get("rx")) * sx
            ry = num(el.get("r") or el.get("ry")) * sy
            shapes.append(("ellipse", order, cx - rx, cy - ry, 2 * rx, 2 * ry, 0, st))
        elif tag == "polygon":
            v = [num(x) for x in re.findall(r"-?\d*\.?\d+", el.get("points", ""))]
            pts = [P(a, b) for a, b in zip(v[0::2], v[1::2])]
            if len(pts) == 3 and tri_area(pts) < 450:
                tris.append((pts, st, order))
            else:
                shapes.append(("poly", order, pts, st))
        elif tag in ("line", "polyline", "path"):
            if tag == "line":
                pts = [P(num(el.get("x1")), num(el.get("y1"))), P(num(el.get("x2")), num(el.get("y2")))]
            elif tag == "polyline":
                v = [num(x) for x in re.findall(r"-?\d*\.?\d+", el.get("points", ""))]
                pts = [P(a, b) for a, b in zip(v[0::2], v[1::2])]
            else:
                if color(st.get("fill"), "black") not in ("none",) and not re.search(r"[Zz]", el.get("d", "")) and color(st.get("stroke")) == "none":
                    return
                pts = [P(a, b) for a, b in path_points(el.get("d", ""))]
                closed = bool(re.search(r"[Zz]\s*$", el.get("d", "").strip()))
                if closed and len(pts) == 4 and tri_area(pts[:3]) < 450:
                    tris.append((pts[:3], st, order))
                    return
            if len(pts) >= 2:
                lines.append({"pts": pts, "st": st, "order": order, "end": el.get("marker-end"), "start": el.get("marker-start"), "head": [None, None]})
        elif tag == "text":
            content = "".join(el.itertext()).strip()
            if content:
                x, y = P(num(el.get("x")), num(el.get("y")))
                texts.append((order, x, y, content, st))
        for ch in el:
            walk(ch, st, tf)

    walk(root, root_style, (0.0, 0.0, 1.0, 1.0))

    # attach small triangles to the nearest line end as arrow heads
    for pts, st, order in tris:
        best = None
        for ln in lines:
            for end, (px, py) in ((0, ln["pts"][0]), (1, ln["pts"][-1])):
                d = min(math.hypot(px - qx, py - qy) for qx, qy in pts)
                cx, cy = sum(p[0] for p in pts) / 3, sum(p[1] for p in pts) / 3
                dc = math.hypot(px - cx, py - cy)
                if d < 22 and (best is None or dc < best[0]):
                    best = (dc, ln, end)
        if best:
            _, ln, end = best
            filled = color(st.get("fill"), "black") not in ("none", "#FFFFFF", "#ffffff", "#fff", "#FFF")
            if ln["head"][end] is None:
                # extend the line to the tip of the triangle so the arrow head lands where it was drawn
                tip = max(pts, key=lambda q: math.hypot(q[0] - ln["pts"][1 - end if len(ln["pts"]) == 2 else (-2 if end else 1)][0],
                                                          q[1] - ln["pts"][1 - end if len(ln["pts"]) == 2 else (-2 if end else 1)][1]))
                if end:
                    ln["pts"][-1] = tip
                else:
                    ln["pts"][0] = tip
                ln["head"][end] = "block" if filled else "open"
            continue
        shapes.append(("poly", order, pts, st))

    doc = Doc(W, H)
    items = []
    for s in shapes:
        items.append((s[1], "shape", s))
    for ln in lines:
        items.append((ln["order"], "line", ln))
    for t in texts:
        items.append((t[0], "text", t))
    items.sort(key=lambda x: x[0])
    for _, kind, it in items:
        if kind == "shape":
            doc.cells.append(shape_cell(doc, it))
        elif kind == "line":
            doc.cells.append(line_cell(doc, it))
        else:
            doc.cells.append(text_cell(doc, it))
    return doc


def common_style(st, fill_default="none"):
    f = color(st.get("fill"), fill_default)
    s = color(st.get("stroke"), "none")
    sw = num(st.get("stroke-width"), 1)
    out = f"fillColor={f};strokeColor={s};strokeWidth={sw:g};"
    if st.get("stroke-dasharray") and st.get("stroke-dasharray") != "none":
        out += "dashed=1;dashPattern=" + " ".join(str(int(num(x))) for x in re.findall(r"[\d.]+", st["stroke-dasharray"])[:2]) + ";"
    if st.get("opacity"):
        out += f"opacity={int(num(st['opacity']) * 100)};"
    return out


def shape_cell(doc, s):
    cid = doc.nid()
    if s[0] in ("rect", "ellipse"):
        kind, _, x, y, w, h, rx, st = s
        base = "ellipse;" if kind == "ellipse" else ("rounded=1;absoluteArcSize=1;arcSize=%d;" % max(1, round(rx * 2)) if rx > 0 else "rounded=0;")
        style = base + "whiteSpace=wrap;html=1;" + common_style(st, "#000000")
        return (f'<mxCell id="{cid}" value="" style="{style}" vertex="1" parent="1">'
                f'<mxGeometry x="{x:.1f}" y="{y:.1f}" width="{w:.1f}" height="{h:.1f}" as="geometry"/></mxCell>')
    _, _, pts, st = s
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    x0, y0, x1, y1 = min(xs), min(ys), max(xs), max(ys)
    if len(pts) == 4 and abs((pts[0][0] + pts[2][0]) / 2 - (pts[1][0] + pts[3][0]) / 2) < 1.5 and abs((pts[0][1] + pts[2][1]) / 2 - (pts[1][1] + pts[3][1]) / 2) < 1.5 \
            and not any(abs(p[0] - x0) < 0.5 and abs(p[1] - y0) < 0.5 for p in pts):
        style = "rhombus;whiteSpace=wrap;html=1;" + common_style(st, "#000000")
        return (f'<mxCell id="{cid}" value="" style="{style}" vertex="1" parent="1">'
                f'<mxGeometry x="{x0:.1f}" y="{y0:.1f}" width="{x1-x0:.1f}" height="{y1-y0:.1f}" as="geometry"/></mxCell>')
    # any other polygon: a closed outline drawn as a connector through its corners
    return line_cell(doc, {"pts": pts + [pts[0]], "st": dict(st, fill="none"), "end": None, "start": None, "head": [None, None]}, cid)


def line_cell(doc, ln, cid=None):
    cid = cid or doc.nid()
    st, pts = ln["st"], ln["pts"]
    stroke = color(st.get("stroke"), "none")
    if stroke == "none":
        stroke = color(st.get("fill"), "#000000")
    sw = num(st.get("stroke-width"), 1)
    end = ln["head"][1] or ("block" if ln.get("end") else None)
    start = ln["head"][0] or ("block" if ln.get("start") else None)
    style = f"endArrow={'block' if end else 'none'};startArrow={'block' if start else 'none'};"
    style += f"endFill={0 if end == 'open' else 1};startFill={0 if start == 'open' else 1};endSize=12;startSize=12;"
    style += f"html=1;rounded=0;strokeColor={stroke};strokeWidth={sw:g};"
    if st.get("stroke-dasharray") and st.get("stroke-dasharray") != "none":
        style += "dashed=1;"
    mid = "".join(f'<mxPoint x="{x:.1f}" y="{y:.1f}"/>' for x, y in pts[1:-1])
    arr = f'<Array as="points">{mid}</Array>' if mid else ""
    return (f'<mxCell id="{cid}" value="" style="{style}" edge="1" parent="1"><mxGeometry relative="1" as="geometry">'
            f'<mxPoint x="{pts[0][0]:.1f}" y="{pts[0][1]:.1f}" as="sourcePoint"/><mxPoint x="{pts[-1][0]:.1f}" y="{pts[-1][1]:.1f}" as="targetPoint"/>'
            f'{arr}</mxGeometry></mxCell>')


def text_cell(doc, t):
    _, x, y, content, st = t
    cid = doc.nid()
    size = num(st.get("font-size"), 16)
    fam = (st.get("font-family") or "Arial").split(",")[0].strip().strip("'\"")
    bold = st.get("font-weight") in ("bold", "700", "600", "800", "900")
    italic = st.get("font-style") == "italic"
    w = max(10.0, len(content) * size * (0.6 if bold else 0.55)) + 6
    h = size * 1.35
    anchor = st.get("text-anchor", "start")
    if anchor == "middle":
        x0, align = x - w / 2, "center"
    elif anchor == "end":
        x0, align = x - w, "right"
    else:
        x0, align = x - 3, "left"
    y0 = y - size * 1.02
    fc = color(st.get("fill"), "#000000")
    style = (f"text;html=1;align={align};verticalAlign=middle;whiteSpace=nowrap;spacing=0;fontSize={size:g};fontFamily={escape(fam)};"
             f"fontColor={fc if fc != 'none' else '#000000'};fontStyle={(1 if bold else 0) + (2 if italic else 0)};strokeColor=none;fillColor=none;")
    return (f'<mxCell id="{cid}" value="{escape(content, {chr(34): "&quot;"})}" style="{style}" vertex="1" parent="1">'
            f'<mxGeometry x="{x0:.1f}" y="{y0:.1f}" width="{w:.1f}" height="{h:.1f}" as="geometry"/></mxCell>')


def write(doc, out, name):
    xml = (f'<mxfile host="app.diagrams.net"><diagram name="{escape(name)}" id="d1"><mxGraphModel dx="1600" dy="1000" grid="0" gridSize="10" '
           f'guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="{int(doc.w)}" pageHeight="{int(doc.h)}" '
           f'background="#FFFFFF" math="0" shadow="0"><root><mxCell id="0"/><mxCell id="1" parent="0"/>' + "".join(doc.cells) +
           "</root></mxGraphModel></diagram></mxfile>")
    open(out, "w", encoding="utf8").write(xml)


if __name__ == "__main__":
    src = sys.argv[1]
    out = sys.argv[2] if len(sys.argv) > 2 else os.path.splitext(src)[0] + ".drawio"
    d = convert(src)
    write(d, out, os.path.splitext(os.path.basename(src))[0])
    print(os.path.basename(out), len(d.cells), "cells")
