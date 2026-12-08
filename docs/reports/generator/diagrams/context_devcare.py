"""Context diagram in the compact slide style (circle in the middle, boxes around it, orthogonal arrows) -> .drawio.
Same entities and data flows as context_diagram.py (Report 1), checked against the code on main c7e109ae.
The system is one black box; every arrow carries data, not an action.
Usage: python context_devcare.py outdir   (prints crossings / covered labels to stderr)"""
import html
import math
import os
import sys

OUT = sys.argv[1] if len(sys.argv) > 1 else "."
FONT = "fontFamily=Arial;"
CX, CY, R = 630, 330, 165
BH = 40
LX0, LX1 = 20, 190          # actor boxes (left)
RX0 = CX + 360              # external boxes (right), left edge
RW = 190
cells = ['<mxCell id="0"/>', '<mxCell id="1" parent="0"/>']
geo = {}
n = [0]
SEGS = []   # (edge id, (x0, y0, x1, y1))
LABS = []   # (x0, y0, x1, y1, text)


def v(i, val, st, x, y, w, h):
    cells.append(f'<mxCell id="{i}" value="{html.escape(val)}" style="{st}" vertex="1" parent="1">'
                 f'<mxGeometry x="{x:.1f}" y="{y:.1f}" width="{w:.1f}" height="{h:.1f}" as="geometry"/></mxCell>')


def label(x, y, t, align="center"):
    """Data label; '|' starts a new line. Centred labels sit on their own line with a white background."""
    n[0] += 1
    lines = t.split("|")
    w = 6.3 * max(len(s) for s in lines) + 6
    h = 15 * len(lines)
    x0 = x - w / 2 if align == "center" else (x - w if align == "right" else x)
    v(f"t{n[0]}", "<br>".join(html.escape(s) for s in lines),
      f"text;html=1;fontSize=11;align={align};verticalAlign=middle;labelBackgroundColor=#FFFFFF;spacing=0;" + FONT,
      x0, y - h / 2, w, h)
    LABS.append((x0, y - h / 2, x0 + w, y + h / 2, t.replace("|", " ")))


def cy_at(x, side):  # circle y at x (side -1 = top, +1 = bottom)
    return CY + side * math.sqrt(R * R - (x - CX) ** 2)


def cx_at(y, side):  # circle x at y (side -1 = left, +1 = right)
    return CX + side * math.sqrt(R * R - (y - CY) ** 2)


def edge(src, tgt, pts):
    """Arrow src -> tgt through absolute points; first point lies on src, last on tgt."""
    n[0] += 1
    def frac(cell, pt):
        x, y, w, h = geo[cell]
        return (pt[0] - x) / w, (pt[1] - y) / h
    ex, ey = frac(src, pts[0])
    nx, ny = frac(tgt, pts[-1])
    st = ("endArrow=block;endFill=1;endSize=5;html=1;rounded=0;strokeColor=#4A5568;strokeWidth=1.1;" + FONT +
          f"exitX={ex:.4f};exitY={ey:.4f};exitDx=0;exitDy=0;exitPerimeter=0;"
          f"entryX={nx:.4f};entryY={ny:.4f};entryDx=0;entryDy=0;entryPerimeter=0;")
    for a, b in zip(pts, pts[1:]):
        SEGS.append((n[0], (a[0], a[1], b[0], b[1])))
    way = "".join(f'<mxPoint x="{x:.1f}" y="{y:.1f}"/>' for x, y in pts[1:-1])
    way = f'<Array as="points">{way}</Array>' if way else ""
    cells.append(f'<mxCell id="e{n[0]}" value="" style="{st}" edge="1" parent="1" source="{src}" target="{tgt}">'
                 f'<mxGeometry relative="1" as="geometry">{way}</mxGeometry></mxCell>')


ACT = "rounded=0;html=1;whiteSpace=wrap;fillColor=#EEF3FB;strokeColor=#6F7FA0;strokeWidth=1.2;fontSize=13;fontStyle=1;fontColor=#1F2D4D;" + FONT
EXT = "rounded=0;html=1;whiteSpace=wrap;fillColor=#F1F5EC;strokeColor=#7F8F72;strokeWidth=1.2;fontSize=13;fontStyle=1;fontColor=#1F2D4D;" + FONT


def box(key, text, x, cy, w, style):
    geo[key] = (x, cy - BH / 2, w, BH)
    v(key, text, style, *geo[key])


geo["sys"] = (CX - R, CY - R, 2 * R, 2 * R)
v("sys", "<b>LumiGap<br>System</b>",
  "ellipse;html=1;whiteSpace=wrap;fillColor=#E3EDFA;strokeColor=#5B6B8C;strokeWidth=1.5;fontSize=26;fontColor=#1F2D4D;" + FONT,
  *geo["sys"])

# ---------------------------------------------------------------- left: user roles
# Administrator: elbow into the top of the circle
box("admin", "Administrator", LX0, 110, LX1 - LX0, ACT)
xa, xb = CX - 110, CX - 130
edge("admin", "sys", [(LX1, 100), (xa, 100), (xa, cy_at(xa, -1))])
edge("sys", "admin", [(xb, cy_at(xb, -1)), (xb, 120), (LX1, 120)])
label((LX1 + xb) / 2, 100, "Moderation / verification / ingestion")
label((LX1 + xb) / 2, 120, "Audit / pipeline status / reports")

for k, name, y, inn, out in [
    ("guest", "Guest", 250, "Search queries", "Papers / trends / public posts"),
    ("user", "Student / Researcher", 310, "Queries / projects / manuscripts / orders", "Reports / gaps / reviews / credits"),
    ("lect", "Lecturer (not verified)", 370, "Profile / position evidence", "Verification status"),
    ("vlect", "Verified Lecturer", 430, "Mentoring / reviews / gap validation", "Requests / manuscripts to review"),
]:
    box(k, name, LX0, y, LX1 - LX0, ACT)
    edge(k, "sys", [(LX1, y - 10), (cx_at(y - 10, -1), y - 10)])
    edge("sys", k, [(cx_at(y + 10, -1), y + 10), (LX1, y + 10)])
    label((LX1 + cx_at(y, -1)) / 2, y - 10, inn)
    label((LX1 + cx_at(y, -1)) / 2, y + 10, out)


def bottom_left(k, name, y, out, inn, x_out, x_in):
    """External box on the left below the circle; x_out < x_in keeps the two elbows from crossing."""
    box(k, name, LX0, y, LX1 - LX0, EXT)
    edge("sys", k, [(x_out, cy_at(x_out, 1)), (x_out, y - 10), (LX1, y - 10)])
    edge(k, "sys", [(LX1, y + 10), (x_in, y + 10), (x_in, cy_at(x_in, 1))])
    label((LX1 + x_out) / 2, y - 10, out)
    label((LX1 + x_in) / 2, y + 10, inn)


bottom_left("transl", "LibreTranslate (optional)", 530, "Titles / abstracts", "Translated text", CX - 110, CX - 90)
bottom_left("store", "R2 / Cloudinary (optional)", 600, "Uploaded files", "Stored files", CX - 70, CX - 50)

# ---------------------------------------------------------------- top: Google straight down, ORCID with an elbow
box("google", "Google OAuth / OIDC", CX - 85, 60, 190, EXT)
gx0, gx1 = CX - 10, CX + 30
edge("sys", "google", [(gx0, cy_at(gx0, -1)), (gx0, 80)])
edge("google", "sys", [(gx1, 80), (gx1, cy_at(gx1, -1))])
label(gx0, 100, "Sign-in|request")
label(gx1, 132, "Identity|token")

box("orcid", "ORCID", RX0, 110, RW, EXT)
ox_out, ox_in = CX + 125, CX + 145
edge("sys", "orcid", [(ox_out, cy_at(ox_out, -1)), (ox_out, 100), (RX0, 100)])
edge("orcid", "sys", [(RX0, 120), (ox_in, 120), (ox_in, cy_at(ox_in, -1))])
label((RX0 + ox_out) / 2, 100, "Authorization request")
label((RX0 + ox_in) / 2, 120, "ORCID iD / public record")

# ---------------------------------------------------------------- right: straight pairs (upper = data out, lower = data in)
for k, name, y, out, inn in [
    ("openalex", "OpenAlex", 270, "Metadata queries", "Works / authors / topics"),
    ("crossref", "Crossref", 328, "DOIs / references", "DOI metadata / retractions"),
    ("ccf", "ccf-deadlines dataset", 386, None, "Deadlines / CORE, CCF ranks"),
    ("llm", "LLM providers", 442, "Prompts / paper excerpts", "Generated text / embeddings"),
]:
    box(k, name, RX0, y, RW, EXT)
    if out:
        edge("sys", k, [(cx_at(y - 10, 1), y - 10), (RX0, y - 10)])
        edge(k, "sys", [(RX0, y + 10), (cx_at(y + 10, 1), y + 10)])
        label((RX0 + cx_at(y, 1)) / 2, y - 10, out)
        label((RX0 + cx_at(y, 1)) / 2, y + 10, inn)
    else:
        edge(k, "sys", [(RX0, y), (cx_at(y, 1), y)])
        label((RX0 + cx_at(y, 1)) / 2, y, inn)


def bottom_right(k, name, y, out, inn, x_out, x_in):
    """External box on the right below the circle; x_out > x_in keeps the two elbows from crossing."""
    box(k, name, RX0, y, RW, EXT)
    edge("sys", k, [(x_out, cy_at(x_out, 1)), (x_out, y - 10), (RX0, y - 10)])
    edge(k, "sys", [(RX0, y + 10), (x_in, y + 10), (x_in, cy_at(x_in, 1))])
    label((RX0 + x_out) / 2, y - 10, out)
    label((RX0 + x_in) / 2, y + 10, inn)


bottom_right("payos", "PayOS", 530, "Payment-link request", "Signed payment webhook", CX + 100, CX + 80)
bottom_right("github", "GitHub (optional)", 600, "Manuscript files", "Manuscript files", CX + 60, CX + 40)

# ---------------------------------------------------------------- bottom: outbound notifications
sx, px = CX - 20, CX + 20
box("smtp", "SMTP e-mail (Brevo)", sx - 145, 670, 155, EXT)
box("push", "Push: FCM / Expo", px - 10, 670, 155, EXT)
edge("sys", "smtp", [(sx, cy_at(sx, 1)), (sx, 650)])
edge("sys", "push", [(px, cy_at(px, 1)), (px, 650)])
label(sx - 5, 632, "Notification e-mails", "right")
label(px + 5, 632, "Push notifications", "left")


# ---------------------------------------------------------------- layout check
def cross(a, b):
    (x1, y1, x2, y2), (x3, y3, x4, y4) = a, b
    d = (x2 - x1) * (y4 - y3) - (y2 - y1) * (x4 - x3)
    if abs(d) < 1e-9:
        return False
    t = ((x3 - x1) * (y4 - y3) - (y3 - y1) * (x4 - x3)) / d
    u = ((x3 - x1) * (y2 - y1) - (y3 - y1) * (x2 - x1)) / d
    return 0.01 < t < 0.99 and 0.01 < u < 0.99


def seg_in(sg, r, m=1):
    x0, y0, x1, y1 = sg
    for i in range(81):
        x, y = x0 + (x1 - x0) * i / 80, y0 + (y1 - y0) * i / 80
        if r[0] + m < x < r[2] - m and r[1] + m < y < r[3] - m:
            return True
    return False


problems = []
for i, (ea, a) in enumerate(SEGS):
    for eb, b in SEGS[i + 1:]:
        if ea != eb and cross(a, b):
            problems.append(f"cross e{ea} e{eb}")
for lb in LABS:
    mx, my = (lb[0] + lb[2]) / 2, (lb[1] + lb[3]) / 2
    for e, sg in SEGS:
        own = (abs(sg[1] - sg[3]) < 0.5 and abs(sg[1] - my) < 1) or (abs(sg[0] - sg[2]) < 0.5 and abs(sg[0] - mx) < 1)
        if not own and seg_in(sg, lb):
            problems.append(f"label '{lb[4]}' on e{e}")
    for k, g in geo.items():
        if not (lb[2] <= g[0] or lb[0] >= g[0] + g[2] or lb[3] <= g[1] or lb[1] >= g[1] + g[3]):
            if k != "sys" or math.hypot(max(abs(mx - CX) - (lb[2] - lb[0]) / 2, 0), max(abs(my - CY) - (lb[3] - lb[1]) / 2, 0)) < R:
                problems.append(f"label '{lb[4]}' on {k}")
boxes = [(k, g) for k, g in geo.items() if k != "sys"]
for i, (ka, a) in enumerate(boxes):
    for kb, b in boxes[i + 1:]:
        if not (a[0] + a[2] <= b[0] or b[0] + b[2] <= a[0] or a[1] + a[3] <= b[1] or b[1] + b[3] <= a[1]):
            problems.append(f"boxes overlap {ka} / {kb}")
for i, a in enumerate(LABS):
    for b in LABS[i + 1:]:
        if not (a[2] <= b[0] or a[0] >= b[2] or a[3] <= b[1] or a[1] >= b[3]):
            problems.append(f"labels overlap '{a[4]}' / '{b[4]}'")
print("problems:", len(problems), *problems, sep="\n  ", file=sys.stderr)

os.makedirs(OUT, exist_ok=True)
xml = ('<mxfile host="app.diagrams.net"><diagram id="R1_Context_Diagram_Compact" name="Context diagram"><mxGraphModel dx="1300" dy="760" grid="0" page="0">'
       "<root>" + "".join(cells) + "</root></mxGraphModel></diagram></mxfile>")
path = os.path.join(OUT, "R1_Context_Diagram_Compact.drawio")
open(path, "w", encoding="utf8").write(xml)
print(path)
