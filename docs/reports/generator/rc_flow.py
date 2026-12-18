"""Evaluation flowchart for the research component (RQ-1)."""
import os, sys, html, math
import fitz

OUT = sys.argv[1]
W, H = 1930, 520
s = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" font-family="Arial">',
     f'<rect width="{W}" height="{H}" fill="white"/>',
     f'<text x="{W/2}" y="38" font-size="22" font-weight="bold" text-anchor="middle">Evaluation design for RQ-1: which checks raise the share of genuine gap candidates?</text>']


def box(x, y, w, h, t, kind="p"):
    if kind == "d":
        s.append(f'<polygon points="{x+w/2},{y} {x+w},{y+h/2} {x+w/2},{y+h} {x},{y+h/2}" fill="#FFF4E5" stroke="#C55A11" stroke-width="1.6"/>')
    elif kind == "t":
        s.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{h/2}" fill="#E2EFDA" stroke="#548235" stroke-width="1.6"/>')
    else:
        s.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="#EAF1FB" stroke="#2E75B6" stroke-width="1.6"/>')
    lines = t.split("\n")
    for i, l in enumerate(lines):
        s.append(f'<text x="{x+w/2}" y="{y+h/2+(i-(len(lines)-1)/2)*17+5}" font-size="14" text-anchor="middle">{html.escape(l)}</text>')


def arrow(x1, y1, x2, y2, lab=""):
    s.append(f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="#44546A" stroke-width="1.6"/>')
    a = math.atan2(y2 - y1, x2 - x1)
    p = [(x2 - 12 * math.cos(a) + 5 * math.sin(a), y2 - 12 * math.sin(a) - 5 * math.cos(a)), (x2 - 12 * math.cos(a) - 5 * math.sin(a), y2 - 12 * math.sin(a) + 5 * math.cos(a))]
    s.append(f'<polygon points="{x2},{y2} {p[0][0]:.1f},{p[0][1]:.1f} {p[1][0]:.1f},{p[1][1]:.1f}" fill="#44546A"/>')
    if lab:
        s.append(f'<text x="{(x1+x2)/2+5}" y="{(y1+y2)/2-6}" font-size="12" fill="#7A2E0E">{html.escape(lab)}</text>')


def label(x, y, t):
    s.append(f'<text x="{x}" y="{y}" font-size="12" fill="#7A2E0E">{html.escape(t)}</text>')


def line(x1, y1, x2, y2):
    s.append(f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="#44546A" stroke-width="1.6"/>')


box(20, 220, 170, 80, "Start: topic list\n(TBD, proposed 20\ncomputing topics)", "t")
box(220, 220, 170, 80, "Fix evidence packs\nand thresholds\n(not tuned)")
for lab, y in [("A: LLM only\n(baseline)", 90), ("B: A + local test", 230), ("C: B + global veto", 370)]:
    box(440, y, 180, 70, f"Run configuration\n{lab}")
    arrow(390, 260, 440, y + 35)
    arrow(620, y + 35, 670, 260)
box(670, 220, 170, 80, "Pool and shuffle\ncandidates (blind)")
box(880, 220, 160, 80, "Two labellers:\ngenuine / not\n(Cohen's kappa)")
box(1070, 205, 120, 110, "Labels\nagree?", "d")
box(1070, 390, 120, 60, "Supervisor\ndecides")
box(1230, 215, 190, 90, "Precision per\nconfiguration\n(95% bootstrap CI)")
box(1450, 165, 260, 190, "Check raises precision,\nCIs do not overlap,\n>= half of genuine\ncandidates kept?", "d")
box(1740, 110, 160, 70, "Keep the check\n(record in ADR)", "t")
box(1740, 340, 160, 70, "Not shown to help\n(record result)", "t")
arrow(190, 260, 220, 260)
arrow(840, 260, 880, 260)
arrow(1040, 260, 1070, 260)
arrow(1190, 260, 1230, 260)
label(1196, 250, "yes")
arrow(1130, 315, 1130, 390)
label(1137, 360, "no")
line(1190, 420, 1325, 420)
arrow(1325, 420, 1325, 305)
arrow(1420, 260, 1450, 260)
line(1580, 165, 1580, 145)
arrow(1580, 145, 1740, 145)
label(1620, 138, "yes")
line(1580, 355, 1580, 375)
arrow(1580, 375, 1740, 375)
label(1620, 396, "no")
s.append(f'<text x="30" y="{H-20}" font-size="13" fill="#555">Metric: precision = genuine candidates / candidates kept, per configuration. Decision criterion fixed before the run (Research Component, section 4). Algorithms: Report 4, section 3.3.</text>')
s.append("</svg>")
p = os.path.join(OUT, "RC_Evaluation_Flow.svg")
open(p, "w", encoding="utf8").write("\n".join(s))
fitz.open("pdf", fitz.open(p).convert_to_pdf())[0].get_pixmap(dpi=130).save(os.path.join(OUT, "RC_Evaluation_Flow.png"))
print("ok")
