"""UML sequence diagram: LumiGap Agent proposes an action, the user confirms it (main fc7b4d98).
Sources: agent.service.ts (sendMessage, resolveAction), agent.tools.ts (executeAgentTool, proposeAction, runConfirmedAction)."""
import html, os, sys
import fitz

OUT = sys.argv[1]
P = [("U", "User", True), ("W", "Web client\n(agent chat)", False), ("A", "agentService\n(REST API)", False), ("M", "AI model\nprovider", False),
     ("T", "agent.tools", False), ("S", "projectService\n(own access check)", False), ("D", "PostgreSQL", False)]
# (from, to, label, dashed) | ("note", text) | ("frame", label)
MSG = [
    ("frame", "1. Propose: the agent never changes data while it answers"),
    ("U", "W", "ask: \"create a project on X\"", False),
    ("W", "A", "POST /agent/messages {message, clientKey}", False),
    ("A", "D", "store user message (unique per clientKey)", False),
    ("A", "M", "prompt + rules + memories + tool list", False),
    ("M", "A", "tool call create_project(args)", True),
    ("A", "T", "executeAgentTool -> proposeAction", False),
    ("T", "D", "insert agent_actions: PENDING, expiresAt = now + 30 min", False),
    ("T", "A", "awaiting_user_confirmation", True),
    ("A", "M", "tool result", False),
    ("M", "A", "answer text", True),
    ("A", "D", "store assistant message with actionIds", False),
    ("A", "W", "answer + action card (Confirm / Reject)", True),
    ("frame", "2. Confirm: the action runs as the confirming user"),
    ("U", "W", "press Confirm", False),
    ("W", "A", "POST /agent/actions/:id/confirm", False),
    ("A", "D", "claim: PENDING -> CONFIRMED (only one caller wins)", False),
    ("A", "T", "runConfirmedAction(tool, args, userId, role)", False),
    ("T", "S", "assertResearchWorkflowAccess; createProject", False),
    ("S", "D", "insert project owned by the user", False),
    ("T", "A", "\"The project was created.\" + link", True),
    ("A", "D", "store \"Done: ...\" message", False),
    ("A", "W", "action CONFIRMED + message", True),
    ("note", "Already handled -> HTTP 409; past expiresAt -> EXPIRED, nothing runs; the service refuses -> FAILED with the reason, nothing changed."),
]
X0, DX, TOP, ROW = 90, 205, 70, 34
xs = {p[0]: X0 + i * DX for i, p in enumerate(P)}
W = X0 + (len(P) - 1) * DX + 110
rows = sum(2 if m[0] in ("frame", "note") else 1 for m in MSG)
H = TOP + 80 + rows * ROW
e = html.escape
s = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" font-family="Segoe UI, Arial, sans-serif">',
     f'<rect width="{W}" height="{H}" fill="#fff"/>',
     '<defs><marker id="a" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="9" markerHeight="9" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#4A5A6A"/></marker>'
     '<marker id="o" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="9" markerHeight="9" orient="auto"><path d="M0,0 L10,5 L0,10" fill="none" stroke="#4A5A6A" stroke-width="1.4"/></marker></defs>',
     f'<text x="{W/2}" y="32" text-anchor="middle" font-size="18" font-weight="700" fill="#1B2A3A">Sequence: LumiGap Agent proposes an action and the user confirms it (FR-80)</text>']
for key, name, actor in P:
    x = xs[key]
    lines = name.split("\n")
    s.append(f'<line x1="{x}" y1="{TOP+50}" x2="{x}" y2="{H-30}" stroke="#9AA8B6" stroke-dasharray="5,4"/>')
    if actor:
        s += [f'<circle cx="{x}" cy="{TOP+2}" r="9" fill="#fff" stroke="#1B2A3A" stroke-width="1.6"/>',
              f'<line x1="{x}" y1="{TOP+11}" x2="{x}" y2="{TOP+28}" stroke="#1B2A3A" stroke-width="1.6"/>',
              f'<line x1="{x-11}" y1="{TOP+17}" x2="{x+11}" y2="{TOP+17}" stroke="#1B2A3A" stroke-width="1.6"/>',
              f'<line x1="{x}" y1="{TOP+28}" x2="{x-9}" y2="{TOP+40}" stroke="#1B2A3A" stroke-width="1.6"/>',
              f'<line x1="{x}" y1="{TOP+28}" x2="{x+9}" y2="{TOP+40}" stroke="#1B2A3A" stroke-width="1.6"/>',
              f'<text x="{x}" y="{TOP+56}" text-anchor="middle" font-size="13" fill="#1B2A3A">{e(name)}</text>']
    else:
        s.append(f'<rect x="{x-88}" y="{TOP-10}" width="176" height="56" rx="8" fill="#DCE8F6" stroke="#2F6DB5" stroke-width="1.6"/>')
        for j, ln in enumerate(lines):
            s.append(f'<text x="{x}" y="{TOP+14+j*17-(len(lines)-1)*8}" text-anchor="middle" font-size="13" font-weight="{700 if j == 0 else 400}" fill="#1B2A3A">{e(ln)}</text>')
y = TOP + 90
n = 0
for m in MSG:
    if m[0] == "frame":
        y += 8
        s.append(f'<rect x="20" y="{y-16}" width="{W-40}" height="26" fill="#F2F6FB" stroke="#2F6DB5" stroke-width="1"/>')
        s.append(f'<text x="30" y="{y+2}" font-size="13" font-weight="700" fill="#2F6DB5">{e(m[1])}</text>')
        y += ROW + 4
        continue
    if m[0] == "note":
        s.append(f'<rect x="{xs["A"]-60}" y="{y-14}" width="{xs["D"]-xs["A"]+120}" height="44" fill="#FFF8E1" stroke="#C9A227"/>')
        words, line, out = m[1].split(), "", []
        for w in words:
            if len(line) + len(w) > 150:
                out.append(line); line = w
            else:
                line = (line + " " + w).strip()
        out.append(line)
        for j, ln in enumerate(out):
            s.append(f'<text x="{xs["A"]-50}" y="{y+4+j*17}" font-size="12.5" fill="#1B2A3A">{e(ln)}</text>')
        y += 2 * ROW
        continue
    a, b, label, dashed = m
    n += 1
    x1, x2 = xs[a], xs[b]
    sg = 1 if x2 > x1 else -1
    end = x2 - sg * 2
    if dashed:
        xx = x1
        while (end - xx) * sg > 0:
            nx = xx + sg * 7
            if (end - nx) * sg < 0: nx = end
            s.append(f'<line x1="{xx}" y1="{y}" x2="{nx}" y2="{y}" stroke="#4A5A6A" stroke-width="1.4"/>')
            xx = nx + sg * 5
        s.append(f'<polyline points="{end-sg*11},{y-6} {end},{y} {end-sg*11},{y+6}" fill="none" stroke="#4A5A6A" stroke-width="1.4"/>')
    else:
        s.append(f'<line x1="{x1}" y1="{y}" x2="{end}" y2="{y}" stroke="#4A5A6A" stroke-width="1.4"/>')
        s.append(f'<polygon points="{end-sg*11},{y-6} {end},{y} {end-sg*11},{y+6}" fill="#4A5A6A"/>')
    tx = (x1 + x2) / 2
    txt = f"{n}: {label}"
    tw = len(txt) * 6.4 + 10
    s.append(f'<rect x="{tx-tw/2}" y="{y-21}" width="{tw}" height="17" fill="#fff"/>')
    s.append(f'<text x="{tx}" y="{y-8}" text-anchor="middle" font-size="12.5" fill="#1B2A3A">{e(txt)}</text>')
    y += ROW
s.append("</svg>")
svg = os.path.join(OUT, "R4_Agent_Seq_Action.svg")
open(svg, "w", encoding="utf8").write("".join(s))
fitz.open("pdf", fitz.open(svg).convert_to_pdf())[0].get_pixmap(dpi=144).save(os.path.join(OUT, "R4_Agent_Seq_Action.png"))
print("ok", W, H)
