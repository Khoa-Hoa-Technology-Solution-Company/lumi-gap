"""Re-layout use case diagrams from their .uc.json so that association lines cross as little as possible.
Primary actors on the left, external systems on the right, use cases in the system box. The order of actors,
use cases and external systems is searched (simulated annealing) to minimise line crossings; generalisation
arrows run on the far left in lanes chosen so that they do not cross."""
import json, math, os, random, sys, html, textwrap
import fitz

SRC = r"D:\K9\lumi-gap-docs\docs\diagrams\report3"
OUT = sys.argv[1]
NAMES = sys.argv[2:]

AX, BOX_X0, BOX_X1, UCX, RX, RY, STEP, EXTX = 300, 470, 824, 647, 145, 39, 97, 934
TOP = 211


def esc(t):
    return html.escape(t)


def seg_cross(a, b, c, d):
    def o(p, q, r):
        return (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
    if a == c or a == d or b == c or b == d:
        return False
    return o(a, b, c) * o(a, b, d) < 0 and o(c, d, a) * o(c, d, b) < 0


def layout(d, ucs, acts, exts):
    n = len(ucs)
    uy = {u[0]: TOP + i * STEP for i, u in enumerate(ucs)}
    span0, span1 = TOP, TOP + (n - 1) * STEP
    ay = {}
    k = len(acts)
    for i, a in enumerate(acts):
        ay[a[0]] = (span0 + span1) / 2 if k == 1 else span0 + i * (span1 - span0) / (k - 1)
    ey = {}
    for e in exts:
        ys = [uy[u] for x, u in d["links"] if x == e[0] and u in uy] + [uy[u] for u, x in d["links"] if x == e[0] and u in uy]
        ey[e[0]] = sum(ys) / len(ys) if ys else (span0 + span1) / 2
    # spread external actors that sit too close
    order = sorted(ey, key=lambda x: ey[x])
    for i in range(1, len(order)):
        if ey[order[i]] - ey[order[i - 1]] < 150:
            ey[order[i]] = ey[order[i - 1]] + 150
    if order and ey[order[-1]] > span1 + 40:
        m = len(order)
        gap = max(150, (span1 - span0) / max(1, m - 1)) if m > 1 else 0
        start = max(TOP - 40, (span0 + span1) / 2 - gap * (m - 1) / 2)
        for i, x in enumerate(order):
            ey[x] = start + i * gap
    return uy, ay, ey


def lines(d, uy, ay, ey):
    L = []
    for a, b in d["links"]:
        if a in ay and b in uy:
            L.append(((AX + 20, ay[a]), (UCX - RX, uy[b])))
        elif a in uy and b in ey:
            L.append(((UCX + RX, uy[a]), (EXTX - 22, ey[b])))
        elif b in ey and a in uy:
            pass
        elif a in ey and b in uy:
            L.append(((UCX + RX, uy[b]), (EXTX - 22, ey[a])))
    return L


def gen_paths(d, ay):
    """One trunk per parent: children join the trunk with stubs, the trunk ends in one arrow at the parent.
    Groups with a shorter span take the inner lane (closer to the actors)."""
    groups = {}
    for child, parent in d.get("gens", []):
        if child in ay and parent in ay:
            groups.setdefault(parent, []).append(child)
    order = sorted(groups, key=lambda p: max(ay[c] for c in groups[p] + [p]) - min(ay[c] for c in groups[p] + [p]))
    out = []
    for k, parent in enumerate(order):
        lx = AX - 60 - 28 * k
        yp = ay[parent] - 8
        ys = [ay[c] + 8 for c in groups[parent]]
        lo, hi = min(ys + [yp]), max(ys + [yp])
        trunk = [(lx, lo), (lx, hi)]
        stubs = [[(AX - 24, y), (lx, y)] for y in ys]
        arrow = [(lx, yp), (AX - 26, yp)]
        out.append((parent, trunk, stubs, arrow))
    return out


def gen_cross(d, ay):
    segs = []
    for gi, (parent, trunk, stubs, arrow) in enumerate(gen_paths(d, ay)):
        for sgm in [trunk, arrow] + stubs:
            segs.append((gi, sgm))
    n = 0
    for i in range(len(segs)):
        for j in range(i + 1, len(segs)):
            if segs[i][0] != segs[j][0] and seg_cross(*segs[i][1], *segs[j][1]):
                n += 1
    return n


def cost(d, ucs, acts, exts):
    uy, ay, ey = layout(d, ucs, acts, exts)
    L = lines(d, uy, ay, ey)
    c = sum(seg_cross(*L[i], *L[j]) for i in range(len(L)) for j in range(i + 1, len(L)))
    pos = {a[0]: i for i, a in enumerate(acts)}
    g = sum(abs(pos[x] - pos[y]) for x, y in d.get("gens", []) if x in pos and y in pos)
    c += gen_cross(d, ay)
    length = sum(math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1]) for p in L)
    return c * 10000 + g * 50 + length * 0.01, c


def optimise(d):
    ucs, acts, exts = list(d["ucs"]), list(d["actors"]), list(d.get("exts", []))
    best = (cost(d, ucs, acts, exts)[0], ucs[:], acts[:], exts[:])
    rnd = random.Random(7)
    for restart in range(30):
        u, a, e = ucs[:], acts[:], exts[:]
        if restart:
            rnd.shuffle(u); rnd.shuffle(a); rnd.shuffle(e)
        cur = cost(d, u, a, e)[0]
        T = 2000.0
        for it in range(3000):
            which = rnd.random()
            lst = u if which < 0.6 else (a if which < 0.9 or not e else e)
            if len(lst) < 2:
                continue
            i, j = rnd.sample(range(len(lst)), 2)
            lst[i], lst[j] = lst[j], lst[i]
            nc = cost(d, u, a, e)[0]
            if nc <= cur or rnd.random() < math.exp((cur - nc) / T):
                cur = nc
                if nc < best[0]:
                    best = (nc, u[:], a[:], e[:])
            else:
                lst[i], lst[j] = lst[j], lst[i]
            T *= 0.998
    return best[1], best[2], best[3]


def actor(s, x, y, label, ext=False, stereo=None):
    col = "#6B7280" if ext else "#1B2A3A"
    fill = "#F0F1F3" if ext else "#fff"
    if ext:
        s.append(f'<text x="{x}" y="{y-42}" text-anchor="middle" font-size="15" font-style="italic" fill="#6B7280">\u00ab{stereo or "system"}\u00bb</text>')
    s.append(f'<circle cx="{x}" cy="{y-22}" r="11" fill="{fill}" stroke="{col}" stroke-width="2"/>')
    s.append(f'<line x1="{x}" y1="{y-11}" x2="{x}" y2="{y+18}" stroke="{col}" stroke-width="1.6"/>')
    s.append(f'<line x1="{x-18}" y1="{y}" x2="{x+18}" y2="{y}" stroke="{col}" stroke-width="1.6"/>')
    s.append(f'<line x1="{x}" y1="{y+18}" x2="{x-15}" y2="{y+40}" stroke="{col}" stroke-width="1.6"/>')
    s.append(f'<line x1="{x}" y1="{y+18}" x2="{x+15}" y2="{y+40}" stroke="{col}" stroke-width="1.6"/>')
    for i, ln in enumerate(label.split("\n")):
        s.append(f'<text x="{x}" y="{y+60+i*20}" text-anchor="middle" font-size="17" fill="#1B2A3A">{esc(ln)}</text>')


def render(name):
    global STEP
    d = json.load(open(os.path.join(SRC, name + ".uc.json"), encoding="utf8"))
    STEP = d.get("step", 97)
    d["ucs"] = [u if len(u) >= 3 else [u[0], u[1].split(" ", 1)[0], u[1].split(" ", 1)[1]] for u in d["ucs"]]
    d["links"] = [l[:2] for l in d["links"]]
    ucs, acts, exts = optimise(d)
    c = cost(d, ucs, acts, exts)[1]
    uy, ay, ey = layout(d, ucs, acts, exts)
    n = len(ucs)
    box_h = (n - 1) * STEP + 2 * RY + 110
    gens = [g for g in d.get("gens", []) if g[0] in ay and g[1] in ay]
    lanes_needed = len({g[1] for g in gens})
    left_pad = 40 + 30 * lanes_needed
    shift = max(0, left_pad + 140 - AX)
    W = (EXTX + 120 if exts else BOX_X1 + 40) + shift
    H = max(110 + box_h + 80, int(max(ey.values(), default=0)) + 170)
    s = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" font-family="Segoe UI, Arial, sans-serif" style="background:#fff">',
         f'<rect width="{W}" height="{H}" fill="#fff"/>',
         f'<defs><marker id="tri" viewBox="0 0 12 12" refX="11" refY="6" markerWidth="14" markerHeight="14" orient="auto"><path d="M0,0 L12,6 L0,12 z" fill="#fff" stroke="#4A5A6A" stroke-width="1.2"/></marker></defs>',
         f'<text x="{W/2}" y="44" text-anchor="middle" font-size="23" font-weight="700" fill="#1B2A3A">{esc(d["title"])}</text>',
         f'<g transform="translate({shift},0)">',
         f'<rect x="{BOX_X0}" y="110" width="{BOX_X1-BOX_X0}" height="{box_h}" rx="14" fill="#F7F9FC" stroke="#2F6DB5" stroke-width="2"/>',
         f'<text x="{(BOX_X0+BOX_X1)/2}" y="140" text-anchor="middle" font-size="17" font-weight="700" fill="#2F6DB5">LumiGap</text>']
    for p, q in lines(d, uy, ay, ey):
        s.append(f'<line x1="{p[0]:.1f}" y1="{p[1]:.1f}" x2="{q[0]:.1f}" y2="{q[1]:.1f}" stroke="#4A5A6A" stroke-width="1.6"/>')
    # generalisation: child -> parent, lanes on the far left; longer spans take outer lanes
    for parent, trunk, stubs, arrow in gen_paths(d, ay):
        for p, q in [trunk, arrow] + stubs:
            s.append(f'<line x1="{p[0]}" y1="{p[1]}" x2="{q[0]}" y2="{q[1]}" stroke="#4A5A6A" stroke-width="1.6"/>')
        tx, ty = AX - 26, arrow[0][1]
        s.append(f'<polygon points="{tx},{ty} {tx-16},{ty-8} {tx-16},{ty+8}" fill="#fff" stroke="#4A5A6A" stroke-width="1.6"/>')
    for i, u in enumerate(ucs):
        y = uy[u[0]]
        s.append(f'<ellipse cx="{UCX}" cy="{y}" rx="{RX}" ry="{RY}" fill="#E8F1FB" stroke="#2F6DB5" stroke-width="1.8"/>')
        wrapped = textwrap.wrap(u[2], 26)
        y0 = y - 8 - (len(wrapped) - 1) * 10.5
        s.append(f'<text x="{UCX}" y="{y0:.1f}" text-anchor="middle" font-size="17" font-weight="700" fill="#1B2A3A">{esc(u[1])}</text>')
        for j, ln in enumerate(wrapped):
            s.append(f'<text x="{UCX}" y="{y0+21+j*21:.1f}" text-anchor="middle" font-size="17" fill="#1B2A3A">{esc(ln)}</text>')
    for a in acts:
        actor(s, AX, ay[a[0]], a[1])
    for e in exts:
        actor(s, EXTX, ey[e[0]], e[1], ext=True, stereo=e[2] if len(e) > 2 else None)
    s.append("</g></svg>")
    svg = os.path.join(OUT, name + ".svg")
    open(svg, "w", encoding="utf8").write("".join(s))
    pdf = fitz.open("pdf", fitz.open(svg).convert_to_pdf())
    pdf[0].get_pixmap(dpi=144).save(os.path.join(OUT, name + ".png"))
    print(name, "crossings", c, "order", [u[1] for u in ucs])


for nm in NAMES:
    render(nm)
