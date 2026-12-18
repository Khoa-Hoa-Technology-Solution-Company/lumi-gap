"""Re-lay out the domain pages of the conceptual crow's-foot ERD in the style of the hand-edited D1 page: the
domain's hub entity in the middle, the other entities on a grid around it, straight relationship lines aimed at the
entity centres, no line through an entity, as few crossings as possible. Only the pages named on the command line
are changed; entities, relationships, labels, markers and the page header are kept, only geometry and the line
end points change. Usage: python erd_radial.py file.drawio pageId [pageId ...]"""
import math
import random
import re
import sys
import xml.etree.ElementTree as ET

SRC, PAGES = sys.argv[1], sys.argv[2:]
CW, CH = 250, 118          # grid cell
TOP = 230                  # first row below the page header
PAD = 18                   # clearance used for "line through an entity"
DUP = 24                   # offset between parallel lines of the same entity pair
import os as _os
PREFIX = _os.environ.get("PREFIX", "E_")   # E_ conceptual entities, T_ logical tables
FINE = _os.environ.get("FINE") == "1"      # variable-size boxes on a fine grid (logical tables)


def boxes_of(cells):
    out = {}
    for c in cells:
        if c.get("vertex") == "1" and c.get("parent") == "1" and (c.get("id") or "").startswith(PREFIX):
            g = c.find("mxGeometry")
            out[c.get("id")] = [float(g.get("x")), float(g.get("y")), float(g.get("width")), float(g.get("height"))]
    return out


def clip(cx, cy, w, h, dx, dy):
    """Point where the ray from the centre of a w x h box in direction (dx, dy) leaves the box."""
    tx = (w / 2) / abs(dx) if dx else math.inf
    ty = (h / 2) / abs(dy) if dy else math.inf
    t = min(tx, ty)
    return cx + dx * t, cy + dy * t


def clip_at(cx, cy, wh, sx, sy, dx, dy):
    """Exit point of the ray from (sx, sy), inside the box centred at (cx, cy), in direction (dx, dy).
    The start point is clamped into the box first so that the offset lines of a pair always start on its border."""
    w, h = wh
    sx = min(max(sx, cx - w / 2 + 4), cx + w / 2 - 4)
    sy = min(max(sy, cy - h / 2 + 4), cy + h / 2 - 4)
    tx = ((cx + w / 2 - sx) / dx if dx > 0 else (cx - w / 2 - sx) / dx) if dx else math.inf
    ty = ((cy + h / 2 - sy) / dy if dy > 0 else (cy - h / 2 - sy) / dy) if dy else math.inf
    t = min(tx, ty)
    return sx + dx * t, sy + dy * t


def endpoints(pos, size, a, b, k, n):
    (ax, ay), (bx, by) = pos[a], pos[b]
    dx, dy = bx - ax, by - ay
    L = math.hypot(dx, dy) or 1
    ux, uy = dx / L, dy / L
    off = (k - (n - 1) / 2) * DUP
    px, py = -uy * off, ux * off
    s = clip_at(ax, ay, size[a], ax + px, ay + py, ux, uy)
    t = clip_at(bx, by, size[b], bx + px, by + py, -ux, -uy)
    return s, t


def seg_cross(p1, p2, p3, p4):
    def o(a, b, c):
        return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    d1, d2, d3, d4 = o(p3, p4, p1), o(p3, p4, p2), o(p1, p2, p3), o(p1, p2, p4)
    return (d1 * d2 < 0) and (d3 * d4 < 0)


def seg_box(p, q, x, y, w, h):
    x0, y0, x1, y1 = x - PAD, y - PAD, x + w + PAD, y + h + PAD
    if max(p[0], q[0]) < x0 or min(p[0], q[0]) > x1 or max(p[1], q[1]) < y0 or min(p[1], q[1]) > y1:
        return False
    corners = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
    if x0 < p[0] < x1 and y0 < p[1] < y1:
        return True
    return any(seg_cross(p, q, corners[i], corners[(i + 1) % 4]) for i in range(4))


def layout(nodes, size, edges, hub):
    """edges: list of (a, b, k, n). Returns centre positions."""
    others = [v for v in nodes if v != hub]
    cols = max(5, math.ceil(math.sqrt(len(others) * 2.2)) + 2)
    rows = cols
    hw, hh = size[hub]
    hc, hr = math.ceil(hw / CW), math.ceil(hh / CH)
    c0, r0 = (cols - hc) // 2, (rows - hr) // 2
    hubcells = {(c, r) for c in range(c0, c0 + hc) for r in range(r0, r0 + hr)}
    slots = [(c, r) for c in range(cols) for r in range(rows) if (c, r) not in hubcells]
    hubpos = ((c0 + hc / 2) * CW, (r0 + hr / 2) * CH)

    def centre(slot):
        return ((slot[0] + .5) * CW, (slot[1] + .5) * CH)

    def cost(assign):
        pos = {hub: hubpos, **{v: centre(s) for v, s in assign.items()}}
        segs = [(a, b) + endpoints(pos, size, a, b, k, n) for a, b, k, n in edges]
        c = 0.0
        ends = {}
        for i, (a, b, p, q) in enumerate(segs):
            L = math.hypot(q[0] - p[0], q[1] - p[1])
            c += L
            if L < 130:  # room for both crow's-foot markers and the label
                c += 3000 + 20 * (130 - L)
            ends.setdefault(a, []).append(math.atan2(q[1] - p[1], q[0] - p[0]))
            ends.setdefault(b, []).append(math.atan2(p[1] - q[1], p[0] - q[0]))
            for v in nodes:
                if v in (a, b):
                    continue
                x, y = pos[v][0] - size[v][0] / 2, pos[v][1] - size[v][1] / 2
                if seg_box(p, q, x, y, size[v][0], size[v][1]):
                    c += 4000
            for a2, b2, p2, q2 in segs[i + 1:]:
                if {a, b} & {a2, b2}:
                    continue
                if seg_cross(p, q, p2, q2):
                    c += 1500
        for v, angs in ends.items():
            for i, x in enumerate(angs):
                for y in angs[i + 1:]:
                    dlt = abs((x - y + math.pi) % (2 * math.pi) - math.pi)
                    if 1e-3 < dlt < math.radians(12):
                        c += 800
        # entities must not overlap each other (cells are big enough unless an entity is wider than a cell)
        vs = list(pos)
        for i, u in enumerate(vs):
            for v in vs[i + 1:]:
                if abs(pos[u][0] - pos[v][0]) * 2 < size[u][0] + size[v][0] + 24 and abs(pos[u][1] - pos[v][1]) * 2 < size[u][1] + size[v][1] + 24:
                    c += 20000
        # keep the drawing compact around the hub
        for v in others:
            c += 0.15 * math.hypot(pos[v][0] - hubpos[0], pos[v][1] - hubpos[1])
        return c

    best, bestc = None, math.inf
    rnd = random.Random(int(__import__("os").environ.get("SEED", "7")))
    for restart in range(int(__import__("os").environ.get("RESTARTS", "4"))):
        free = slots[:]
        rnd.shuffle(free)
        # start: hub neighbours on the cells around the hub
        ring = sorted(slots, key=lambda s: math.hypot(centre(s)[0] - hubpos[0], centre(s)[1] - hubpos[1]))
        assign = {v: ring[i] for i, v in enumerate(others)} if restart == 0 else {v: free[i] for i, v in enumerate(others)}
        cur = cost(assign)
        T = 3000.0
        for it in range(int(__import__("os").environ.get("ITERS", "9000"))):
            v = rnd.choice(others)
            old = assign[v]
            s = rnd.choice(slots)
            swap = next((u for u, t in assign.items() if t == s), None)
            assign[v] = s
            if swap:
                assign[swap] = old
            c = cost(assign)
            if c < cur or rnd.random() < math.exp((cur - c) / max(T, 1e-6)):
                cur = c
            else:
                assign[v] = old
                if swap:
                    assign[swap] = s
            T *= 0.9993
        if cur < bestc:
            best, bestc = dict(assign), cur
    pos = {hub: hubpos, **{v: centre(s) for v, s in best.items()}}
    return pos, bestc


def layout_fine(nodes, size, edges, hub):
    """Like layout(), but every box occupies its own footprint on a fine grid, so tables of very different sizes pack
    without overlapping; GAP keeps room between boxes for the crow's-foot markers and the line label."""
    G, GAP = 30, 110
    fp = {v: (math.ceil((size[v][0] + GAP) / G), math.ceil((size[v][1] + GAP) / G)) for v in nodes}
    area = sum(a * b for a, b in fp.values())
    S = int(math.sqrt(area * 2.6)) + max(max(a for a, _ in fp.values()), max(b for _, b in fp.values()))
    others = [v for v in nodes if v != hub]
    rnd = random.Random(int(_os.environ.get("SEED", "7")))

    def fits(occ, v, c, r):
        w, h = fp[v]
        if c < 0 or r < 0 or c + w > S or r + h > S:
            return False
        return all((x, y) not in occ for x in range(c, c + w) for y in range(r, r + h))

    def mark(occ, v, c, r, val):
        w, h = fp[v]
        for x in range(c, c + w):
            for y in range(r, r + h):
                if val:
                    occ[(x, y)] = v
                else:
                    occ.pop((x, y), None)

    def centre(v, a):
        c, r = a
        return (c * G + (fp[v][0] * G) / 2, r * G + (fp[v][1] * G) / 2)

    def cost(anchor):
        pos = {v: centre(v, anchor[v]) for v in nodes}
        segs = [(a, b) + endpoints(pos, size, a, b, k, n) for a, b, k, n in edges]
        c = 0.0
        ends = {}
        for i, (a, b, p, q) in enumerate(segs):
            L = math.hypot(q[0] - p[0], q[1] - p[1])
            c += L
            need = 170 if edges[i][3] == 1 else 280  # room for both markers and the label; pairs carry two labels
            if L < need:
                c += 3000 + 20 * (need - L)
            ends.setdefault(a, []).append(math.atan2(q[1] - p[1], q[0] - p[0]))
            ends.setdefault(b, []).append(math.atan2(p[1] - q[1], p[0] - q[0]))
            for v in nodes:
                if v in (a, b):
                    continue
                x, y = pos[v][0] - size[v][0] / 2, pos[v][1] - size[v][1] / 2
                if seg_box(p, q, x, y, size[v][0], size[v][1]):
                    c += 4000
            for a2, b2, p2, q2 in segs[i + 1:]:
                if {a, b} & {a2, b2}:
                    continue
                if seg_cross(p, q, p2, q2):
                    c += 1500
        for v, angs in ends.items():
            for i, x in enumerate(angs):
                for y in angs[i + 1:]:
                    dlt = abs((x - y + math.pi) % (2 * math.pi) - math.pi)
                    if 1e-3 < dlt < math.radians(12):
                        c += 800
        hx, hy = pos[hub]
        for v in others:
            c += 0.15 * math.hypot(pos[v][0] - hx, pos[v][1] - hy)
        xs = [pos[v][0] for v in nodes]
        ys = [pos[v][1] for v in nodes]
        c += 0.3 * ((max(xs) - min(xs)) + (max(ys) - min(ys)))
        return c

    def initial():
        occ, anchor = {}, {}
        hc, hr = (S - fp[hub][0]) // 2, (S - fp[hub][1]) // 2
        anchor[hub] = (hc, hr)
        mark(occ, hub, hc, hr, True)
        cx, cy = S / 2, S / 2
        cand = sorted(((c, r) for c in range(S) for r in range(S)), key=lambda a: (a[0] - cx) ** 2 + (a[1] - cy) ** 2)
        order = others[:]
        rnd.shuffle(order)
        for v in order:
            for c, r in cand:
                cc, rr = c - fp[v][0] // 2, r - fp[v][1] // 2
                if fits(occ, v, cc, rr):
                    anchor[v] = (cc, rr)
                    mark(occ, v, cc, rr, True)
                    break
            else:
                raise SystemExit("canvas too small")
        return occ, anchor

    best, bestc = None, math.inf
    for restart in range(int(_os.environ.get("RESTARTS", "4"))):
        occ, anchor = initial()
        cur = cost(anchor)
        T = 3000.0
        for it in range(int(_os.environ.get("ITERS", "9000"))):
            v = rnd.choice(nodes)
            old = anchor[v]
            if rnd.random() < 0.7:  # move to a nearby free spot
                mark(occ, v, *old, False)
                c, r = old[0] + rnd.randint(-8, 8), old[1] + rnd.randint(-8, 8)
                if not fits(occ, v, c, r):
                    mark(occ, v, *old, True)
                    continue
                anchor[v] = (c, r)
                mark(occ, v, c, r, True)
                new = cost(anchor)
                if new < cur or rnd.random() < math.exp((cur - new) / max(T, 1e-6)):
                    cur = new
                else:
                    mark(occ, v, c, r, False)
                    anchor[v] = old
                    mark(occ, v, *old, True)
            else:  # swap centres with another box when both still fit
                u = rnd.choice(nodes)
                if u == v:
                    continue
                cv, cu = centre(v, anchor[v]), centre(u, anchor[u])
                nv = (round((cu[0] - fp[v][0] * G / 2) / G), round((cu[1] - fp[v][1] * G / 2) / G))
                nu = (round((cv[0] - fp[u][0] * G / 2) / G), round((cv[1] - fp[u][1] * G / 2) / G))
                ou = anchor[u]
                mark(occ, v, *old, False)
                mark(occ, u, *ou, False)
                if fits(occ, v, *nv):
                    mark(occ, v, *nv, True)
                    if fits(occ, u, *nu):
                        mark(occ, u, *nu, True)
                        anchor[v], anchor[u] = nv, nu
                        new = cost(anchor)
                        if new < cur or rnd.random() < math.exp((cur - new) / max(T, 1e-6)):
                            cur = new
                            T *= 0.9995
                            continue
                        mark(occ, u, *nu, False)
                        anchor[v], anchor[u] = old, ou
                    mark(occ, v, *nv, False)
                mark(occ, v, *old, True)
                mark(occ, u, *ou, True)
            T *= 0.9995
        if cur < bestc:
            best, bestc = dict(anchor), cur
    return {v: centre(v, best[v]) for v in nodes}, bestc


def report(nodes, pos, size, edges):
    segs = [(a, b) + endpoints(pos, size, a, b, k, n) for a, b, k, n in edges]
    cr = sum(1 for i, s in enumerate(segs) for t in segs[i + 1:] if not ({s[0], s[1]} & {t[0], t[1]}) and seg_cross(s[2], s[3], t[2], t[3]))
    th = sum(1 for a, b, p, q in segs for v in nodes if v not in (a, b)
             and seg_box(p, q, pos[v][0] - size[v][0] / 2, pos[v][1] - size[v][1] / 2, size[v][0], size[v][1]))
    return cr, th



raw = open(SRC, encoding="utf8").read()
root = ET.fromstring(raw)
for d in root.iter("diagram"):
    if d.get("id") not in PAGES:
        continue
    model = d.find("mxGraphModel")
    cells = list(model.iter("mxCell"))
    bx = boxes_of(cells)
    size = {k: (v[2], v[3]) for k, v in bx.items()}
    rel = [c for c in cells if c.get("edge") == "1" and c.get("source") in bx and c.get("target") in bx and c.get("source") != c.get("target")]
    deg = {k: 0 for k in bx}
    for c in rel:
        deg[c.get("source")] += 1
        deg[c.get("target")] += 1
    hub = max(deg, key=lambda k: (deg[k], size[k][0] * size[k][1]))
    pair_n, pair_k, edges = {}, {}, []
    for c in rel:
        key = frozenset((c.get("source"), c.get("target")))
        pair_n[key] = pair_n.get(key, 0) + 1
    for c in rel:
        key = frozenset((c.get("source"), c.get("target")))
        k = pair_k.get(key, 0)
        pair_k[key] = k + 1
        a, b = sorted(key)  # same orientation for all lines of one pair, so the offsets separate them
        edges.append((a, b, k, pair_n[key], c))
    E = [(a, b, k, n) for a, b, k, n, _ in edges]
    pos, c = (layout_fine if FINE else layout)(list(bx), size, E, hub)
    cr, th = report(list(bx), pos, size, E)
    minx = min(pos[v][0] - size[v][0] / 2 for v in pos)
    miny = min(pos[v][1] - size[v][1] / 2 for v in pos)
    pos = {v: (x, y - miny) for v, (x, y) in pos.items()}
    shift_x = 60 - minx
    for cell in cells:
        if cell.get("id") in pos:
            g = cell.find("mxGeometry")
            v = cell.get("id")
            g.set("x", f"{pos[v][0] - size[v][0] / 2 + shift_x:.1f}")
            g.set("y", f"{pos[v][1] - size[v][1] / 2 + TOP:.1f}")
    touch = {}  # box -> border points where its lines end, in page coordinates
    for a, b, k, n, cell in edges:
        s, t = endpoints(pos, size, a, b, k, n)
        touch.setdefault(a, []).append((s[0] + shift_x, s[1] + TOP))
        touch.setdefault(b, []).append((t[0] + shift_x, t[1] + TOP))
        if cell.get("source") != a:
            s, t = t, s
        src, dst = cell.get("source"), cell.get("target")
        ex = (s[0] - (pos[src][0] - size[src][0] / 2)) / size[src][0]
        ey = (s[1] - (pos[src][1] - size[src][1] / 2)) / size[src][1]
        nx = (t[0] - (pos[dst][0] - size[dst][0] / 2)) / size[dst][0]
        ny = (t[1] - (pos[dst][1] - size[dst][1] / 2)) / size[dst][1]
        st = cell.get("style") or ""
        st = re.sub(r"(edgeStyle|exitX|exitY|exitDx|exitDy|entryX|entryY|entryDx|entryDy|exitPerimeter|entryPerimeter)=[^;]*;?", "", st)
        st = "edgeStyle=none;" + st.rstrip(";") + f";exitX={ex:.4f};exitY={ey:.4f};exitDx=0;exitDy=0;exitPerimeter=0;entryX={nx:.4f};entryY={ny:.4f};entryDx=0;entryDy=0;entryPerimeter=0;"
        cell.set("style", st)
        g = cell.find("mxGeometry")
        for arr in g.findall("Array"):
            g.remove(arr)
        for off in g.findall("mxPoint"):
            if off.get("as") == "offset":
                g.remove(off)
        if n > 1:  # labels of parallel lines sit at different points along the lines
            lx = -0.45 + 0.9 * k / (n - 1)
            g.set("x", f"{lx if src == a else -lx:.2f}")
        elif "x" in g.attrib:
            del g.attrib["x"]
    # self relationships: a loop on the first side of the entity that is free of other entities
    final = {v: (pos[v][0] - size[v][0] / 2 + shift_x, pos[v][1] - size[v][1] / 2 + TOP, size[v][0], size[v][1]) for v in pos}
    for cell in cells:
        v = cell.get("source")
        if cell.get("edge") != "1" or v not in final or cell.get("target") != v:
            continue
        X, Y, W, H = final[v]
        D = 56
        sides = {"right": ((1, .3), (1, .75), [(X + W + D, Y + .3 * H), (X + W + D, Y + .75 * H)], (X + W, Y, D, H)),
                 "bottom": ((.3, 1), (.7, 1), [(X + .3 * W, Y + H + D), (X + .7 * W, Y + H + D)], (X, Y + H, W, D)),
                 "left": ((0, .3), (0, .75), [(X - D, Y + .3 * H), (X - D, Y + .75 * H)], (X - D, Y, D, H)),
                 "top": ((.3, 0), (.7, 0), [(X + .3 * W, Y - D), (X + .7 * W, Y - D)], (X, Y - D, W, D))}
        def on_side(name, p):
            return {"right": abs(p[0] - X - W) < 3, "left": abs(p[0] - X) < 3,
                    "bottom": abs(p[1] - Y - H) < 3, "top": abs(p[1] - Y) < 3}[name]

        def badness(name):
            rx, ry, rw, rh = sides[name][3]
            hit = any(u != v and rx < fx + fw + 20 and fx - 20 < rx + rw and ry < fy + fh + 20 and fy - 20 < ry + rh for u, (fx, fy, fw, fh) in final.items())
            return (hit, sum(on_side(name, p) for p in touch.get(v, [])))

        name = min(sides, key=badness)
        hit = badness(name)[0]
        ex_, en_, pts, _ = sides[name]
        st = re.sub(r"(edgeStyle|exitX|exitY|exitDx|exitDy|entryX|entryY|entryDx|entryDy|exitPerimeter|entryPerimeter)=[^;]*;?", "", cell.get("style") or "")
        st = "edgeStyle=none;" + st.rstrip(";") + f";exitX={ex_[0]};exitY={ex_[1]};exitDx=0;exitDy=0;exitPerimeter=0;entryX={en_[0]};entryY={en_[1]};entryDx=0;entryDy=0;entryPerimeter=0;"
        cell.set("style", st)
        g = cell.find("mxGeometry")
        for arr in g.findall("Array"):
            g.remove(arr)
        for off in g.findall("mxPoint"):
            if off.get("as") == "offset":
                g.remove(off)
        if "x" in g.attrib:
            del g.attrib["x"]
        arr = ET.SubElement(g, "Array", {"as": "points"})
        for x, y in pts:
            ET.SubElement(arr, "mxPoint", {"x": f"{x:.1f}", "y": f"{y:.1f}"})
        print("  loop", v, name, "" if not hit else "(no free side)")
    # header width follows the drawing
    maxx = max(pos[v][0] + size[v][0] / 2 for v in pos) + shift_x
    for cell in cells:
        if cell.get("id") in ("hdr_t", "hdr_s", "hdr_l"):
            g = cell.find("mxGeometry"); g.set("width", f"{max(float(g.get('width')), maxx - 60):.1f}")
    print(d.get("id"), "hub", hub, "entities", len(bx), "lines", len(rel), "crossings", cr, "through", th)
out = ET.tostring(root, encoding="unicode")
open(SRC, "w", encoding="utf8").write(out)
