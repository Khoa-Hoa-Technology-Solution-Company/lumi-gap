"""UML component diagram and UML deployment diagram for LumiGap (SVG -> PNG)."""
import os, sys, html
import fitz

OUT = sys.argv[1]


def esc(t):
    return html.escape(t)


class Svg:
    def __init__(self, w, h, title):
        self.w, self.h = w, h
        self.s = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}" font-family="Arial">',
                  f'<rect width="{w}" height="{h}" fill="white"/>',
                  f'<text x="{w/2}" y="40" font-size="24" font-weight="bold" text-anchor="middle">{esc(title)}</text>']

    def text(self, x, y, t, size=14, anchor="middle", weight="normal", color="#1A1A1A", italic=False):
        lines = t.split("\n")
        lh = size * 1.22
        y0 = y - (len(lines) - 1) * lh / 2
        for i, l in enumerate(lines):
            st = ' font-style="italic"' if italic else ""
            self.s.append(f'<text x="{x:.1f}" y="{y0+i*lh+size*0.35:.1f}" font-size="{size}" text-anchor="{anchor}" font-weight="{weight}" fill="{color}"{st}>{esc(l)}</text>')

    def component(self, x, y, w, h, name, sub="", fill="#EAF1FB", stroke="#2E75B6", stereo="«component»"):
        self.s.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="{fill}" stroke="{stroke}" stroke-width="1.8"/>')
        ix, iy = x + w - 30, y + 10  # UML component icon
        self.s.append(f'<rect x="{ix}" y="{iy}" width="18" height="22" fill="white" stroke="{stroke}"/>')
        self.s.append(f'<rect x="{ix-5}" y="{iy+4}" width="10" height="5" fill="white" stroke="{stroke}"/><rect x="{ix-5}" y="{iy+13}" width="10" height="5" fill="white" stroke="{stroke}"/>')
        self.text(x + w / 2, y + 20, stereo, 12, color="#555")
        self.text(x + w / 2, y + 42, name, 15, weight="bold")
        if sub:
            self.text(x + w / 2, y + 42 + 16 + (sub.count("\n") * 7.5), sub, 12, color="#333")
        return (x, y, w, h)

    def cylinder(self, x, y, w, h, name, sub="", fill="#FFF4E5", stroke="#C55A11", stereo="«database»"):
        ry = 14
        self.s.append(f'<path d="M{x},{y+ry} L{x},{y+h-ry} A{w/2},{ry} 0 0 0 {x+w},{y+h-ry} L{x+w},{y+ry}" fill="{fill}" stroke="{stroke}" stroke-width="1.8"/>')
        self.s.append(f'<ellipse cx="{x+w/2}" cy="{y+ry}" rx="{w/2}" ry="{ry}" fill="{fill}" stroke="{stroke}" stroke-width="1.8"/>')
        self.text(x + w / 2, y + 2 * ry + 14, stereo, 12, color="#555")
        self.text(x + w / 2, y + 2 * ry + 36, name, 15, weight="bold")
        if sub:
            self.text(x + w / 2, y + 2 * ry + 36 + 16 + (sub.count("\n") * 7.5), sub, 12, color="#333")

    def lollipop(self, x, y, dx, dy, label, lpos, stroke="#2E75B6"):
        """Provided interface: stick from the component edge (x, y) to a circle at (x+dx, y+dy)."""
        cx, cy = x + dx, y + dy
        self.s.append(f'<line x1="{x}" y1="{y}" x2="{cx}" y2="{cy}" stroke="{stroke}" stroke-width="1.8"/>')
        self.s.append(f'<circle cx="{cx}" cy="{cy}" r="8" fill="white" stroke="{stroke}" stroke-width="1.8"/>')
        self.text(lpos[0], lpos[1], label, 11, color="#1F4E79", weight="bold")

    def node(self, x, y, w, h, name, stereo="«device»", fill="#F7F7F7"):
        d = 12
        self.s.append(f'<polygon points="{x},{y+d} {x+d},{y} {x+w+d},{y} {x+w+d},{y+h-d} {x+w},{y+h} {x},{y+h}" fill="#DDDDDD" stroke="#555"/>')
        self.s.append(f'<rect x="{x}" y="{y+d}" width="{w}" height="{h-d}" fill="{fill}" stroke="#555" stroke-width="1.6"/>')
        self.s.append(f'<line x1="{x+w}" y1="{y+d}" x2="{x+w+d}" y2="{y}" stroke="#555"/>')
        self.text(x + w / 2, y + d + 18, stereo, 12, color="#555")
        self.text(x + w / 2, y + d + 38, name, 15, weight="bold")

    def artifact(self, x, y, w, h, name, sub=""):
        self.s.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="white" stroke="#2E75B6" stroke-width="1.4"/>')
        self.text(x + w / 2, y + 15, "«container»", 11, color="#555")
        self.text(x + w / 2, y + 33, name, 13, weight="bold")
        if sub:
            self.text(x + w / 2, y + 51, sub, 11, color="#333")

    def line(self, pts, label="", dashed=False, arrow=True, lpos=None, color="#44546A", open_head=False):
        d = " ".join(f"{a:.1f},{b:.1f}" for a, b in pts)
        da = ' stroke-dasharray="7,5"' if dashed else ""
        self.s.append(f'<polyline points="{d}" fill="none" stroke="{color}" stroke-width="1.7"{da}/>')
        if arrow:
            (x1, y1), (x2, y2) = pts[-2], pts[-1]
            import math
            a = math.atan2(y2 - y1, x2 - x1)
            p1 = (x2 - 13 * math.cos(a) + 6 * math.sin(a), y2 - 13 * math.sin(a) - 6 * math.cos(a))
            p2 = (x2 - 13 * math.cos(a) - 6 * math.sin(a), y2 - 13 * math.sin(a) + 6 * math.cos(a))
            if open_head:
                self.s.append(f'<polyline points="{p1[0]:.1f},{p1[1]:.1f} {x2:.1f},{y2:.1f} {p2[0]:.1f},{p2[1]:.1f}" fill="none" stroke="{color}" stroke-width="1.7"/>')
            else:
                self.s.append(f'<polygon points="{x2:.1f},{y2:.1f} {p1[0]:.1f},{p1[1]:.1f} {p2[0]:.1f},{p2[1]:.1f}" fill="{color}"/>')
        if label:
            lx, ly = lpos if lpos else ((pts[0][0] + pts[-1][0]) / 2, (pts[0][1] + pts[-1][1]) / 2 - 10)
            self.text(lx, ly, label, 12, color="#7A2E0E")

    def save(self, name, dpi=120):
        self.s.append("</svg>")
        p = os.path.join(OUT, name + ".svg")
        open(p, "w", encoding="utf8").write("\n".join(self.s))
        pdf = fitz.open("pdf", fitz.open(p).convert_to_pdf())
        pdf[0].get_pixmap(dpi=dpi).save(os.path.join(OUT, name + ".png"))


# ---------------- component diagram
# Layout keeps lines from crossing: the two hubs (REST API above, workers below) reach the shared blocks,
# which sit in one row between them; API lines run above the row, worker lines below it.
def dep(pts, label="", **kw):
    c.line(pts, label, dashed=True, open_head=True, **kw)


c = Svg(1640, 900, "LumiGap: UML component diagram (runtime blocks)")
# system boundary: the components the team builds and runs; external services stay outside (component diagram rules)
c.s.append('<rect x="22" y="52" width="1327" height="800" rx="6" fill="none" stroke="#1F4E79" stroke-width="1.6" stroke-dasharray="10,6"/>')
c.text(34, 840, "«system» LumiGap", 13, anchor="start", weight="bold", color="#1F4E79")
c.component(40, 70, 300, 110, "Web client (SPA)", "React 18, Vite; served by nginx")
c.component(40, 195, 300, 100, "Mobile app", "Flutter (Dart), Riverpod, go_router,\nDio; Android and iOS")
c.component(560, 70, 480, 190, "REST API", "Express 5, /api/v1: auth, validation,\nbusiness services, Prisma;\nws + Yjs collaboration gateway")
c.component(560, 700, 480, 130, "Background workers", "14 BullMQ worker processes: report, gaps,\nai-jobs, embedding, sync, ingest,\ntrend forecast, manuscript compile, ...")
ROW_Y, ROW_H, BW = 420, 130, 240
X = [50, 312, 574, 836, 1098, 1360]
CX = [x + BW / 2 for x in X]
DS = dict(fill="#FFF4E5", stroke="#C55A11")
c.cylinder(X[0], ROW_Y, BW, ROW_H, "PostgreSQL 16 + pgvector", "system of record,\nvector search", **DS)
c.component(X[1], ROW_Y, BW, ROW_H, "Redis 7", "BullMQ queues, cache,\nheartbeats", stereo="«datastore»", **DS)
c.component(X[2], ROW_Y, BW, ROW_H, "File storage", "local volume, R2 (S3 API)\nor Cloudinary", stereo="«datastore»", **DS)
c.component(X[3], ROW_Y, BW, ROW_H, "AI reviewer service", "Python 3.12, FastAPI;\nSQLite")
c.component(X[4], ROW_Y, BW, ROW_H, "LaTeX compiler", "sandboxed compile\nservice")
c.component(X[5], ROW_Y, BW, ROW_H, "External services", "LLM providers (Gemini, Ollama,\nuser keys), OpenAlex, Crossref,\nPayOS, Google OIDC, ORCID, SMTP,\nGitHub, LibreTranslate, ccf-deadlines,\nFCM / Expo push",
            fill="#F5F5F5", stroke="#666", stereo="«external»")
TOP, BOT = ROW_Y, ROW_Y + ROW_H
# clients -> API
# provided interfaces of the REST API (lollipops) and the clients that depend on them (sockets drawn as dashed dependencies)
c.lollipop(560, 100, -30, 0, "WSS /collab", (505, 82))
c.lollipop(560, 200, -30, 0, "REST /api/v1", (512, 182))
dep([(340, 100), (522, 100)], "WSS Yjs updates, async", lpos=(410, 117))
dep([(340, 150), (470, 150), (470, 200), (522, 200)], "HTTPS JSON, sync", lpos=(405, 137))
dep([(340, 245), (470, 245), (470, 200), (522, 200)], "HTTPS JSON + SSE", lpos=(405, 262))
# API -> shared blocks (above the row)
dep([(600, 260), (600, 310), (CX[0], 310), (CX[0], TOP)], "SQL (Prisma), sync", lpos=(CX[0] + 75, 328))
c.lollipop(CX[1], TOP, 0, -26, "BullMQ queues", (CX[1] + 58, TOP - 26))
dep([(640, 260), (640, 350), (CX[1], 350), (CX[1], TOP - 34)], "enqueue jobs, async", lpos=(CX[1] + 85, 338))
dep([(CX[2], 260), (CX[2], TOP)], "files (S3 API)", lpos=(CX[2] + 52, 395))
dep([(CX[3], 260), (CX[3], TOP)], "HTTP + X-Internal-Key\n(review, format), sync", lpos=(CX[3] + 82, 380))
dep([(1040, 110), (CX[5], 110), (CX[5], TOP)], "HTTPS (LLM, OpenAlex, Crossref, PayOS, OIDC), sync", lpos=(1190, 97))
# workers -> shared blocks (below the row)
dep([(560, 790), (CX[0], 790), (CX[0], BOT)], "SQL (Prisma)", lpos=(CX[0] + 50, 610))
dep([(600, 700), (600, 620), (CX[1], 620), (CX[1], BOT)], "consume jobs", lpos=(CX[1] + 55, 590))
dep([(CX[3], 700), (CX[3], BOT)], "HTTP pre-review", lpos=(CX[3] - 58, 660))
dep([(1010, 700), (1010, 620), (CX[4], 620), (CX[4], BOT)], "HTTP compile", lpos=(CX[4] + 52, 590))
dep([(1040, 790), (CX[5], 790), (CX[5], BOT)], "HTTPS (LLM, OpenAlex, SMTP, FCM / Expo, ccf-deadlines)", lpos=(CX[5] - 190, 812))
c.text(40, 870, "Dashed arrow = dependency, from the caller; circle = provided interface. sync = request/response; async = queued job or event stream. Source: code on main 843652a3 (docker-compose.yml, deploy/vps, apps/*).", 13, anchor="start", color="#555")
c.save("R4_Component_Diagram")

# ---------------- deployment diagram (production on one Azure VM, deploy/vps + GitHub Actions)
d = Svg(1560, 1120, "LumiGap: UML deployment diagram (production on one Azure VM)")
# clients and CI on the left
d.node(30, 90, 260, 140, "User workstation")
d.artifact(60, 155, 200, 60, "Web browser", "https://lumigap.io.vn")
d.node(30, 270, 260, 150, "Mobile device", stereo="«device» Android / iOS")
d.artifact(60, 345, 200, 60, "LumiGap mobile app", "Flutter; API_BASE_URL")
d.node(30, 470, 260, 150, "GitHub Actions runner", stereo="«execution environment»")
d.artifact(60, 545, 200, 60, "deploy-azure.yml", "typecheck, then SSH")
# the VM
d.node(360, 80, 1170, 760, "Azure virtual machine (Ubuntu Server 24.04 LTS)", stereo="«device»  «execution environment: Docker Engine + Docker Compose»")
d.artifact(390, 160, 250, 70, "caddy", "caddy:2-alpine; 80, 443; Let's Encrypt")
d.text(515, 262, "lumigap.io.vn: /api/* -> backend,\nother paths -> web\napi.lumigap.io.vn -> backend", 12)
d.artifact(700, 150, 240, 64, "web", "lumigap-web; nginx serves the SPA")
d.artifact(700, 250, 240, 64, "backend", "lumigap-backend; node dist/server.js")
d.artifact(1000, 150, 240, 64, "postgres", "pgvector 0.8.1, PostgreSQL 16")
d.artifact(1000, 250, 240, 64, "redis", "redis:7-alpine")
d.artifact(1270, 150, 230, 64, "ai-reviewer", "lumigap-ai-reviewer; FastAPI")
d.artifact(1270, 250, 230, 64, "migrate, jwt-keys", "one-shot containers per deploy")
d.text(945, 372, "14 worker containers (lumigap-backend image, BullMQ) and the isolated LaTeX compiler:", 14, weight="bold")
wk = ["sync", "embedding", "paper-analysis", "tagging", "report", "gaps", "ai-jobs", "notifications",
      "community-summary", "topic-backfill", "corpus-validation", "openalex-ingest", "trend-forecast", "manuscript-compile"]
for i, n in enumerate(wk):
    x = 390 + (i % 4) * 280
    y = 395 + (i // 4) * 66
    d.artifact(x, y, 255, 56, f"worker-{n}", "")
d.artifact(390 + 2 * 280, 395 + 3 * 66, 535, 62, "manuscript-compiler", "lumigap-tex:2022; isolated network, read-only")
d.text(945, 676, "Volumes: postgres-data, redis-data, backend-uploads, ai-reviewer-data, shared-storage-*, caddy-data.", 13, color="#333")
d.text(945, 700, "Host cron: deploy/vps/backup-db.sh runs pg_dump every day and keeps the last 7 dumps.", 13, color="#333")
d.text(945, 735, "Not started on the VM: LibreTranslate (profile translation; TRANSLATION_PROVIDER=gemini) and seed (profile seed).", 13, color="#9C3D10")
d.text(945, 790, "deploy/vps/deploy.sh: git pull --ff-only, then docker compose -f docker-compose.yml -f deploy/vps/docker-compose.vps.yml up -d --build", 12, color="#333")
# external services below
d.node(360, 900, 1170, 140, "External services", stereo="«external system»")
d.text(945, 985, "Google Gemini / LLM providers, OpenAlex, Crossref, PayOS, Google OIDC, ORCID, SMTP, FCM / Expo push, Cloudflare R2, GitHub, ccf-deadlines", 13)
# links (no crossings: clients enter caddy from the left, CI enters the VM border, VM -> external goes straight down)
d.line([(260, 185), (390, 185)], "HTTPS 443", lpos=(325, 172))
d.line([(260, 375), (325, 375), (325, 215), (390, 215)], "HTTPS 443 (api)", lpos=(160, 440))
d.line([(260, 575), (360, 575)], "SSH (forced command:\ndeploy.sh)", lpos=(312, 640))
d.line([(640, 180), (700, 180)], "", arrow=True)
d.line([(640, 205), (670, 205), (670, 282), (700, 282)], "", arrow=True)
d.line([(940, 282), (1000, 282)], "", arrow=True)
d.line([(940, 262), (970, 262), (970, 182), (1000, 182)], "", arrow=True)
d.line([(945, 840), (945, 900)], "HTTPS (workers and backend)", lpos=(1050, 870))
d.text(30, 1090, "Source: deploy/vps (docker-compose.vps.yml, Caddyfile, deploy.sh, backup-db.sh), docker-compose.yml and .github/workflows/deploy-azure.yml on main 843652a3. The Jenkinsfile is kept but is not used by this deployment.", 12, anchor="start", color="#555")
d.save("R4_Deployment_Diagram")
print("ok")
