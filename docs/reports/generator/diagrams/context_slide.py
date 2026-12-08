"""Context diagram for the slides (circle in the middle, actors on the left, external systems around it) -> .drawio.
Same entities and data flows as context_diagram.py (Report 1), checked against the code on main c7e109ae.
The system is one black box; every arrow carries data, not an action. Usage: python context_slide.py outdir"""
import html
import math
import os
import sys

OUT = sys.argv[1] if len(sys.argv) > 1 else "."
FONT = "fontFamily=Arial;"
CX, CY, R = 760, 450, 225
BW, BH = 190, 50
GAP = 12  # half distance between the two arrows of one entity
cells = ['<mxCell id="0"/>', '<mxCell id="1" parent="0"/>']
n = [0]


def v(i, val, st, x, y, w, h):
    cells.append(f'<mxCell id="{i}" value="{html.escape(val)}" style="{st}" vertex="1" parent="1">'
                 f'<mxGeometry x="{x:.1f}" y="{y:.1f}" width="{w:.1f}" height="{h:.1f}" as="geometry"/></mxCell>')


def label(x, y, t, align="center"):
    n[0] += 1
    w = 7.0 * len(t) + 8
    x0 = x - w / 2 if align == "center" else (x - w if align == "right" else x)
    v(f"t{n[0]}", t, f"text;html=1;fontSize=12;align={align};verticalAlign=middle;labelBackgroundColor=#FFFFFF;spacing=0;" + FONT,
      x0, y - 9, w, 18)


def circle_x(y, side):
    return CX + side * math.sqrt(max(0.0, R * R - (y - CY) ** 2))


def circle_y(x, side):
    return CY + side * math.sqrt(max(0.0, R * R - (x - CX) ** 2))


def edge(src, tgt, p, q):
    """Straight arrow from point p (on src) to point q (on tgt); exit/entry are given as fractions of each bounding box."""
    n[0] += 1
    def frac(cell, pt):
        x, y, w, h = cell
        return (pt[0] - x) / w, (pt[1] - y) / h
    ex, ey = frac(geo[src], p)
    nx, ny = frac(geo[tgt], q)
    st = ("endArrow=block;endFill=1;endSize=6;html=1;rounded=0;strokeColor=#44546A;strokeWidth=1.3;" + FONT +
          f"exitX={ex:.4f};exitY={ey:.4f};exitDx=0;exitDy=0;exitPerimeter=0;entryX={nx:.4f};entryY={ny:.4f};entryDx=0;entryDy=0;entryPerimeter=0;")
    cells.append(f'<mxCell id="e{n[0]}" value="" style="{st}" edge="1" parent="1" source="{src}" target="{tgt}">'
                 f'<mxGeometry relative="1" as="geometry"/></mxCell>')


geo = {"sys": (CX - R, CY - R, 2 * R, 2 * R)}
v("sys", "<b>LumiGap</b><br><span style=\"font-size:15px\">research-support platform</span>",
  "ellipse;html=1;whiteSpace=wrap;fillColor=#E3EDFA;strokeColor=#6C8EBF;strokeWidth=2;fontSize=28;fontColor=#1F2D4D;" + FONT,
  *geo["sys"])

ACT = "rounded=0;html=1;whiteSpace=wrap;fillColor=#EEF3FB;strokeColor=#6F7FA0;strokeWidth=1.3;fontSize=14;fontStyle=1;" + FONT
EXT = "rounded=0;html=1;whiteSpace=wrap;fillColor=#F1F5EC;strokeColor=#7F8F72;strokeWidth=1.3;fontSize=14;fontStyle=1;" + FONT


def box(key, text, cx, cy, style, w=BW):
    geo[key] = (cx - w / 2, cy - BH / 2, w, BH)
    v(key, text, style, *geo[key])


# ---------------------------------------------------------------- user roles (left): upper arrow = data in, lower = data out
LEFT = [
    ("guest", "Guest", "Search queries", "Papers / trends / public posts"),
    ("user", "Student / Researcher", "Queries / projects / manuscripts / orders", "Reports / gaps / reviews / credits"),
    ("lect", "Lecturer (not verified)", "Profile / position evidence", "Verification status"),
    ("vlect", "Verified Lecturer", "Mentoring / reviews / gap validation", "Requests / manuscripts to review"),
    ("admin", "Administrator", "Moderation / verification / ingestion", "Audit / pipeline status / reports"),
]
LX = 150
for i, (k, name, inn, out) in enumerate(LEFT):
    y = 280 + i * 76
    box(k, name, LX, y, ACT, w=210)
    bx = geo[k][0] + geo[k][2]
    yi, yo = y - GAP, y + GAP
    edge(k, "sys", (bx, yi), (circle_x(yi, -1), yi))
    edge("sys", k, (circle_x(yo, -1), yo), (bx, yo))
    mid = (bx + circle_x(y, -1)) / 2
    label(mid, yi, inn)
    label(mid, yo, out)

# ---------------------------------------------------------------- external systems (right): upper arrow = data out, lower = data in
RIGHT = [
    ("openalex", "OpenAlex", "Metadata queries", "Works / authors / topics"),
    ("crossref", "Crossref", "DOIs / references", "DOI metadata / retractions"),
    ("ccf", "ccf-deadlines dataset", None, "Deadlines / CORE, CCF ranks"),
    ("llm", "LLM providers", "Prompts / paper excerpts", "Generated text / embeddings"),
    ("payos", "PayOS", "Payment-link request", "Signed payment webhook"),
    ("github", "GitHub (optional)", "Manuscript files", "Manuscript files"),
]
RX = 1340
for i, (k, name, out, inn) in enumerate(RIGHT):
    y = 280 + i * 62
    box(k, name, RX, y, EXT, w=220)
    bx = geo[k][0]
    yo, yi = y - GAP, y + GAP
    if out and inn:
        edge("sys", k, (circle_x(yo, 1), yo), (bx, yo))
        edge(k, "sys", (bx, yi), (circle_x(yi, 1), yi))
        mid = (bx + circle_x(y, 1)) / 2
        label(mid, yo, out)
        label(mid, yi, inn)
    else:
        edge(k, "sys", (bx, y), (circle_x(y, 1), y))
        label((bx + circle_x(y, 1)) / 2, y, inn)

# ---------------------------------------------------------------- top and bottom: arrow pairs pointing at the circle centre
def radial(k, name, bx, by, w, out, inn):
    box(k, name, bx, by, EXT, w=w)
    x0, y0, bw, bh = geo[k]
    dx, dy = bx - CX, by - CY
    d = math.hypot(dx, dy)
    ux, uy = dx / d, dy / d
    px, py = -uy, ux                      # perpendicular
    edge_y = y0 + bh if by < CY else y0   # side of the box that faces the circle
    flows = [(out, True, -GAP), (inn, False, GAP)] if out and inn else [(out or inn, bool(out), 0)]
    mids = []
    for i, (text, is_out, off) in enumerate(flows):
        sx, sy = CX + ux * R + px * off, CY + uy * R + py * off
        t = (edge_y - sy) / uy
        ex, ey = sx + ux * t, edge_y
        if is_out:
            edge("sys", k, (sx, sy), (ex, ey))
        else:
            edge(k, "sys", (ex, ey), (sx, sy))
        mids.append(((sx + ex) / 2, (sy + ey) / 2, text))
    if len(mids) == 1:
        label(*mids[0])
    else:  # a label on each side of the pair, so neither covers the other arrow
        mids.sort()
        label(mids[0][0] - 8, mids[0][1], mids[0][2], "right")
        label(mids[1][0] + 8, mids[1][1], mids[1][2], "left")


radial("google", "Google OAuth / OIDC", 560, 95, 200, "Sign-in request", "Identity token")
radial("orcid", "ORCID", 960, 95, 200, "Authorization request", "ORCID iD / public record")
radial("smtp", "SMTP e-mail (Brevo)", 420, 835, 200, "Notification e-mails", None)
radial("push", "Push: FCM / Expo", 650, 835, 190, "Push notifications", None)
radial("transl", "LibreTranslate (optional)", 880, 835, 220, "Titles / abstracts", "Translated text")
radial("store", "R2 / Cloudinary (optional)", 1120, 835, 220, "Uploaded files", "Stored files")

v("title", "<b>Context diagram: LumiGap</b>", "text;html=1;fontSize=18;align=left;verticalAlign=middle;" + FONT, 30, 20, 400, 30)
v("note", "Arrows carry data, not actions. Users work through the web app or the mobile app; everything inside LumiGap (API, workers, "
          "AI reviewer, LaTeX compiler, database, queue) is one black box. Source: code on main c7e109ae (08/12/2026).",
  "text;html=1;whiteSpace=wrap;fontSize=12;align=left;verticalAlign=top;fontColor=#555555;" + FONT, 30, 880, 1420, 40)

os.makedirs(OUT, exist_ok=True)
xml = ('<mxfile host="app.diagrams.net"><diagram id="R1_Context_Diagram_Slide" name="Context diagram"><mxGraphModel dx="1600" dy="900" grid="0" page="0">'
       "<root>" + "".join(cells) + "</root></mxGraphModel></diagram></mxfile>")
path = os.path.join(OUT, "R1_Context_Diagram_Slide.drawio")
open(path, "w", encoding="utf8").write(xml)
print(path)
