"""Screen flow of the Flutter mobile app (go_router routes in apps/flutter_mobile/lib/core/router/app_router.dart)."""
import os, sys, html
import fitz

OUT = sys.argv[1]
W, H = 1500, 1150
s = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" font-family="Arial">',
     f'<rect width="{W}" height="{H}" fill="white"/>',
     f'<text x="{W/2}" y="40" font-size="24" font-weight="bold" text-anchor="middle">Screen flow: LumiGap mobile app (Flutter)</text>']


def esc(t):
    return html.escape(t)


# Mobile screen ids of Report 3, section 5 (MOBILE_UI)
UIID = {"/splash": "UI-38", "/login": "UI-38", "/register": "UI-38", "/forgot-password": "UI-38", "/": "UI-39", "/explore": "UI-40", "/keyword/:keyword": "UI-40",
        "/search": "UI-41", "/paper/:id": "UI-42", "/trends": "UI-43", "/reports": "UI-44", "/report/:id": "UI-44", "/gaps": "UI-45", "/projects": "UI-46",
        "/project/:id": "UI-46", "inside project detail": "UI-46", "/bookmarks": "UI-47", "/notifications": "UI-48", "/rankings": "UI-49", "/profile": "UI-50",
        "/account": "UI-50", "/my-papers": "UI-51", "/submit-paper": "UI-51", "/admin/sync": "UI-52", "/community": "UI-53", "/communities/:slug": "UI-53",
        "/forum/post/:id": "UI-54", "/forum/new, /forum/edit": "UI-54", "/invitations/:token": "UI-55", "/reviews": "UI-56", "/review-requests/:id": "UI-56", "/onboarding": "UI-63", "/submissions": "UI-64", "/academics/:userId": "UI-65", "/credits": "UI-66", "/conferences": "UI-67"}


def box(x, y, w, h, title, sub="", fill="#EAF1FB", stroke="#2E75B6", bold=True):
    if sub in UIID:
        sub = f"{UIID[sub]} · {sub}"
    s.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="10" fill="{fill}" stroke="{stroke}" stroke-width="1.6"/>')
    s.append(f'<text x="{x+w/2}" y="{y+(24 if sub else h/2+5)}" font-size="15" text-anchor="middle" font-weight="{"bold" if bold else "normal"}">{esc(title)}</text>')
    if sub:
        s.append(f'<text x="{x+w/2}" y="{y+44}" font-size="12" text-anchor="middle" fill="#444">{esc(sub)}</text>')
    return (x, y, w, h)


def arrow(x1, y1, x2, y2, label=""):
    s.append(f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="#44546A" stroke-width="1.6"/>')
    import math
    a = math.atan2(y2 - y1, x2 - x1)
    p = [(x2 - 12 * math.cos(a) + 5 * math.sin(a), y2 - 12 * math.sin(a) - 5 * math.cos(a)), (x2 - 12 * math.cos(a) - 5 * math.sin(a), y2 - 12 * math.sin(a) + 5 * math.cos(a))]
    s.append(f'<polygon points="{x2},{y2} {p[0][0]:.1f},{p[0][1]:.1f} {p[1][0]:.1f},{p[1][1]:.1f}" fill="#44546A"/>')
    if label:
        s.append(f'<text x="{(x1+x2)/2+6}" y="{(y1+y2)/2-6}" font-size="12" fill="#7A2E0E">{esc(label)}</text>')


# authentication column
box(30, 90, 200, 60, "Splash", "/splash")
box(30, 200, 200, 60, "Login", "/login")
box(30, 300, 200, 60, "Register", "/register")
box(30, 400, 200, 60, "Forgot password", "/forgot-password")
box(30, 530, 200, 62, "Onboarding", "/onboarding")
s.append('<line x1="230" y1="230" x2="250" y2="230" stroke="#44546A" stroke-width="1.6"/>')
s.append('<line x1="250" y1="230" x2="250" y2="561" stroke="#44546A" stroke-width="1.6"/>')
arrow(250, 561, 230, 561)
s.append('<text x="244" y="512" font-size="12" text-anchor="end" fill="#7A2E0E">new account</text>')
arrow(130, 150, 130, 200, "no session")
arrow(130, 260, 130, 300)
arrow(130, 360, 130, 400)
# shell with 5 tabs
s.append('<rect x="290" y="80" width="1180" height="90" rx="12" fill="#FFF4E5" stroke="#C55A11" stroke-width="1.6"/>')
s.append('<text x="880" y="102" font-size="14" text-anchor="middle" fill="#7A2E0E" font-weight="bold">App shell: bottom navigation with 5 tabs</text>')
tabs = [("Home", "/"), ("Explore", "/explore"), ("Projects", "/projects"), ("Community", "/community"), ("Profile", "/profile")]
tx = [300, 535, 770, 1005, 1240]
for (t, p), x in zip(tabs, tx):
    box(x, 112, 215, 50, t, p, fill="#FFFFFF", stroke="#C55A11")
arrow(230, 120, 320, 135)
s.append('<text x="236" y="112" font-size="12" fill="#7A2E0E">signed in</text>')
arrow(230, 230, 290, 150)
children = {
    0: [("Reports", "/reports"), ("Report detail", "/report/:id"), ("Research gaps", "/gaps"), ("Notifications", "/notifications")],
    1: [("Search", "/search"), ("Keyword", "/keyword/:keyword"), ("Paper detail", "/paper/:id"), ("Trends", "/trends"), ("Conferences", "/conferences")],
    2: [("Project detail", "/project/:id"), ("Team chat (SSE)", "inside project detail"), ("Project invitation", "/invitations/:token"), ("Review center", "/reviews"), ("Review request", "/review-requests/:id")],
    3: [("Community detail", "/communities/:slug"), ("Forum post", "/forum/post/:id"), ("New / edit post", "/forum/new, /forum/edit"), ("Public profile", "/academics/:userId")],
    4: [("Account", "/account"), ("Bookmarks", "/bookmarks"), ("Rankings", "/rankings"), ("My papers", "/my-papers"), ("Submit paper", "/submit-paper"), ("Submissions", "/submissions"), ("Credits & usage", "/credits"), ("Admin sync (admin only)", "/admin/sync")],
}
for i, items in children.items():
    x = tx[i]
    tx0 = x + 14
    last = 210 + (len(items) - 1) * 95 + 31
    s.append(f'<line x1="{x+125}" y1="162" x2="{x+125}" y2="186" stroke="#44546A" stroke-width="1.6"/>')
    s.append(f'<line x1="{tx0}" y1="186" x2="{x+125}" y2="186" stroke="#44546A" stroke-width="1.6"/>')
    s.append(f'<line x1="{tx0}" y1="186" x2="{tx0}" y2="{last}" stroke="#44546A" stroke-width="1.6"/>')
    for j, (t, p) in enumerate(items):
        y = 210 + j * 95
        box(x + 34, y, 185, 62, t, p, bold=False)
        arrow(tx0, y + 31, x + 34, y + 31)
s.append(f'<text x="30" y="{H-40}" font-size="13" fill="#555">Links to screens that the mobile app does not have (for example the manuscript editor, credit top-up, mentor workspace) open the web app at WEB_ORIGIN (default https://lumigap.io.vn). Child screens are grouped under the tab they are usually opened from.</text>')
s.append(f'<text x="30" y="{H-18}" font-size="13" fill="#555">Source: apps/flutter_mobile/lib/core/router/app_router.dart on main 7e66d811. They are top-level routes, so most can also be opened from other screens.</text>')
s.append("</svg>")
p = os.path.join(OUT, "R3_ScreenFlow_Mobile.svg")
open(p, "w", encoding="utf8").write("\n".join(s))
fitz.open("pdf", fitz.open(p).convert_to_pdf())[0].get_pixmap(dpi=120).save(os.path.join(OUT, "R3_ScreenFlow_Mobile.png"))
print("ok")
