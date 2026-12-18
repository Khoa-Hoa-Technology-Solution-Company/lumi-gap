"""Context diagram (one black-box system, external entities, data flows) -> .svg, .drawio, .png.
Layout: user roles on the left, external systems on the right, the system as one box in the middle.
Each entity has an upper arrow (data sent to LumiGap) and a lower arrow (data sent by LumiGap)."""
import os, sys, html
import fitz

OUT = sys.argv[1]
os.makedirs(OUT, exist_ok=True)
W, H = 1900, 1420
SX0, SX1, SY0, SY1 = 620, 1080, 80, 1270  # bounding box of the system ellipse (Wiegers: one circle or ellipse)
CX, CY, RXE, RYE = (SX0 + SX1) / 2, (SY0 + SY1) / 2, (SX1 - SX0) / 2, (SY1 - SY0) / 2


def ellipse_x(y, side):
    import math
    t = max(0.0, 1 - ((y - CY) / RYE) ** 2)
    return CX - RXE * math.sqrt(t) if side == "L" else CX + RXE * math.sqrt(t)
BOXW, BOXH = 230, 66

LEFT = [  # name, label, data into LumiGap, data out of LumiGap (roles as in Report 3 section 2 and the permission checks)
    ("guest", "Guest", "search queries", "papers, trends,\npublic forum posts"),
    ("user", "Student / Researcher", "queries, project data,\nmanuscripts, payment orders", "reports, research gaps,\nreview results, credit balance"),
    ("lect", "Lecturer\n(position not verified)", "profile, position\nevidence", "verification status"),
    ("vlect", "Verified Lecturer", "mentor decisions, reviews,\ngap validations", "mentoring requests,\nreview requests, manuscripts"),
    ("admin", "Administrator", "moderation, verification\ndecisions, ingestion jobs", "audit records, pipeline\nstatus, content reports"),
]
RIGHT = [
    ("openalex", "OpenAlex", "works, authors, topics", "metadata queries"),
    ("crossref", "Crossref", "DOI metadata, retractions", "DOIs, references"),
    ("ccf", "ccf-deadlines dataset", "deadlines, CORE / CCF ranks", None),
    ("llm", "LLM providers", "generated text, embeddings", "prompts, paper excerpts"),
    ("payos", "PayOS", "signed payment webhook", "payment-link request"),
    ("google", "Google OAuth / OIDC", "identity token", "sign-in request"),
    ("orcid", "ORCID", "ORCID iD, public record", "authorization request"),
    ("smtp", "SMTP e-mail (Brevo)", None, "notification e-mails"),
    ("push", "Push: FCM, Expo", None, "push notifications"),
    ("github", "GitHub (optional)", "manuscript files", "manuscript files"),
    ("transl", "LibreTranslate (optional)", "translated text", "titles and abstracts"),
    ("store", "R2 / Cloudinary (optional)", "stored files", "uploaded files"),
]
svg = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" font-family="Arial">',
       f'<rect width="{W}" height="{H}" fill="white"/>',
       f'<text x="{W/2}" y="52" font-size="28" font-weight="bold" text-anchor="middle">Context diagram: LumiGap</text>']
cells = ['<mxCell id="0"/>', '<mxCell id="1" parent="0"/>']
IN_C, OUT_C = "#1F4E79", "#9C3D10"
n_e = [0]


def esc(t):
    return html.escape(t)


def text(x, y, t, size=15, anchor="middle", weight="normal", color="#1A1A1A", valign="mid"):
    lines = t.split("\n")
    lh = size * 1.22
    if valign == "mid":
        y0 = y - (len(lines) - 1) * lh / 2
    elif valign == "bottom":  # last line baseline area ends at y
        y0 = y - (len(lines) - 1) * lh
    else:
        y0 = y
    for i, l in enumerate(lines):
        svg.append(f'<text x="{x:.1f}" y="{y0 + i*lh + size*0.35:.1f}" font-size="{size}" text-anchor="{anchor}" '
                   f'font-weight="{weight}" fill="{color}">{esc(l)}</text>')


def arrow(x1, y, x2, color):
    svg.append(f'<line x1="{x1:.1f}" y1="{y:.1f}" x2="{x2 - (14 if x2 > x1 else -14):.1f}" y2="{y:.1f}" stroke="{color}" stroke-width="2.2"/>')
    d = 1 if x2 > x1 else -1
    svg.append(f'<polygon points="{x2:.1f},{y:.1f} {x2-16*d:.1f},{y-7:.1f} {x2-16*d:.1f},{y+7:.1f}" fill="{color}"/>')


def edge_cell(src, tgt, label, color, y):
    n_e[0] += 1
    cells.append(f'<mxCell id="e{n_e[0]}" value="{esc(label).replace(chr(10), "&lt;br&gt;")}" style="endArrow=block;endFill=1;html=1;'
                 f'strokeColor={color};fontColor={color};fontSize=13;labelBackgroundColor=#FFFFFF;strokeWidth=2;" edge="1" '
                 f'parent="1" source="{'ent_' + src if src != 'sys' else src}" target="{'ent_' + tgt if tgt != 'sys' else tgt}"><mxGeometry relative="1" as="geometry"/></mxCell>')


def column(items, cx, side):
    n = len(items)
    top, bot = 110, 1240  # rows stay where the ellipse is wide
    step = (bot - top) / n
    for i, (key, lab, inn, out) in enumerate(items):
        cy = top + step * (i + 0.5)
        x0 = cx - BOXW / 2
        fill, stroke, tag = (("#FFF2CC", "#D6B656", "[User role]") if side == "L" else ("#F5F5F5", "#666666", "[External system]"))
        svg.append(f'<rect x="{x0:.1f}" y="{cy-BOXH/2:.1f}" width="{BOXW}" height="{BOXH}" rx="9" fill="{fill}" stroke="{stroke}" stroke-width="2"/>')
        text(cx, cy - 9, lab, 17, weight="bold")
        svg.append(f'<text x="{cx:.1f}" y="{cy+BOXH/2-10:.1f}" font-size="13" text-anchor="middle" fill="#555">{tag}</text>')
        cells.append(f'<mxCell id="ent_{key}" value="&lt;b&gt;{esc(lab).replace(chr(10), "&lt;br&gt;")}&lt;/b&gt;&lt;br&gt;{tag}" '
                     f'style="rounded=1;whiteSpace=wrap;html=1;fillColor={fill};strokeColor={stroke};strokeWidth=2;fontSize=14;" '
                     f'vertex="1" parent="1"><mxGeometry x="{x0:.0f}" y="{cy-BOXH/2:.0f}" width="{BOXW}" height="{BOXH}" as="geometry"/></mxCell>')
        bx = cx + BOXW / 2 if side == "L" else cx - BOXW / 2
        ya, yb = cy - 11, cy + 11
        sx = ellipse_x(cy, side)  # arrows end on the ellipse outline
        mid = (bx + sx) / 2
        if inn:
            arrow(bx, ya if out else cy, sx, IN_C)
            text(mid, (ya if out else cy) - 10, inn, 16, color=IN_C, valign="bottom")
            edge_cell(key, "sys", inn, IN_C, ya)
        if out:
            arrow(sx, yb if inn else cy, bx, OUT_C)
            text(mid, (yb if inn else cy) + 20, out, 16, color=OUT_C, valign="top")
            edge_cell("sys", key, out, OUT_C, yb)


svg.append(f'<ellipse cx="{CX}" cy="{CY}" rx="{RXE}" ry="{RYE}" fill="#DAE8FC" stroke="#6C8EBF" stroke-width="3"/>')
text((SX0 + SX1) / 2, (SY0 + SY1) / 2 - 30, "LumiGap", 30, weight="bold")
text((SX0 + SX1) / 2, (SY0 + SY1) / 2 + 40, "research-support" + chr(10) + "platform" + chr(10) + "[System, one" + chr(10) + "black box]", 16)
cells.append(f'<mxCell id="sys" value="&lt;b&gt;LumiGap&lt;/b&gt;&lt;br&gt;research-support platform&lt;br&gt;[System, one black box]" '
             f'style="ellipse;whiteSpace=wrap;html=1;fillColor=#DAE8FC;strokeColor=#6C8EBF;strokeWidth=3;fontSize=20;" '
             f'vertex="1" parent="1"><mxGeometry x="{SX0}" y="{SY0}" width="{SX1-SX0}" height="{SY1-SY0}" as="geometry"/></mxCell>')
column(LEFT, 130, "L")
column(RIGHT, W - 130, "R")
ly = H - 100
svg.append(f'<rect x="60" y="{ly}" width="24" height="16" fill="#FFF2CC" stroke="#D6B656"/><text x="92" y="{ly+13}" font-size="14">User role</text>')
svg.append(f'<rect x="200" y="{ly}" width="24" height="16" fill="#F5F5F5" stroke="#666"/><text x="232" y="{ly+13}" font-size="14">External system</text>')
svg.append(f'<line x1="400" y1="{ly+8}" x2="450" y2="{ly+8}" stroke="{IN_C}" stroke-width="2.2"/><text x="460" y="{ly+13}" font-size="14" fill="{IN_C}">data sent to LumiGap</text>')
svg.append(f'<line x1="640" y1="{ly+8}" x2="690" y2="{ly+8}" stroke="{OUT_C}" stroke-width="2.2"/><text x="700" y="{ly+13}" font-size="14" fill="{OUT_C}">data sent by LumiGap</text>')
svg.append(f'<text x="60" y="{ly+40}" font-size="14" fill="#555">Arrows carry data, not actions. Users work through the web app or the mobile app. Internal parts (clients, API, workers,</text>')
svg.append(f'<text x="60" y="{ly+60}" font-size="14" fill="#555">AI reviewer, compiler, database, queue) are inside the black box and not shown. Source: code on main 843652a3.</text>')
svg.append("</svg>")
open(os.path.join(OUT, "R1_Context_Diagram.svg"), "w", encoding="utf8").write("\n".join(svg))
xml = ('<mxfile host="app.diagrams.net"><diagram name="Context diagram" id="ctx"><mxGraphModel dx="1600" dy="1000" grid="1" '
       f'gridSize="10" page="1" pageWidth="{W}" pageHeight="{H}"><root>' + "".join(cells) + "</root></mxGraphModel></diagram></mxfile>")
open(os.path.join(OUT, "R1_Context_Diagram.drawio"), "w", encoding="utf8").write(xml)
doc = fitz.open(os.path.join(OUT, "R1_Context_Diagram.svg"))
pdf = fitz.open("pdf", doc.convert_to_pdf())
pdf[0].get_pixmap(dpi=144).save(os.path.join(OUT, "R1_Context_Diagram.png"))
print("ok")
