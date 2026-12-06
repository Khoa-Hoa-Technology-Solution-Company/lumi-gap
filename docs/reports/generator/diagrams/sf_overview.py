"""Web screen-flow overview: one box per detailed screen flow (1a..4). Links between boxes are the screens each
detailed flow draws as 'screen drawn in another diagram' (fill #F1ECF8), with the direction and label of the edge
in that flow. Layout chosen so that no two links cross. Usage: python sf_overview.py out.drawio"""
import sys, html
W, H = 290, 170
X = [70, 530, 990]
Y = [70, 340, 610, 880]
GL, GR = 35, X[2] + W + 35                      # outer lanes
G01, G12 = X[0] + W + 85, X[1] + W + 85         # lanes between the columns
G = {  # id: (col, row, title, screens, entry)
    "3a": (1, 0, "Forum and communities", "UI-26 to UI-28", "header Community menu"),
    "1b": (0, 1, "Sign-in, registration and onboarding", "UI-06 to UI-09, UI-23", "guest routes"),
    "1a": (1, 1, "Public discovery and academic profiles", "UI-01 to UI-05, UI-29, UI-59", "Home; header Explore menu"),
    "2a": (2, 1, "Reports, research gaps and paper tools", "UI-11, UI-16 to UI-19, UI-24, UI-25", "header Workspace, Explore, Paper Tools"),
    "4": (0, 2, "Administration console", "UI-34, UI-60, UI-61", "/admin [administrator]"),
    "1c": (1, 2, "Account, notifications and bookmarks", "UI-11 to UI-15", "header user menu and bell"),
    "2b": (2, 2, "Research projects", "UI-20 to UI-22", "header Workspace menu"),
    "3b": (2, 3, "Submissions, peer review and academic support", "UI-30 to UI-33", "header Workspace menu"),
}
FIG = {"1a": "1(a)", "1b": "1(b)", "1c": "1(c)", "2a": "2(a)", "2b": "2(b)", "3a": "3(a)", "3b": "3(b)", "4": "4"}
SX, SY = X[0] + W / 2, Y[0] + 75
E = [  # (from, to, label, exit, entry, waypoints)
    ("S", "1b", "private route,<br>not signed in", (.5, 1), (.5, 0), ()),
    ("S", "1a", "public route", (1, .5), (0, .2), ((G01, SY), (G01, Y[1] + H * .2))),
    ("1b", "1a", "sign-in succeeds<br>[member]", (1, .55), (0, .55), ()),
    ("1b", "4", "sign-in succeeds<br>[administrator]", (.5, 1), (.5, 0), ()),
    ("1b", "2b", "project invitation (UI-23)", (0, .5), (1, .5), ((GL, Y[1] + H * .5), (GL, Y[3] + H + 45), (GR, Y[3] + H + 45), (GR, Y[2] + H * .5))),
    ("1a", "3a", "Visit<br>communities", (.3, 0), (.3, 1), ()),
    ("3a", "1a", "author<br>profile", (.7, 1), (.7, 0), ()),
    ("1a", "2a", "explore gaps;<br>reports citing paper", (1, .3), (0, .3), ()),
    ("2a", "1a", "open paper", (0, .65), (1, .65), ()),
    ("1c", "1a", "open bookmark", (.5, 0), (.5, 1), ()),
    ("1c", "4", "Admin home;<br>notification", (0, .5), (1, .5), ()),
    ("1c", "2a", "open bookmark<br>(report)", (1, .15), (0, .88), ((G12, Y[2] + H * .15), (G12, Y[1] + H * .88))),
    ("1c", "2b", "notification", (1, .5), (0, .5), ()),
    ("1c", "3b", "notification", (1, .85), (0, .5), ((G12, Y[2] + H * .85), (G12, Y[3] + H * .5))),
    ("2b", "2a", "open report;<br>gaps from AI chat", (.5, 0), (.5, 1), ()),
    ("2b", "3b", "submissions<br>tab", (.3, 1), (.3, 0), ()),
    ("3b", "2b", "open<br>manuscript", (.7, 0), (.7, 1), ()),
]
c = ['<mxfile><diagram id="R3_ScreenFlow_0_Web_Overview" name="Web overview"><mxGraphModel dx="1600" dy="1000" grid="0" page="0"><root><mxCell id="0"/><mxCell id="1" parent="0"/>']
def v(i, val, st, x, y, w, h):
    c.append(f'<mxCell id="{i}" value="{html.escape(val)}" style="{st}" vertex="1" parent="1"><mxGeometry x="{x}" y="{y}" width="{w}" height="{h}" as="geometry"/></mxCell>')
v("title", "<b>Screen flow - Web application overview</b>", "text;html=1;fontSize=26;align=left;fontFamily=Arial;", 0, -10, 1000, 40)
v("S", "", "ellipse;fillColor=#1B2A3A;strokeColor=#1B2A3A;", SX - 17, SY - 17, 34, 34)
v("Sl", "Entry point", "text;html=1;fontSize=18;align=left;fontFamily=Arial;", SX - 125, SY - 15, 110, 30)
for k, (cx, r, t, ui, entry) in G.items():
    lab = (f'<b>{t}</b><br><span style="font-size:17px">{ui}</span><br><i style="font-size:17px">{entry}</i>'
           f'<br><span style="font-size:16px;color:#2F6DB5">detail: Screen flow {FIG[k]}</span>')
    fill = "#FFF4DE" if k == "1c" else "#DCEAFB"
    v("G" + k, lab, f"rounded=1;arcSize=8;whiteSpace=wrap;html=1;fillColor={fill};strokeColor=#2F6DB5;strokeWidth=2;fontSize=20;fontFamily=Arial;verticalAlign=middle;spacing=6;", X[cx], Y[r], W, H)
for n, (a, b, lab, ex, en, pts) in enumerate(E):
    st = ("edgeStyle=orthogonalEdgeStyle;rounded=1;html=1;endArrow=block;endFill=1;strokeColor=#4A5A6A;strokeWidth=2;fontSize=17;"
          "fontFamily=Arial;labelBackgroundColor=#FFFFFF;")
    st += f"exitX={ex[0]};exitY={ex[1]};exitDx=0;exitDy=0;entryX={en[0]};entryY={en[1]};entryDx=0;entryDy=0;"
    src = "S" if a == "S" else "G" + a
    pts_xml = "".join(f'<mxPoint x="{p[0]}" y="{p[1]}"/>' for p in pts)
    arr = f'<Array as="points">{pts_xml}</Array>' if pts else ""
    c.append(f'<mxCell id="e{n}" value="{html.escape(lab)}" style="{st}" edge="1" parent="1" source="{src}" target="G{b}">'
             f'<mxGeometry relative="1" as="geometry">{arr}</mxGeometry></mxCell>')
v("legend", "Box = group of web screens, drawn in full in the screen flow named in the box. Arrow = link between screens of two groups, taken from the detailed flows. [ ] = route-guard condition. Once signed in, the header menus reach every group.",
  "text;html=1;whiteSpace=wrap;fontSize=17;align=left;fontFamily=Arial;fontColor=#4A5A6A;", 0, Y[3] + H + 75, GR + 10, 60)
c.append("</root></mxGraphModel></diagram></mxfile>")
open(sys.argv[1], "w", encoding="utf8").write("".join(c))
