"""Crow's foot ERDs for LumiGap, as in the SEP490 Report 4 sample.
Inputs: OVERALL_LOGICAL_ERD.drawio (domains and entity positions), ENTITY_DICTIONARY.md (relationships, FK evidence,
attributes chosen for the diagram), schema.json (columns, types, NOT NULL, PK/FK/UNIQUE/CHECK measured from PostgreSQL 16
after `prisma migrate deploy` of main a81873c5), tables.json (entity -> table).
Output: LumiGap_ERD_Conceptual_CrowsFoot.drawio (overall + 8 domain pages), LumiGap_ERD_Logical_CrowsFoot.drawio (8 domain pages)."""
import collections
import html
import json
import math
import os
import re
import sys
import xml.dom.minidom as md
from xml.sax.saxutils import quoteattr

HERE = os.path.dirname(os.path.abspath(__file__))
CHEN, DICT, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
os.makedirs(OUT, exist_ok=True)
SCHEMA = json.load(open(os.path.join(HERE, "schema.json")))
TABLE = json.load(open(os.path.join(HERE, "tables.json")))
BASELINE = "main a81873c5 (202 migrations), measured on PostgreSQL 16 after prisma migrate deploy, 05/12/2026"
FONT = "Helvetica"

# ---------------------------------------------------------------- domains and Chen positions
doc = md.parse(CHEN)
CELLS = {c.getAttribute("id"): c for c in doc.getElementsByTagName("mxCell")}


def geo(c):
    g = c.getElementsByTagName("mxGeometry")[0]
    return [float(g.getAttribute(k) or 0) for k in ("x", "y", "width", "height")]


def plain(v):
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", html.unescape(v))).strip()


ZONES = {i[5:]: (plain(c.getAttribute("value")), c.getAttribute("style"), geo(c)) for i, c in CELLS.items() if i.startswith("zone_")}


def zone_of(g):
    cx, cy = g[0] + g[2] / 2, g[1] + g[3] / 2
    for z, (_, _, (x, y, w, h)) in ZONES.items():
        if x <= cx <= x + w and y <= cy <= y + h:
            return z
    raise ValueError(g)


CHENPOS = {i[2:]: geo(c) for i, c in CELLS.items() if re.fullmatch(r"E_\w+", i)}
DOMAIN = {e: zone_of(g) for e, g in CHENPOS.items()}
JOIN_DOMAIN = {"ReportPaper": "analysis", "GapAnalysisPaper": "analysis", "ResearchGapPaper": "analysis",
               "ProjectMember": "project", "ProjectPaper": "project", "CommunityMembership": "community"}
ORDER = ["identity", "corpus", "analysis", "project", "review", "community", "credit", "ops"]
assert len(DOMAIN) == 41

# ---------------------------------------------------------------- dictionary
D = open(DICT, encoding="utf8").read()
RELS = []
for line in D.split("## Relationship list")[1].split("\n## ")[0].splitlines():
    m = re.match(r"\| (\d+) \| ([^|]+?) \| (1:1|1:N|N:M) \| (\w+) \((1|N|M), (partial|total)\) - (\w+) \((1|N|M), (partial|total)\) \| ([^|]*) \|", line)
    if m:
        RELS.append(dict(no=int(m.group(1)), name=m.group(2).replace(" (identifying)", ""), card=m.group(3),
                         a=m.group(4), ca=m.group(5), pa=m.group(6), b=m.group(7), cb=m.group(8), pb=m.group(9),
                         ev=re.findall(r"`([^`]+)`", m.group(10))[0] if "`" in m.group(10) else m.group(10)))
assert len(RELS) == 75, len(RELS)
JOINS = {}
for t, n, rest in re.findall(r"^\| `(\w+)` \((\w+)\) \| ([^|]+)\|", D, re.M):
    JOINS[n] = t
ATTRS = collections.defaultdict(list)
for block in re.split(r"\n### ", D)[1:]:
    name = block.split("\n")[0].strip()
    for key in ("Attributes on the diagram", "Other important attributes"):
        m = re.search(r"- \*\*" + key + r":\*\* (.+)", block)
        if m:
            ATTRS[name] += re.findall(r"`(\w+)`", m.group(1))
for line in D.split("## Join tables drawn as N:M relationships")[1].split("\n## ")[0].splitlines():
    m = re.match(r"\| `\w+` \((\w+)\) \| [^|]+\| ([^|]+) \|", line)
    if m:
        ATTRS[m.group(1)] += [x.strip() for x in m.group(2).split(",")]

# ---------------------------------------------------------------- schema
COLS = collections.defaultdict(list)
for c in SCHEMA["columns"]:
    COLS[c["t"]].append(c)
CONS = collections.defaultdict(list)
for c in SCHEMA["cons"]:
    CONS[c["t"]].append(c)
UIDX = collections.defaultdict(list)
for u in SCHEMA["uidx"] or []:
    UIDX[u["t"]].append(u)


def snake(name):
    return re.sub(r"(?<=[a-z0-9])([A-Z])", r"_\1", name).lower()


def colname(table, field):
    names = {c["col"] for c in COLS[table]}
    for cand in (field, snake(field)):
        if cand in names:
            return cand
    return None


def short_type(t):
    t = t.replace("character varying", "varchar").replace("timestamp(6) with time zone", "timestamptz")
    t = t.replace("timestamp with time zone", "timestamptz").replace("timestamp(3) without time zone", "timestamp(3)")
    t = t.replace("double precision", "float8").replace('"', "")
    return t


def pk_cols(table):
    for c in CONS[table]:
        if c["type"] == "p":
            return c["cols"]
    return []


def fk_for(child_table, parent_table, field):
    col = colname(child_table, field)
    for c in CONS[child_table]:
        if c["type"] == "f" and c["ref"] == parent_table and c["cols"] == [col]:
            return col
    raise KeyError((child_table, parent_table, field))


def single_unique(table):
    out = set()
    for c in CONS[table]:
        if c["type"] == "u" and len(c["cols"]) == 1:
            out.add(c["cols"][0])
    for u in UIDX[table]:
        if not u["pred"] and u["cols"] and len(u["cols"]) == 1 and u["cols"][0] in u["def"].split("USING")[-1]:
            out.add(u["cols"][0])
    return out


def clean_sql(s):
    s = re.sub(r"::(character varying|timestamp with time zone|timestamp without time zone|double precision|[a-z_]+)(\[\])?", "", s)
    s = re.sub(r"= ANY \(\(?ARRAY\[([^\]]*)\]\)?\)", r"IN (\1)", s)
    s = re.sub(r"<> ALL \(\(?ARRAY\[([^\]]*)\]\)?\)", r"NOT IN (\1)", s)
    s = s.replace("'", "")
    for _ in range(8):
        s = re.sub(r"(?<![\w])\((\w+)\)", r"\1", s)
        s = re.sub(r"(?<![\w])\(\(([^()]*)\)\)", r"(\1)", s)
    return s.strip()


def constraints(table, shown):
    """Readable CHECK and UNIQUE lines whose columns are all shown; plus the number left out."""
    names = {c["col"] for c in COLS[table]}
    lines, hidden = [], 0
    for c in CONS[table]:
        if c["type"] == "c":
            used = {w for w in re.findall(r"[a-z_][a-z0-9_]*", c["def"]) if w in names}
            if used and used <= shown:
                body = clean_sql(c["def"])
                body = re.sub(r"^CHECK \((.*)\)$", r"\1", body)
                lines.append("CHECK " + body)
            else:
                hidden += 1
        elif c["type"] == "u" and len(c["cols"]) > 1:
            if set(c["cols"]) <= shown:
                lines.append("UNIQUE (" + ", ".join(c["cols"]) + ")")
            else:
                hidden += 1
    for u in UIDX[table]:
        if not u["pred"] and u["cols"] and len(u["cols"]) == 1 and u["cols"][0] in single_unique(table):
            continue
        keys = re.search(r"USING \w+ \((.*?)\)(?: WHERE|$)", u["def"]).group(1)
        used = {w for w in re.findall(r"[a-z_][a-z0-9_]*", keys + " " + (u["pred"] or "")) if w in names}
        if used and used <= shown:
            lines.append("UNIQUE (" + clean_sql(keys) + ")" + (" WHERE " + clean_sql(u["pred"]) if u["pred"] else ""))
        else:
            hidden += 1
    return lines, hidden


# ---------------------------------------------------------------- relationship -> FK edges (logical)
def logical_edges():
    edges = []   # (rel, parent_entity, child_entity, fk column, child table)
    for r in RELS:
        if r["card"] == "N:M":
            join = r["ev"].split(".")[0]
            for side in ("a", "b"):
                ent = r[side]
                f = [x for x in re.findall(r"(\w+)\.(\w+)", r["ev"]) if x[0] == join]
                col = None
                for _, field in f:
                    try:
                        col = fk_for(TABLE[join], TABLE[ent], field)
                        break
                    except KeyError:
                        continue
                if col is None:
                    raise KeyError((r["no"], ent))
                edges.append((r, ent, join, col))
        else:
            m = re.match(r"(\w+)\.(\w+)", r["ev"])
            child, field = m.group(1), m.group(2)
            parent = r["b"] if child == r["a"] else r["a"]
            if r["a"] == r["b"]:
                parent = child
            edges.append((r, parent, child, fk_for(TABLE[child], TABLE[parent], field)))
    return edges


LEDGES = logical_edges()


def shown_columns(ent):
    t = TABLE[ent]
    pk = pk_cols(t)
    keep = set(pk)
    for r, parent, child, col in LEDGES:
        if child == ent:
            keep.add(col)
    for a in ATTRS.get(ent, []):
        c = colname(t, a)
        if c:
            keep.add(c)
    if colname(t, "status"):
        keep.add("status")
    keep |= single_unique(t)
    cols = [c for c in COLS[t] if c["col"] in keep]
    cols.sort(key=lambda c: (c["col"] not in pk, c["n"]))
    return cols


MISSING_ATTR = sorted({(e, a) for e, lst in ATTRS.items() for a in lst if e in TABLE and not colname(TABLE[e], a)})

# ---------------------------------------------------------------- draw.io helpers
ER = {"one": "ERmandOne", "zero_one": "ERzeroToOne", "many": "ERzeroToMany", "one_many": "ERoneToMany"}
TEXT_W = 6.6


def cell(cid, value, style, x, y, w, h, parent="1"):
    return (f'<mxCell id={quoteattr(cid)} value={quoteattr(value)} style={quoteattr(style)} vertex="1" parent={quoteattr(parent)}>'
            f'<mxGeometry x="{x:.1f}" y="{y:.1f}" width="{w:.1f}" height="{h:.1f}" as="geometry"/></mxCell>')


def edge(eid, src, dst, start, end, label, ex=None, nx_=None, points=(), dashed=False):
    st = (f"edgeStyle=none;html=1;rounded=0;startArrow={start};endArrow={end};startFill=0;endFill=0;startSize=12;endSize=12;"
          f"strokeColor=#4D4D4D;strokeWidth=1.3;fontFamily={FONT};fontSize=11;fontColor=#333333;labelBackgroundColor=#FFFFFF;")
    if dashed:
        st += "dashed=1;"
    if ex is not None:
        st += f"exitX={ex[0]};exitY={ex[1]};exitDx=0;exitDy=0;"
    if nx_ is not None:
        st += f"entryX={nx_[0]};entryY={nx_[1]};entryDx=0;entryDy=0;"
    pts = "".join(f'<mxPoint x="{px:.1f}" y="{py:.1f}"/>' for px, py in points)
    arr = f'<Array as="points">{pts}</Array>' if pts else ""
    return (f'<mxCell id={quoteattr(eid)} value={quoteattr(label)} style={quoteattr(st)} edge="1" parent="1" source={quoteattr(src)} target={quoteattr(dst)}>'
            f'<mxGeometry relative="1" as="geometry">{arr}</mxGeometry></mxCell>')


ENT_FILL = "fillColor=#DAE8FC;strokeColor=#6C8EBF;"
EXT_FILL = "fillColor=#F5F5F5;strokeColor=#9E9E9E;dashed=1;fontColor=#616161;"
JOIN_FILL = "fillColor=#E1D5E7;strokeColor=#9673A6;"


class Node:
    def __init__(self, nid, w, h):
        self.id, self.w, self.h, self.x, self.y = nid, w, h, 0.0, 0.0

    @property
    def cx(self):
        return self.x + self.w / 2

    @property
    def cy(self):
        return self.y + self.h / 2


def wrap_lines(text, width_px):
    per = max(int(width_px / TEXT_W), 10)
    out, cur = [], ""
    for word in text.split(" "):
        if len(cur) + len(word) + 1 > per and cur:
            out.append(cur); cur = word
        else:
            cur = (cur + " " + word).strip()
    if cur:
        out.append(cur)
    return out


def table_cells(nid, ent, external, x, y, measure=False, minw=0, minh=0):
    """Swimlane table for the logical ERD. Returns (cells, w, h)."""
    t = TABLE[ent]
    if external:
        rows = [(f"{c['col']} : {short_type(c['type'])} «PK»", "pk") for c in COLS[t] if c["col"] in pk_cols(t)]
        cons, hidden = [], 0
    else:
        cols = shown_columns(ent)
        pk = set(pk_cols(t))
        fks = {c["cols"][0] for c in CONS[t] if c["type"] == "f" and len(c["cols"]) == 1}
        uks = single_unique(t)
        rows = []
        for c in cols:
            tags = (["PK"] if c["col"] in pk else []) + (["FK"] if c["col"] in fks else []) + (["UNIQUE"] if c["col"] in uks and c["col"] not in pk else [])
            mark = "●" if c["nn"] else "○"
            rows.append((f"{mark} {c['col']} : {short_type(c['type'])}" + (" «" + "» «".join(tags) + "»" if tags else ""), "pk" if c["col"] in pk else "col"))
        cons, hidden = constraints(t, {c["col"] for c in cols})
        if hidden:
            cons.append(f"+{hidden} more constraint{'s' if hidden > 1 else ''} in the physical schema (2.3)")
    title = t + (f"  ({ZONES[DOMAIN.get(ent, JOIN_DOMAIN.get(ent))][0].split()[0]})" if external else "")
    w = max([len(title) * 7.6 + 30] + [len(r) * TEXT_W + 24 for r, _ in rows] + [220])
    w = max(min(w, 470), minw)
    cw = []
    for line in cons:
        cw.append(wrap_lines(line, w - 16))
    h = 30 + 21 * len(rows) + (8 if any(k == "pk" for _, k in rows) and any(k == "col" for _, k in rows) else 0) + sum(15 * len(l) + 6 for l in cw)
    h = max(h, minh)
    if measure:
        return None, w, h
    fill = EXT_FILL if external else (JOIN_FILL if ent in JOINS else ENT_FILL)
    out = [cell(nid, title, f"swimlane;fontStyle=1;childLayout=stackLayout;horizontal=1;startSize=30;horizontalStack=0;resizeParent=1;"
                f"resizeParentMax=0;resizeLast=0;collapsible=0;marginBottom=0;html=1;rounded=1;arcSize=4;swimlaneFillColor=#FFFFFF;"
                f"fontFamily={FONT};fontSize=13;{fill}strokeWidth=1.5;", x, y, w, h)]
    yy = 30
    seen_pk = False
    for k, (r, kind) in enumerate(rows):
        if kind == "col" and seen_pk:
            out.append(cell(f"{nid}_sep", "", "line;strokeWidth=1;fillColor=none;align=left;verticalAlign=middle;spacingTop=-1;spacingLeft=3;"
                            "spacingRight=3;rotatable=0;labelPosition=right;points=[];portConstraint=eastwest;strokeColor=#6C8EBF;", 0, yy, w, 8, nid))
            yy += 8
            seen_pk = False
        if kind == "pk":
            seen_pk = True
        st = (f"text;strokeColor=none;fillColor=none;align=left;verticalAlign=middle;spacingLeft=8;overflow=hidden;html=1;"
              f"fontFamily={FONT};fontSize=12;" + ("fontStyle=4;" if kind == "pk" else "") + ("fontColor=#616161;" if external else ""))
        out.append(cell(f"{nid}_r{k}", html.escape(r), st, 0, yy, w, 21, nid))
        yy += 21
    for k, lines in enumerate(cw):
        hh = 15 * len(lines) + 6
        out.append(cell(f"{nid}_c{k}", html.escape(" ".join(lines)),
                        f"text;html=1;whiteSpace=wrap;align=left;verticalAlign=middle;spacingLeft=8;spacingRight=6;fontFamily={FONT};"
                        f"fontSize=11;fontStyle=2;fontColor=#7F6000;fillColor=#FFF8DC;strokeColor=none;", 0, yy, w, hh, nid))
        yy += hh
    return out, w, h


def entity_cell(nid, ent, external, x, y, w=None, h=44):
    label = ent + (f"<br><font style=\"font-size:10px\">({ZONES[DOMAIN[ent]][0].split()[0]})</font>" if external else "")
    w = w or max(len(ent) * 8.2 + 34, 120)
    st = f"rounded=1;arcSize=10;whiteSpace=wrap;html=1;fontStyle=1;fontFamily={FONT};fontSize=13;strokeWidth=1.5;" + (EXT_FILL if external else ENT_FILL)
    return cell(nid, label, st, x, y, w, h), w, h


# ---------------------------------------------------------------- layered layout
def layered(nodes, links, max_row=6, gap_x=70, gap_y=120, top=230, left=60):
    """nodes: {id: Node}; links: [(parent, child)] -> sets x, y. Parents above children."""
    ids = list(nodes)
    succ = collections.defaultdict(set)
    for p, c in links:
        if p != c:
            succ[p].add(c)
    # break cycles with a DFS
    state, back = {}, set()

    def dfs(u):
        state[u] = 1
        for v in sorted(succ[u]):
            if state.get(v) == 1:
                back.add((u, v))
            elif v not in state:
                dfs(v)
        state[u] = 2
    for u in sorted(ids, key=lambda i: -len(succ[i])):
        if u not in state:
            dfs(u)
    dag = [(p, c) for p, c in links if p != c and (p, c) not in back]
    preds = collections.defaultdict(set)
    for p, c in dag:
        preds[c].add(p)
    layer = {}

    def lay(v, seen=()):
        if v in layer:
            return layer[v]
        layer[v] = 0 if not preds[v] else 1 + max(lay(p) for p in preds[v])
        return layer[v]
    for v in ids:
        lay(v)
    # pull sinks with a single parent up next to it (shorter lines)
    rows = collections.defaultdict(list)
    for v in ids:
        rows[layer[v]].append(v)
    # split wide layers into several rows
    grid = []
    for L in sorted(rows):
        vs = sorted(rows[L])
        for k in range(0, len(vs), max_row):
            grid.append(vs[k:k + max_row])
    # barycenter ordering
    nbr = collections.defaultdict(set)
    for p, c in links:
        if p != c:
            nbr[p].add(c); nbr[c].add(p)
    pos = {}
    for r, vs in enumerate(grid):
        for i, v in enumerate(vs):
            pos[v] = (r, i)
    for _ in range(8):
        for r, vs in enumerate(grid):
            def bc(v):
                ns = [pos[n][1] / max(len(grid[pos[n][0]]) - 1, 1) for n in nbr[v] if pos[n][0] != r]
                return sum(ns) / len(ns) if ns else pos[v][1] / max(len(vs) - 1, 1)
            vs.sort(key=bc)
            for i, v in enumerate(vs):
                pos[v] = (r, i)
    widths = [sum(nodes[v].w for v in vs) + gap_x * (len(vs) - 1) for vs in grid]
    W = max(widths)
    y = top
    for vs, wr in zip(grid, widths):
        x = left + (W - wr) / 2
        hmax = max(nodes[v].h for v in vs)
        for v in vs:
            nodes[v].x, nodes[v].y = x, y + (hmax - nodes[v].h) / 2 if nodes[v].h < 80 else y
            x += nodes[v].w + gap_x
        y += hmax + gap_y
    return left + W + left, y



def banded(nodes, core, ext, links, gap_x=60, gap_y=150, top=230, left=60, per_row=7):
    """Core tables in the middle (layered among themselves); tables of other domains in bands above (tables the core
    references) and below (tables that reference the core), ordered by the x of the core tables they join."""
    sub = {e: nodes[e] for e in core}
    clinks = [(p, c) for p, c in links if p in sub and c in sub]
    Wc, Hc = layered(sub, clinks, max_row=3, gap_x=gap_x + 60, gap_y=gap_y - 20, top=0, left=0)
    nb = collections.defaultdict(list)
    up, down = [], []
    for p, c in links:
        if p in ext and c in sub:
            nb[p].append(sub[c].cx)
        if c in ext and p in sub:
            nb[c].append(sub[p].cx)
    ny = collections.defaultdict(list)
    for p, c in links:
        if p in ext and c in sub:
            ny[p].append(sub[c].cy)
        if c in ext and p in sub:
            ny[c].append(sub[p].cy)
    for e in ext:
        (up if (sum(ny[e]) / len(ny[e]) if ny[e] else 0) <= Hc / 2 else down).append(e)
    bary = {e: sum(nb[e]) / len(nb[e]) if nb[e] else Wc / 2 for e in ext}
    def rows_of(vs):
        vs = sorted(vs, key=lambda e: bary[e])
        n = max(1, math.ceil(len(vs) / per_row))
        return [vs[i::n] for i in range(n)]
    up_rows, down_rows = rows_of(up) if up else [], rows_of(down) if down else []
    def row_w(vs):
        return sum(nodes[v].w for v in vs) + gap_x * (len(vs) - 1)
    W = max([Wc] + [row_w(r) for r in up_rows + down_rows])
    off = (W - Wc) / 2
    def place_row(vs, y):
        xs, cur = [], 0
        for v in vs:
            want = off + bary[v] - nodes[v].w / 2
            x = max(want, cur)
            xs.append(x); cur = x + nodes[v].w + gap_x
        over = cur - gap_x - W
        if over > 0:
            xs = [x - over for x in xs]
            for i in range(len(xs) - 2, -1, -1):
                xs[i] = min(xs[i], xs[i + 1] - nodes[vs[i]].w - gap_x)
        shift = max(0, -min(xs)) if xs else 0
        for v, x in zip(vs, xs):
            nodes[v].x, nodes[v].y = left + x + shift, y
        return max(nodes[v].h for v in vs)
    y = top
    for r in up_rows[::-1]:
        y += place_row(r, y) + gap_y * 0.7
    if up_rows:
        y += gap_y * 0.3
    for e in core:
        nodes[e].x += left + off; nodes[e].y += y
    y += Hc + gap_y * 0.3 - (gap_y - 20)
    for r in down_rows:
        y += gap_y * 0.7
        y += place_row(r, y)
    return left + W + left, y + 60


def parallel_ports(links):
    """Spread parallel edges of the same pair over the box sides."""
    groups = collections.defaultdict(list)
    for k, (p, c) in enumerate(links):
        groups[frozenset((p, c))].append(k)
    ports = {}
    for key, ks in groups.items():
        if len(ks) > 1 and len(key) == 2:
            for j, k in enumerate(ks):
                f = (j + 1) / (len(ks) + 1)
                ports[k] = f
    return ports



def detour(nodes, a, b, pad=26):
    """Waypoints that take the straight line a->b around the boxes it would cross (one pass, up to 3 obstacles)."""
    pa, pb = nodes[a], nodes[b]
    p, q = (pa.cx, pa.cy), (pb.cx, pb.cy)
    hits = []
    for nid, n in nodes.items():
        if nid in (a, b):
            continue
        x0, y0, x1, y1 = n.x - 6, n.y - 6, n.x + n.w + 6, n.y + n.h + 6
        for t in range(1, 60):
            x, y = p[0] + (q[0] - p[0]) * t / 60, p[1] + (q[1] - p[1]) * t / 60
            if x0 < x < x1 and y0 < y < y1:
                hits.append((t, n)); break
    pts = []
    for t, n in sorted(hits, key=lambda h: h[0])[:3]:
        x = p[0] + (q[0] - p[0]) * t / 60
        side = n.x - pad if x < n.cx else n.x + n.w + pad
        down = q[1] >= p[1]
        ys = (n.y - pad, n.y + n.h + pad) if down else (n.y + n.h + pad, n.y - pad)
        pts += [(side, ys[0]), (side, ys[1])]
    return tuple(pts)


def page_xml(pid, name, cells, W, H):
    return (f'<diagram id={quoteattr(pid)} name={quoteattr(name)}><mxGraphModel dx="1600" dy="1000" grid="0" gridSize="10" guides="1" '
            f'tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="{int(W)}" pageHeight="{int(H)}" '
            f'background="#FFFFFF" math="0" shadow="0"><root><mxCell id="0"/><mxCell id="1" parent="0"/>' + "".join(cells) + "</root></mxGraphModel></diagram>")


def header(title, sub, legend, W):
    return [cell("hdr_t", title, f"text;html=1;align=left;verticalAlign=middle;fontSize=26;fontStyle=1;fontColor=#1B1B1B;fontFamily={FONT};", 60, 28, W - 120, 40),
            cell("hdr_s", sub, f"text;html=1;align=left;verticalAlign=top;whiteSpace=wrap;fontSize=14;fontColor=#444444;fontFamily={FONT};", 60, 74, max(W - 120, 900), 44),
            cell("hdr_l", legend, f"text;html=1;align=left;verticalAlign=top;whiteSpace=wrap;fontSize=13;fontColor=#444444;fontFamily={FONT};"
                 "fillColor=#FAFAFA;strokeColor=#D0D0D0;spacing=8;", 60, 126, max(W - 120, 900), 62)]


def ends_conceptual(r, near):
    """Crow's foot symbol at the end of entity `near` (a or b) of relationship r."""
    other = "b" if near == "a" else "a"
    many = r["c" + near] in ("N", "M")
    mand = r["p" + other] == "total"
    if many:
        return ER["one_many"] if mand else ER["many"]
    return ER["one"] if mand else ER["zero_one"]


# ---------------------------------------------------------------- conceptual pages
def conceptual_domain(dom):
    core = [e for e, z in DOMAIN.items() if z == dom]
    rels = [r for r in RELS if r["a"] in core or r["b"] in core]
    ext = sorted({x for r in rels for x in (r["a"], r["b"])} - set(core))
    nodes = {}
    for e in core + ext:
        _, w, h = entity_cell("x", e, e in ext, 0, 0)
        nodes[e] = Node(e, w, h if e in core else 50)
    ldeg = collections.Counter(x for r in rels for x in (r["a"], r["b"]))
    for e, n in nodes.items():
        if ldeg[e] >= 4:
            n.w, n.h = max(n.w, 150 + 14 * ldeg[e]), max(n.h, 44 + 9 * (ldeg[e] - 2))
    links = []
    for r in rels:
        one, many = (r["a"], r["b"]) if r["ca"] == "1" else (r["b"], r["a"])
        links.append((one, many))
    W, H = layered(nodes, links, max_row=6, gap_x=110, gap_y=170)
    W = max(W, 1500)
    cells = header(f"{ZONES[dom][0]} - ERD, conceptual level (crow's foot)",
                   f"{len(core)} business entities of this domain and {len(rels)} relationships; part of the overall conceptual ERD. "
                   f"Grey dashed entities belong to another domain. Source: Prisma schema and SQL migrations; relationships and participation from "
                   f"Entity Dictionary 1.4, re-checked on {BASELINE}.",
                   "Crow's foot: || exactly one, o| zero or one, |{ one or many, o{ zero or many, read from the entity at the other end. "
                   "No data types, keys or junction tables (business view). N:M relationships are drawn directly.", W)
    for e, n in nodes.items():
        c, _, _ = entity_cell("E_" + e, e, e in ext, n.x, n.y, n.w, n.h)
        cells.append(c)
    cells += conceptual_edges(rels, nodes, prefix="")
    return page_xml("C-" + dom, ZONES[dom][0], cells, W, H)


def conceptual_edges(rels, nodes, prefix):
    out = []
    links = [(r["a"], r["b"]) for r in rels]
    ports = parallel_ports(links)
    for k, r in enumerate(rels):
        a, b = r["a"], r["b"]
        lab = r["name"]
        if a == b:
            n = nodes[a]
            pts = ((n.x + n.w + 60, n.cy - 14), (n.x + n.w + 60, n.y - 40), (n.cx + 20, n.y - 40))
            out.append(edge(f"{prefix}R{r['no']}", "E_" + a, "E_" + a, ends_conceptual(r, "a"), ends_conceptual(r, "b"), lab,
                            ex=(1, 0.35), nx_=(0.6, 0), points=pts))
            continue
        ex = nx_ = None
        if k in ports:
            f = ports[k]
            pa, pb = nodes[a], nodes[b]
            if abs(pa.cy - pb.cy) > abs(pa.cx - pb.cx):
                ex, nx_ = (f, 1 if pa.cy < pb.cy else 0), (f, 0 if pa.cy < pb.cy else 1)
            else:
                ex, nx_ = (1 if pa.cx < pb.cx else 0, f), (0 if pa.cx < pb.cx else 1, f)
        pts = detour(nodes, a, b) if (ex is None and prefix != "ov") else ()
        out.append(edge(f"{prefix}R{r['no']}", "E_" + a, "E_" + b, ends_conceptual(r, "a"), ends_conceptual(r, "b"), lab, ex, nx_, points=pts))
    return out


def conceptual_overall():
    """Domains on a 3x3 grid (identity in the centre, others placed to shorten links between domains); entities on a
    slot grid inside each domain, placed by simulated annealing to minimise crossings, lines through boxes and length."""
    import itertools, random
    random.seed(7)
    SW, SH, COLS, PAD, GAP = 290, 112, 3, 34, 46
    ents = {d: [e for e, z in DOMAIN.items() if z == d] for d in ORDER}
    rows = max(math.ceil(len(v) / COLS) for v in ents.values()) + 1
    CW, CH = COLS * SW + 2 * PAD, rows * SH + 2 * PAD + 26
    pair = collections.Counter()
    for r in RELS:
        da, db = DOMAIN[r["a"]], DOMAIN[r["b"]]
        if da != db:
            pair[frozenset((da, db))] += 1
    cellsxy = [(i, j) for j in range(3) for i in range(3) if (i, j) != (1, 1)]
    others = [d for d in ORDER if d != "identity"]
    best = None
    for perm in itertools.permutations(cellsxy, len(others)):
        pos = dict(zip(others, perm)); pos["identity"] = (1, 1)
        cost = sum(k * (abs(pos[x][0] - pos[y][0]) + abs(pos[x][1] - pos[y][1]) + 0.4 * (pos[x][0] != pos[y][0] and pos[x][1] != pos[y][1]))
                   for p, k in pair.items() for x, y in [tuple(p)])
        if best is None or cost < best[0]:
            best = (cost, pos)
    DPOS = best[1]
    top = 210
    def origin(d):
        i, j = DPOS[d]
        return 60 + i * (CW + GAP), top + j * (CH + GAP)
    slots = {d: [(origin(d)[0] + PAD + c * SW + SW / 2, origin(d)[1] + PAD + 26 + r * SH + SH / 2) for r in range(rows) for c in range(COLS)] for d in ORDER}
    deg = collections.Counter(x for r in RELS for x in (r["a"], r["b"]))
    bw = {e: max(len(e) * 9.9 + 30, 120, 150 + 9 * deg[e] if deg[e] >= 5 else 0) for e in DOMAIN}
    bh = {e: 42 + (6 * (deg[e] - 3) if deg[e] >= 5 else 0) for e in DOMAIN}
    place = {}
    PIN = {"User": ("identity", 1 * COLS + 1)}
    for d in ORDER:
        free = [k for k in range(len(slots[d])) if (d, k) not in PIN.values()]
        for e in ents[d]:
            place[e] = PIN.get(e) or (d, free.pop(0))
    def xy(e):
        d, k = place[e]
        return slots[d][k]
    E = [(r["a"], r["b"]) for r in RELS if r["a"] != r["b"]]
    inc = collections.defaultdict(list)
    for n, (a, b) in enumerate(E):
        inc[a].append(n); inc[b].append(n)
    def ccw(p, q, r):
        return (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
    def cross(p1, p2, p3, p4):
        d1, d2, d3, d4 = ccw(p3, p4, p1), ccw(p3, p4, p2), ccw(p1, p2, p3), ccw(p1, p2, p4)
        return (d1 * d2 < 0) and (d3 * d4 < 0)
    def overlap(p1, p2, p3, p4):
        ux, uy = p2[0] - p1[0], p2[1] - p1[1]; L = math.hypot(ux, uy) or 1
        vx, vy = p4[0] - p3[0], p4[1] - p3[1]; M = math.hypot(vx, vy) or 1
        if abs(ux * vy - uy * vx) / (L * M) > 0.06 or abs(ccw(p1, p2, p3)) / L > 14:
            return False
        t3 = ((p3[0] - p1[0]) * ux + (p3[1] - p1[1]) * uy) / L
        t4 = ((p4[0] - p1[0]) * ux + (p4[1] - p1[1]) * uy) / L
        return max(min(t3, t4), 0) < min(max(t3, t4), L) - 20
    def seg_box(p, q, e):
        cx, cy = xy(e); w, h = bw[e] / 2 + 8, bh[e] / 2 + 8
        for t in (0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9):
            x, y = p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t
            if abs(x - cx) < w and abs(y - cy) < h:
                return 1
        return 0
    def box_box(e, f):
        (x1, y1), (x2, y2) = xy(e), xy(f)
        return abs(x1 - x2) < (bw[e] + bw[f]) / 2 + 14 and abs(y1 - y2) < (bh[e] + bh[f]) / 2 + 10
    def pair_cost(n, m):
        a, b = E[n]; x, y = E[m]
        if len({a, b, x, y}) == 4:
            return 600 if cross(xy(a), xy(b), xy(x), xy(y)) else 0
        if {a, b} != {x, y} and overlap(xy(a), xy(b), xy(x), xy(y)):
            return 900
        return 0
    def cost_of(moved):
        A = sorted({n for e in moved for n in inc[e]}); As = set(A)
        c = sum(math.hypot(xy(E[n][0])[0] - xy(E[n][1])[0], xy(E[n][0])[1] - xy(E[n][1])[1]) * 0.6 for n in A)
        for n in A:
            for m in range(len(E)):
                if m != n and (m not in As or m > n):
                    c += pair_cost(n, m)
        for n in range(len(E)):
            p, q = xy(E[n][0]), xy(E[n][1])
            for e in (DOMAIN if n in As else moved):
                if e not in E[n]:
                    c += 1500 * seg_box(p, q, e)
        seen = set()
        for e in moved:
            for f in ents[place[e][0]]:
                if f != e and frozenset((e, f)) not in seen:
                    seen.add(frozenset((e, f))); c += 20000 * box_box(e, f)
        return c
    best_place, best_cost = None, None
    for restart in range(3):
        random.seed(11 + restart)
        T = 500.0
        for it in range(25000):
            d = random.choice(ORDER)
            e = random.choice([x for x in ents[d] if x not in PIN])
            k = random.randrange(len(slots[d]))
            if (d, k) in PIN.values():
                continue
            other = next((x for x in ents[d] if place[x][1] == k), None)
            if other == e:
                continue
            moved = [e] + ([other] if other else [])
            before = cost_of(moved)
            old = place[e]
            place[e] = (d, k)
            if other: place[other] = old
            delta = cost_of(moved) - before
            if not (delta <= 0 or random.random() < math.exp(-delta / T)):
                place[e] = old
                if other: place[other] = (d, k)
            T = max(3.0, T * 0.99975)
        tot = cost_of(list(DOMAIN))
        print("restart", restart, "cost", round(tot))
        if best_cost is None or tot < best_cost:
            best_cost, best_place = tot, dict(place)
    place.update(best_place)
    ncross = sum(1 for n in range(len(E)) for m in range(n + 1, len(E)) if len(set(E[n] + E[m])) == 4 and cross(xy(E[n][0]), xy(E[n][1]), xy(E[m][0]), xy(E[m][1])))
    nhit = sum(seg_box(xy(a), xy(b), e) for a, b in E for e in DOMAIN if e not in (a, b))
    nbox = sum(box_box(e, f) for e in DOMAIN for f in DOMAIN if e < f and DOMAIN[e] == DOMAIN[f])
    print("overlapping boxes", nbox)
    nover = sum(1 for n in range(len(E)) for m in range(n + 1, len(E)) if set(E[n]) != set(E[m]) and overlap(xy(E[n][0]), xy(E[n][1]), xy(E[m][0]), xy(E[m][1])))
    print("overall conceptual: overlaps", nover, "crossings", ncross, "lines through boxes", nhit, "domains", DPOS)
    W, H = 60 + 3 * CW + 2 * GAP + 60, top + 3 * CH + 2 * GAP + 40
    cells = header("LumiGap - ERD, conceptual level (crow's foot)",
                   f"41 business entities (39 strong, 2 weak) in eight domains, 75 relationships. Source: Prisma schema and SQL migrations; "
                   f"relationships and participation from Entity Dictionary 1.4, re-checked on {BASELINE}. One page per domain follows.",
                   "Crow's foot: || exactly one, o| zero or one, |{ one or many, o{ zero or many, read from the entity at the other end. "
                   "No data types, keys or junction tables. Relationship names are business verbs.", W)
    for z in ORDER:
        title, style, _ = ZONES[z]
        st = re.sub(r"fontSize=\d+", "fontSize=18", style)
        ox, oy = origin(z)
        cells.append(cell("zone_" + z, title, st, ox, oy, CW, CH))
    nodes = {}
    for e in DOMAIN:
        cx, cy = xy(e)
        n = Node(e, bw[e], bh[e]); n.x, n.y = cx - bw[e] / 2, cy - bh[e] / 2
        nodes[e] = n
        c, _, _ = entity_cell("E_" + e, e, False, n.x, n.y, n.w, n.h)
        cells.append(re.sub(r"fontSize=\d+", "fontSize=15", c))
    cells += [re.sub(r"fontSize=11;", "fontSize=13;", x) for x in conceptual_edges(RELS, nodes, prefix="ov")]
    return page_xml("C-overall", "Overall", cells, W, H)


# ---------------------------------------------------------------- logical pages
def logical_domain(dom):
    core = [e for e, z in DOMAIN.items() if z == dom] + [j for j, z in JOIN_DOMAIN.items() if z == dom]
    edges = [(r, p, c, col) for r, p, c, col in LEDGES if p in core or c in core]
    ext = sorted({x for _, p, c, _ in edges for x in (p, c)} - set(core))
    nodes = {}
    ldeg = collections.Counter(x for _, p, c, _ in edges for x in (p, c))
    big = {e: (min(520, 200 + 20 * ldeg[e]), 40 + 16 * ldeg[e]) if ldeg[e] >= 4 else (0, 0) for e in core + ext}
    for e in core + ext:
        _, w, h = table_cells("x", e, e in ext, 0, 0, measure=True, minw=big[e][0], minh=big[e][1])
        nodes[e] = Node(e, w, h)
    links = [(p, c) for _, p, c, _ in edges]
    W, H = banded(nodes, core, ext, links)
    W = max(W, 1500)
    ntab = len(core)
    cells = header(f"{ZONES[dom][0]} - ERD, logical level (PostgreSQL 16)",
                   f"{ntab} tables of this domain ({sum(1 for e in core if e in JOINS)} junction), {len(edges)} foreign keys drawn. Grey dashed tables belong to another domain "
                   f"(primary key only). Columns, types, NOT NULL, keys and constraints: {BASELINE}.",
                   "● NOT NULL, ○ nullable; «PK» primary key (underlined), «FK» foreign key, «UNIQUE» single-column unique. Yellow rows: CHECK and UNIQUE "
                   "constraints on the columns shown. Line label = FK column; || exactly one, o| zero or one at the referenced table, o{ zero or many, o| at most one "
                   "(unique FK) at the referencing table. Other columns: physical schema (section 2.3) and Entity Dictionary.", W)
    for e, n in nodes.items():
        c, _, _ = table_cells("T_" + e, e, e in ext, n.x, n.y, minw=big[e][0], minh=big[e][1])
        cells += c
    ports = parallel_ports(links)
    for k, (r, p, c, col) in enumerate(edges):
        t = TABLE[c]
        nn = next(x["nn"] for x in COLS[t] if x["col"] == col)
        uniq = col in single_unique(t) or pk_cols(t) == [col]
        start = ER["one"] if nn else ER["zero_one"]
        end = ER["zero_one"] if uniq else ER["many"]
        if p == c:
            n = nodes[p]
            pts = ((n.x + n.w + 50, n.y + 50), (n.x + n.w + 50, n.y - 36), (n.x + n.w - 40, n.y - 36))
            cells.append(edge(f"F{r['no']}_{col}", "T_" + p, "T_" + c, start, end, col, ex=(1, 0.12), nx_=(0.85, 0), points=pts))
            continue
        ex = nx_ = None
        if k in ports:
            f = ports[k]
            pa, pb = nodes[p], nodes[c]
            if abs(pa.cy - pb.cy) > abs(pa.cx - pb.cx) * 0.5:
                ex, nx_ = (f, 1 if pa.cy < pb.cy else 0), (f, 0 if pa.cy < pb.cy else 1)
            else:
                ex, nx_ = (1 if pa.cx < pb.cx else 0, f), (0 if pa.cx < pb.cx else 1, f)
        pts = detour(nodes, p, c) if ex is None else ()
        cells.append(edge(f"F{r['no']}_{col}", "T_" + p, "T_" + c, start, end, col, ex, nx_, points=pts))
    return page_xml("L-" + dom, ZONES[dom][0], cells, W, H), ntab, len(edges)


def mxfile(pages):
    return ('<?xml version="1.0" encoding="UTF-8"?>\n<mxfile host="app.diagrams.net" agent="LumiGap documentation generator" version="24.7.17">'
            + "".join(pages) + "</mxfile>\n")


cpages = [conceptual_overall()] + [conceptual_domain(d) for d in ORDER]
open(os.path.join(OUT, "LumiGap_ERD_Conceptual_CrowsFoot.drawio"), "w", encoding="utf8").write(mxfile(cpages))
lp, stats = [], []
for d in ORDER:
    p, nt, ne = logical_domain(d)
    lp.append(p); stats.append((d, nt, ne))
open(os.path.join(OUT, "LumiGap_ERD_Logical_CrowsFoot.drawio"), "w", encoding="utf8").write(mxfile(lp))
print("logical pages:", stats, "tables", sum(s[1] for s in stats), "fk lines", sum(s[2] for s in stats))
print("dictionary attributes not found as columns on", BASELINE.split(" (")[0], ":", MISSING_ATTR)
json.dump({"ledges": [(r["no"], p, c, col) for r, p, c, col in LEDGES]}, open(os.path.join(OUT, "ledges.json"), "w"), indent=0)
