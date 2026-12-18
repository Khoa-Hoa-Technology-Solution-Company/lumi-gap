"""Full physical ERD of the LumiGap PostgreSQL schema, measured from a database built by applying every SQL
migration of one commit. Every table with every column (type, PK, FK, UK, NOT NULL), grouped by the Prisma schema
file that defines the model. Foreign keys inside a group are drawn as crow's-foot lines; a foreign key to a table of
another group is written on the column row ("-> table") so the drawing stays readable.
Usage: python erd_physical.py schema_meta.json prisma_dir commit out.drawio"""
import glob
import html
import json
import math
import os
import re
import sys
from collections import defaultdict

META, PRISMA, COMMIT, OUT = sys.argv[1:5]
m = json.load(open(META, encoding="utf8"))
SKIP = {"_prisma_migrations"}
tables = {t["t"]: t["cols"] for t in m["tables"] if t["t"] not in SKIP}

# ---------------------------------------------------------------- table -> Prisma file
owner = {}
for f in sorted(glob.glob(os.path.join(PRISMA, "*.prisma"))):
    src = open(f, encoding="utf8").read()
    for mm in re.finditer(r"^model\s+(\w+)\s*\{(.*?)^\}", src, re.S | re.M):
        name, body = mm.group(1), mm.group(2)
        mp = re.search(r'@@map\("([^"]+)"\)', body)
        owner[mp.group(1) if mp else name] = os.path.basename(f)[:-7]
missing = sorted(t for t in tables if t not in owner)
for t in missing:
    owner[t] = "not-in-prisma"

# ---------------------------------------------------------------- constraints
pk, fks, uq, ck = defaultdict(set), defaultdict(list), defaultdict(set), defaultdict(int)
for c in m["cons"]:
    t = c["t"]
    if t in SKIP:
        continue
    if c["type"] == "p":
        pk[t] |= set(c["cols"])
    elif c["type"] == "f":
        fks[t].append(c)
    elif c["type"] == "u" and len(c["cols"]) == 1:
        uq[t].add(c["cols"][0])
    elif c["type"] == "c":
        ck[t] += 1
for u in m["uidx"]:
    mm = re.search(r"\(([^()]+)\)\s*(WHERE.*)?$", u["def"])
    if mm and "," not in mm.group(1) and not mm.group(2):
        uq[u["t"]].add(mm.group(1).strip().strip('"'))
fkcol = defaultdict(dict)
for t, lst in fks.items():
    for c in lst:
        if len(c["cols"]) == 1:
            fkcol[t][c["cols"][0]] = c["ref"]

# ---------------------------------------------------------------- table boxes
ROW, HEAD, CW = 15, 26, 6.9


def short_type(ty):
    ty = re.sub(r"timestamp(\(\d\))? with time zone", r"timestamptz", ty)
    ty = re.sub(r"timestamp(\(\d\))? without time zone", r"timestamp", ty)
    ty = ty.replace("character varying", "varchar").replace("double precision", "float8").replace("character(", "char(")
    return ty if len(ty) <= 22 else ty[:21] + "…"


box = {}
for t, cols in tables.items():
    rows = []
    for c in cols:
        mark = ("PK " if c["n"] in pk[t] else "") + ("FK " if c["n"] in fkcol[t] else "") + ("UK" if c["n"] in uq[t] and c["n"] not in pk[t] else "")
        ref = fkcol[t].get(c["n"])
        rows.append((mark.strip(), c["n"], short_type(c["ty"]) + ("" if c["nn"] else "?"), ref))
    wtxt = max([len(t) + 4] + [len(r[1]) + len(r[2]) + 6 + (len(r[3]) + 3 if r[3] and owner.get(r[3]) != owner[t] else 0) for r in rows])
    box[t] = dict(rows=rows, w=max(170, int(wtxt * CW) + 16), h=HEAD + ROW * len(rows) + 6)

# ---------------------------------------------------------------- groups
groups = defaultdict(list)
for t in tables:
    groups[owner[t]].append(t)
intra = defaultdict(set)
inter = defaultdict(int)
for t, lst in fks.items():
    for c in lst:
        r = c["ref"]
        if r in SKIP or r not in tables:
            continue
        if owner[r] == owner[t]:
            intra[t].add(r)
            intra[r].add(t)
        else:
            inter[tuple(sorted((owner[t], owner[r])))] += 1

GAPX, GAPY, PADG, TITLE = 46, 40, 26, 40


def pack_group(g):
    ts = groups[g]
    # order: breadth-first over the in-group FK graph from the most connected table, so related tables sit together
    order, seen = [], set()
    for start in sorted(ts, key=lambda t: (-len(intra[t]), t)):
        if start in seen:
            continue
        queue = [start]
        seen.add(start)
        while queue:
            t = queue.pop(0)
            order.append(t)
            for n in sorted(intra[t], key=lambda x: (-len(intra[x]), x)):
                if n in ts and n not in seen:
                    seen.add(n)
                    queue.append(n)
    area = sum((box[t]["w"] + GAPX) * (box[t]["h"] + GAPY) for t in ts)
    target = max(max(box[t]["w"] for t in ts) + GAPX, math.sqrt(area * 1.5))
    colw = max(box[t]["w"] for t in ts) + GAPX
    ncol = max(1, int(target // colw))
    heights = [0.0] * ncol
    pos = {}
    for t in order:
        i = min(range(ncol), key=lambda k: heights[k])
        pos[t] = (i * colw, heights[i])
        heights[i] += box[t]["h"] + GAPY
    w = ncol * colw - GAPX + 2 * PADG
    h = max(heights) - GAPY + 2 * PADG + TITLE
    return pos, w, h


packed = {g: pack_group(g) for g in groups}

# order the groups so that strongly linked groups are neighbours (greedy chain from the largest group)
left = set(groups)
chain = [max(left, key=lambda g: len(groups[g]))]
left.remove(chain[0])
while left:
    last = chain[-1]
    nxt = max(left, key=lambda g: (inter.get(tuple(sorted((g, last))), 0), len(groups[g])))
    chain.append(nxt)
    left.remove(nxt)

# shelf packing of the groups into rows of about MAXW
total = sum(packed[g][1] * packed[g][2] for g in groups)
MAXW = max(max(packed[g][1] for g in groups), math.sqrt(total) * 1.35)
gpos, x, y, rowh = {}, 0.0, 0.0, 0.0
for g in chain:
    w, h = packed[g][1], packed[g][2]
    if x > 0 and x + w > MAXW:
        x, y, rowh = 0.0, y + rowh + 70, 0.0
    gpos[g] = (x, y)
    x += w + 70
    rowh = max(rowh, h)
X0, Y0 = 40, 190

# ---------------------------------------------------------------- draw.io
cells = ['<mxfile><diagram id="physical" name="Physical ERD (all tables)"><mxGraphModel dx="2000" dy="1400" grid="0" page="0"><root><mxCell id="0"/><mxCell id="L_fk" value="Foreign keys" parent="0"/><mxCell id="1" value="Tables" parent="0"/>']


def vtx(i, val, st, x, y, w, h, parent="1"):
    cells.append(f'<mxCell id="{i}" value="{html.escape(val)}" style="{st}" vertex="1" parent="{parent}"><mxGeometry x="{x:.1f}" y="{y:.1f}" width="{w:.1f}" height="{h:.1f}" as="geometry"/></mxCell>')


nfk = sum(len(v) for v in fks.values())
ncols = sum(len(v) for v in tables.values())
vtx("title", f"<b>LumiGap - Physical ERD, all {len(tables)} tables (PostgreSQL 16)</b>", "text;html=1;fontSize=34;align=left;fontFamily=Helvetica;", X0, 20, 3000, 50)
vtx("sub", f"Measured from a fresh PostgreSQL 16 + pgvector database after applying all SQL migrations of main {COMMIT} in order "
           f"({len(tables)} tables, {ncols} columns, {nfk} foreign keys, {sum(ck.values())} CHECK constraints; system table _prisma_migrations omitted). "
           "Tables are grouped by the Prisma schema file that defines the model. PK primary key, FK foreign key, UK single-column unique, '?' nullable. "
           "Foreign keys inside a group are drawn (crow's foot: many at the referencing table; one or zero-or-one at the referenced table by nullability); "
           "a foreign key to another group is written on the column as '-> table'.",
    "text;html=1;whiteSpace=wrap;fontSize=17;align=left;verticalAlign=top;fontColor=#444444;fontFamily=Helvetica;", X0, 76, MAXW, 100)
PALETTE = ["#DAE8FC", "#D5E8D4", "#FFF2CC", "#F8CECC", "#E1D5E7", "#FFE6CC", "#D0CEE2", "#F5F5F5", "#E6FFCC", "#CCE5FF"]
for gi, g in enumerate(chain):
    pos, w, h = packed[g]
    gx, gy = gpos[g][0] + X0, gpos[g][1] + Y0
    gid = "G_" + re.sub(r"\W", "_", g)
    color = PALETTE[gi % len(PALETTE)]
    vtx(gid, f"<b>{html.escape(g)}.prisma</b> ({len(groups[g])} tables)" if g != "not-in-prisma" else f"<b>tables without a Prisma model</b> ({len(groups[g])})",
        f"rounded=1;arcSize=1;html=1;whiteSpace=wrap;fillColor={color};opacity=35;strokeColor=#6C8EBF;dashed=1;fontSize=22;align=left;verticalAlign=top;spacingLeft=12;spacingTop=6;fontFamily=Helvetica;",
        gx, gy, w, h)
    for t, (tx, ty) in pos.items():
        b = box[t]
        rows = []
        for mark, name, ty_, ref in b["rows"]:
            refs = f' <font color="#B85450">-&gt; {html.escape(ref)}</font>' if ref and owner.get(ref) != g else ""
            bold = "font-weight:bold;" if "PK" in mark else ""
            rows.append(f'<tr style="white-space:nowrap"><td style="width:26px;padding-left:4px;color:#7F6000;font-size:9px">{mark}</td><td style="{bold}">{html.escape(name)}{refs}</td>'
                        f'<td style="color:#555;text-align:right;padding-left:8px;padding-right:6px">{html.escape(ty_)}</td></tr>')
        extra = f' <span style="font-weight:normal;font-size:9px">({ck[t]} CHECK)</span>' if ck[t] else ""
        val = (f'<div style="background:#1F4E79;color:#fff;font-weight:bold;padding:3px 6px;font-size:12px;width:{b["w"] - 12}px">{html.escape(t)}{extra}</div>'
               f'<table style="font-size:10.5px;width:{b["w"]}px;border-collapse:collapse;margin:2px 0">{"".join(rows)}</table>')
        vtx("T_" + t, val, "rounded=0;html=1;whiteSpace=wrap;verticalAlign=top;align=left;spacing=0;fillColor=#FFFFFF;strokeColor=#1F4E79;fontFamily=Helvetica;overflow=hidden;",
            gx + PADG + tx, gy + PADG + TITLE + ty, b["w"], b["h"])
k = 0
for t, lst in fks.items():
    for c in lst:
        r = c["ref"]
        if r in SKIP or r not in tables or owner[r] != owner[t] or r == t:
            continue
        nullable = any(not col["nn"] for col in tables[t] if col["n"] in c["cols"])
        unique = len(c["cols"]) == 1 and c["cols"][0] in uq[t]
        start = "ERzeroToOne" if nullable else "ERmandOne"
        end = "ERzeroToOne" if unique else "ERmany"
        st = (f"edgeStyle=entityRelationEdgeStyle;fontSize=10;html=1;startArrow={start};endArrow={end};startFill=0;endFill=0;startSize=10;endSize=10;"
              "strokeColor=#5A6E85;strokeWidth=1;opacity=80;")
        cells.append(f'<mxCell id="F{k}" value="" style="{st}" edge="1" parent="L_fk" source="T_{r}" target="T_{t}"><mxGeometry relative="1" as="geometry"/></mxCell>')
        k += 1
cells.append("</root></mxGraphModel></diagram></mxfile>")
open(OUT, "w", encoding="utf8").write("".join(cells))
W = max(gpos[g][0] + packed[g][1] for g in groups) + X0 * 2
H = max(gpos[g][1] + packed[g][2] for g in groups) + Y0 + 40
print(f"tables {len(tables)} columns {ncols} fks {nfk} drawn-in-group {k} groups {len(groups)} canvas {W:.0f}x{H:.0f} unmatched {missing}")
for g in chain:
    print(f"  {g}: {len(groups[g])}")
