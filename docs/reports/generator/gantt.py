"""Iteration Gantt chart (relative weeks) -> svg + png."""
import os, sys, html
import fitz

OUT = sys.argv[1]
W, H = 1240, 600
L, R, T = 330, 40, 90
weeks = 12
cw = (W - L - R) / weeks
ITS = [  # demo goal of each iteration (Report 2, section 3, Table 4)
    ("It1  Users sign in and search the corpus", 1, 2),
    ("It2  Role-based access works, CI green", 3, 4),
    ("It3  Search, trends and forum end to end", 5, 6),
    ("It4  WF-01 and WF-02 run end to end", 7, 8),
    ("It5  WF-03 runs end to end", 9, 10),
    ("It6  WF-04 and credit top-up; release", 11, 12),
]
# submission milestones (Report 2, section 10, Table 9)
GATES = [("R1", 1), ("M1  R2", 3), ("M2  R3", 6), ("M3  R4 + RC parts 1-4", 9), ("M4  integration", 11), ("M5  R5, R6, R7, RC results", 12)]
s = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" font-family="Arial">',
     f'<rect width="{W}" height="{H}" fill="white"/>',
     f'<text x="{W/2}" y="40" font-size="24" font-weight="bold" text-anchor="middle">LumiGap iterations and milestone gates (weeks from kick-off)</text>']
for w in range(weeks + 1):
    x = L + w * cw
    s.append(f'<line x1="{x:.1f}" y1="{T}" x2="{x:.1f}" y2="{H-60}" stroke="#DDD"/>')
    if w < weeks:
        s.append(f'<text x="{x+cw/2:.1f}" y="{T-10}" font-size="15" text-anchor="middle">W{w+1}</text>')
rh = 44
for i, (lab, a, b) in enumerate(ITS):
    y = T + 12 + i * rh
    s.append(f'<text x="{L-12}" y="{y+22}" font-size="16" text-anchor="end">{html.escape(lab)}</text>')
    s.append(f'<rect x="{L+(a-1)*cw+3:.1f}" y="{y+4}" width="{(b-a+1)*cw-6:.1f}" height="28" rx="5" fill="#9DC3E6" stroke="#2E75B6"/>')
y0 = T + 12 + len(ITS) * rh + 16
s.append(f'<text x="{L-12}" y="{y0+22}" font-size="16" font-weight="bold" text-anchor="end">Milestone gates</text>')
for i, (lab, wk) in enumerate(GATES):
    x = L + wk * cw - 4
    y = y0 + 18
    s.append(f'<polygon points="{x},{y-12} {x+12},{y} {x},{y+12} {x-12},{y}" fill="#C00000"/>')
    anchor = "end" if i == len(GATES) - 1 else ("start" if i == 0 else "middle")
    tx = x + 14 if anchor == "end" else (x - 10 if anchor == "start" else x)
    s.append(f'<text x="{tx}" y="{y+34 + (i%3)*20}" font-size="14" text-anchor="{anchor}" fill="#C00000">{html.escape(lab)}</text>')
s.append(f'<text x="40" y="{H-16}" font-size="13" fill="#555">Bars name the demo goal of each iteration; diamonds are submission gates. Calendar dates follow the Student Guide once confirmed. Review 2 was held on 05/11/2026.</text>')
s.append("</svg>")
open(os.path.join(OUT, "R2_Gantt.svg"), "w", encoding="utf8").write("\n".join(s))
pdf = fitz.open("pdf", fitz.open(os.path.join(OUT, "R2_Gantt.svg")).convert_to_pdf())
pdf[0].get_pixmap(dpi=144).save(os.path.join(OUT, "R2_Gantt.png"))
print("ok")
