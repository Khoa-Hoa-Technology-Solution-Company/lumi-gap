// LumiGap defence deck in the DevCARE layout style, with LumiGap's own visual identity.
// Usage: node build.js <out.pptx>
const path = require("path");
const fs = require("fs");
const pptxgen = require("pptxgenjs");
const sharp = require("sharp");
const React = require("react");
const RDS = require("react-dom/server");
const lu = require("react-icons/lu");

const OUT = process.argv[2] || "LumiGap_Defence_Slides_v2.pptx";
const DOCS = "D:/K9/lumi-gap-docs/docs";
const FIG = DOCS + "/reports/generator/fig/";
const SHOT = DOCS + "/reports/screenshots_demo/";
const AS = path.join(__dirname, "assets") + "/";

const C = { blue: "2F6BD8", navy: "0F1E3D", ink: "1F2937", muted: "6B7280", soft: "EAF1FB", line: "C9D7F2", amber: "E8A13A", white: "FFFFFF", grey: "F4F6FA" };
const FONT = "Calibri";
const W = 13.333, H = 7.5;

// ---------------------------------------------------------------- helpers
async function icon(name, color = "FFFFFF", px = 256) {
  const Comp = lu[name];
  if (!Comp) throw new Error("icon " + name);
  const svg = RDS.renderToStaticMarkup(React.createElement(Comp, { color: "#" + color, size: px, strokeWidth: 2 }));
  const buf = await sharp(Buffer.from(svg)).png().toBuffer();
  return "image/png;base64," + buf.toString("base64");
}
async function fit(file, x, y, w, h, align = "center") {
  const m = await sharp(file).metadata();
  const r = Math.min(w / m.width, h / m.height);
  const iw = m.width * r, ih = m.height * r;
  const ix = align === "left" ? x : x + (w - iw) / 2;
  return { path: file, x: ix, y: y + (h - ih) / 2, w: iw, h: ih };
}
const T = (o) => Object.assign({ fontFace: FONT, color: C.ink, margin: 0, valign: "top", isTextBox: true }, o);

// ---------------------------------------------------------------- deck + layouts
const pres = new pptxgen();
pres.layout = "LAYOUT_WIDE";
pres.title = "LumiGap Capstone Defence";
pres.author = "LumiGap team";
pres.theme = { headFontFace: FONT, bodyFontFace: FONT };

function masters() {
  const common = (footer) => [
    { image: { path: AS + "fpt.png", x: W - 1.95, y: 0.28, w: 1.55, h: 0.6 } },
    { image: { path: AS + "lumigap_icon.png", x: 0.45, y: H - 0.48, w: 0.24, h: 0.24 } },
    { text: { text: footer, options: { x: 0.75, y: H - 0.49, w: 4, h: 0.26, fontFace: FONT, fontSize: 10, color: C.muted, margin: 0, valign: "middle" } } },
  ];
  const num = { x: W - 1.05, y: H - 0.5, w: 0.6, h: 0.28, fontFace: FONT, fontSize: 11, color: C.blue, bold: true, align: "right" };
  pres.defineSlideMaster({
    title: "CONTENT", background: { color: C.white },
    objects: [...common("LumiGap"),
      { placeholder: { options: { name: "title", type: "title", x: 0.45, y: 0.42, w: 10.6, h: 0.75, fontFace: FONT, fontSize: 30, bold: true, color: C.navy, margin: 0, valign: "middle", align: "left" }, text: "" } }],
    slideNumber: num,
  });
  pres.defineSlideMaster({
    title: "BACKUP", background: { color: C.white },
    objects: [...common("LumiGap  /  Q&A backup"),
      { placeholder: { options: { name: "title", type: "title", x: 0.45, y: 0.42, w: 10.6, h: 0.75, fontFace: FONT, fontSize: 28, bold: true, color: C.navy, margin: 0, valign: "middle", align: "left" }, text: "" } }],
    slideNumber: num,
  });
  pres.defineSlideMaster({ title: "PLAIN", background: { color: C.white }, objects: common("LumiGap"), slideNumber: num });
}
masters();

function content(title, notes, master = "CONTENT") {
  const s = pres.addSlide({ masterName: master });
  s.addText(title, { placeholder: "title" });
  if (notes) s.addNotes(notes);
  return s;
}

// step flow: nodes on a gently waving line, labels alternate above / below
async function stepFlow(s, steps, opts = {}) {
  const n = steps.length, x0 = 1.15, x1 = W - 1.15, yMid = opts.y || 3.5, amp = 0.32, R = 0.33;
  const xs = steps.map((_, i) => x0 + (x1 - x0) * (n === 1 ? 0.5 : i / (n - 1)));
  const ys = steps.map((_, i) => yMid + (i % 2 ? -amp : amp));
  for (let i = 0; i < n - 1; i++) {
    s.addShape(pres.shapes.LINE, { x: xs[i], y: Math.min(ys[i], ys[i + 1]), w: xs[i + 1] - xs[i], h: Math.abs(ys[i + 1] - ys[i]),
      flipV: ys[i + 1] < ys[i], line: { color: C.line, width: 5 } });
  }
  const bw = Math.min(2.0, (x1 - x0) / (n - 1) * 1.6);
  for (let i = 0; i < n; i++) {
    const [label, actor, ic] = steps[i], up = i % 2 === 1, x = xs[i], y = ys[i];
    s.addShape(pres.shapes.OVAL, { x: x - R, y: y - R, w: 2 * R, h: 2 * R, fill: { color: C.blue }, line: { color: C.white, width: 2.5 } });
    s.addImage({ data: await icon(ic), x: x - 0.17, y: y - 0.17, w: 0.34, h: 0.34 });
    s.addText(String(i + 1).padStart(2, "0"), T({ x: x - 0.4, y: y - R - 0.3, w: 0.8, h: 0.26, fontSize: 11, bold: true, color: C.blue, align: "center" }));
    if (up) {
      s.addText(label, T({ x: x - bw / 2, y: y - R - 1.12, w: bw, h: 0.78, fontSize: 13.5, bold: true, color: C.navy, align: "center", valign: "bottom" }));
      s.addText(actor, T({ x: x - bw / 2, y: y + R + 0.08, w: bw, h: 0.3, fontSize: 11, color: C.muted, align: "center" }));
    } else {
      s.addText(label, T({ x: x - bw / 2, y: y + R + 0.12, w: bw, h: 0.78, fontSize: 13.5, bold: true, color: C.navy, align: "center" }));
      s.addText(actor, T({ x: x - bw / 2, y: y + R + 0.92, w: bw, h: 0.3, fontSize: 11, color: C.muted, align: "center" }));
    }
  }
  if (opts.notes) {
    let y = 5.75;
    for (const [ic, txt] of opts.notes) {
      s.addImage({ data: await icon(ic, C.amber), x: 0.95, y: y + 0.03, w: 0.26, h: 0.26 });
      s.addText(txt, T({ x: 1.32, y, w: 10.9, h: 0.34, fontSize: 13, color: C.ink, valign: "middle" }));
      y += 0.42;
    }
  }
}

function divider(numText, title, notes) {
  const s = pres.addSlide({ masterName: "PLAIN" });
  s.addText(numText, T({ x: 0.9, y: 1.7, w: 4.6, h: 3.2, fontSize: 190, bold: true, color: C.blue, valign: "middle" }));
  s.addText("WORKFLOW", T({ x: 5.6, y: 2.35, w: 6, h: 0.35, fontSize: 13, bold: true, color: C.muted, charSpacing: 2 }));
  s.addText(title, T({ x: 5.6, y: 2.8, w: 7, h: 1.6, fontSize: 36, bold: true, color: C.navy }));
  if (notes) s.addNotes(notes);
  return s;
}

function table(s, rows, x, y, w, colW, opts = {}) {
  const fs = opts.fontSize || 13;
  const data = rows.map((r, i) => r.map((c) => ({ text: c, options: i === 0
    ? { bold: true, color: C.navy, fill: { color: C.soft }, fontSize: fs }
    : { color: C.ink, fontSize: fs } })));
  s.addTable(data, { x, y, w, colW, fontFace: FONT, border: { type: "solid", pt: 0.75, color: C.line }, margin: [0.06, 0.1, 0.06, 0.1], valign: "middle", rowH: opts.rowH || 0.42 });
}

// ---------------------------------------------------------------- slides
async function build() {
  // 01 Title
  {
    const s = pres.addSlide({ masterName: "PLAIN" });
    s.addText("CAPSTONE PROJECT  /  GFA26SE61  ·  FA26SE004", T({ x: 0.6, y: 0.5, w: 7, h: 0.3, fontSize: 12, bold: true, color: C.muted, charSpacing: 1 }));
    s.addImage({ path: AS + "lumigap_icon.png", x: 0.6, y: 1.75, w: 1.05, h: 1.05 });
    s.addText("LumiGap", T({ x: 1.8, y: 1.55, w: 5.6, h: 1.45, fontSize: 80, bold: true, color: C.blue, valign: "middle" }));
    s.addText("An Intelligent Research Gap Discovery and Academic Management System for Undergraduate Researchers",
      T({ x: 0.6, y: 3.25, w: 6.2, h: 1.2, fontSize: 21, color: C.navy }));
    s.addText([{ text: "Supervisor: ", options: { bold: true } }, { text: "Mr. Trương Long" }, { text: "   ·   Fall 2026   ·   lumigap.io.vn" }],
      T({ x: 0.6, y: 4.75, w: 6.4, h: 0.35, fontSize: 14, color: C.ink }));
    const im = await fit(SHOT + "FR-14_report-setup.png", 7.25, 1.45, 5.6, 4.6);
    s.addShape(pres.shapes.RECTANGLE, { x: im.x - 0.06, y: im.y - 0.06, w: im.w + 0.12, h: im.h + 0.12, fill: { color: C.white }, line: { color: C.line, width: 1 },
      shadow: { type: "outer", color: "000000", opacity: 0.18, blur: 8, offset: 3, angle: 90 } });
    s.addImage(im);
    s.addNotes("Người nói: Lê Anh Hòa (trưởng nhóm). Giới thiệu tên đề tài đầy đủ, mã nhóm GFA26SE61, GVHD thầy Trương Long. LumiGap đang chạy tại lumigap.io.vn; ảnh bên phải là màn hình tạo báo cáo có xem trước bằng chứng.");
  }
  // 02 Team
  {
    const s = content("Project team", "Người nói: Lê Anh Hòa. Mỗi thành viên một mảng chính, lấy từ Report 1 mục 2 (mảng có nhiều dòng code nhất trên main 63a7ea51).");
    s.addText([{ text: "Supervisor: ", options: { bold: true } }, { text: "Trương Long" }], T({ x: 0.6, y: 1.45, w: 8, h: 0.35, fontSize: 16 }));
    table(s, [["No.", "Full name", "Student ID", "Role", "Main area"],
      ["1", "Lê Anh Hòa", "SE181702", "Team leader", "Research gap analysis and the Gap Closure Protocol"],
      ["2", "Nguyễn Đình Thành", "SE182854", "Member", "Research project workspace"],
      ["3", "Hồ Đình Anh", "SE180670", "Member", "Flutter mobile app"],
      ["4", "Phan Lý Văn Khoa", "SE181656", "Member", "Trend analysis"],
      ["5", "Nguyễn Đức Hoàng", "SE181655", "Member", "Requirements and documentation (Reports 1-7)"]],
      0.6, 2.0, 12.1, [0.6, 2.6, 1.6, 1.6, 5.7], { fontSize: 15, rowH: 0.6 });
  }
  // 03 Problems
  {
    const s = content("Problems & context", "Người nói: Nguyễn Đức Hoàng. Bối cảnh: mỗi giai đoạn nghiên cứu dùng một công cụ riêng. Ba vấn đề PB-01..PB-03, mỗi vấn đề có nguyên nhân, hậu quả và minh chứng (Report 1 mục 3).");
    s.addText("17 research activities, 600+ tools: each covers one stage (Kramer & Bosman 2016, n = 20,663)",
      T({ x: 0.6, y: 1.4, w: 12, h: 0.6, fontSize: 15, color: C.muted, italic: true }));
    const pb = [
      ["PB-01", "Fragmented workflow", "One tool per stage: search, mapping, synthesis, writing", "The path from source paper to gap, project and review is lost", "Kramer & Bosman 2016; Nogueira et al. 2025 (n = 8)", "LuUnlink"],
      ["PB-02", "Unchecked research gaps", "Counter evidence is never checked before a gap is chosen", "Weak or not novel questions, found late at review", "Gap-finding rated hardest skill, mean 3.82 (Pan et al. 2026, n = 305)", "LuSearchX"],
      ["PB-03", "Informal supervision", "Lecturers and reviewers are found through personal contacts", "Reviewers unverified, decisions untraceable", "Sharma 2022 (n = 12); Morales 2024 (n = 514)", "LuUserX"],
    ];
    for (let i = 0; i < 3; i++) {
      const [id, ti, cause, impact, ev, ic] = pb[i], x = 0.6 + i * 4.15;
      s.addShape(pres.shapes.OVAL, { x, y: 2.35, w: 0.62, h: 0.62, fill: { color: C.soft }, line: { color: C.soft } });
      s.addImage({ data: await icon(ic, C.blue), x: x + 0.15, y: 2.5, w: 0.32, h: 0.32 });
      s.addText(id, T({ x: x + 0.78, y: 2.33, w: 3, h: 0.3, fontSize: 13, bold: true, color: C.blue }));
      s.addText(ti, T({ x: x + 0.78, y: 2.6, w: 3.2, h: 0.4, fontSize: 19, bold: true, color: C.navy }));
      s.addText([{ text: "Cause  ", options: { bold: true, color: C.blue } }, { text: cause }], T({ x, y: 3.3, w: 3.8, h: 0.8, fontSize: 14 }));
      s.addText([{ text: "Impact  ", options: { bold: true, color: C.blue } }, { text: impact }], T({ x, y: 4.2, w: 3.8, h: 0.8, fontSize: 14 }));
      s.addText(ev, T({ x, y: 5.2, w: 3.8, h: 0.6, fontSize: 11.5, color: C.muted }));
    }
  }
  // 04 Solutions
  {
    const s = content("Solutions", "Người nói: Nguyễn Đức Hoàng. Mỗi vấn đề có một phản hồi của LumiGap và workflow lõi tương ứng. Dòng cuối là nguyên tắc chung: AI chỉ là gợi ý, credit chỉ trừ sau khi người dùng duyệt nguồn.");
    s.addText("Problem", T({ x: 1.35, y: 1.45, w: 3, h: 0.3, fontSize: 13, bold: true, color: C.muted }));
    s.addText("LumiGap response", T({ x: 5.4, y: 1.45, w: 5, h: 0.3, fontSize: 13, bold: true, color: C.muted }));
    s.addText("Workflow", T({ x: 11.35, y: 1.45, w: 1.5, h: 0.3, fontSize: 13, bold: true, color: C.muted }));
    const rows = [
      ["LuUnlink", "Fragmented workflow", "One project links the report, the gap, the manuscript and its review", "WF-01, WF-03"],
      ["LuSearchCheck", "Unchecked research gaps", "Gaps come with counter evidence; the team supports one only after checked evidence and feasibility", "WF-02"],
      ["LuBadgeCheck", "Informal supervision", "Only admin-verified lecturers review, blind, with a rubric, on a fixed revision", "WF-04, WF-03"],
      ["LuCoins", "Costly, opaque AI", "Free evidence preview, credits charged after approval, refunded once on failure; AI stays advisory", "BR-03, BR-04, BR-07"],
    ];
    for (let i = 0; i < rows.length; i++) {
      const [ic, p, r, wf] = rows[i], y = 2.0 + i * 1.0;
      s.addImage({ data: await icon(ic, C.blue), x: 0.65, y: y + 0.05, w: 0.42, h: 0.42 });
      s.addText(p, T({ x: 1.35, y, w: 3.4, h: 0.55, fontSize: 16, bold: true, color: C.navy, valign: "middle" }));
      s.addImage({ data: await icon("LuArrowRight", C.line), x: 4.75, y: y + 0.1, w: 0.36, h: 0.36 });
      s.addText(r, T({ x: 5.4, y, w: 5.7, h: 0.6, fontSize: 15, valign: "middle" }));
      s.addText(wf, T({ x: 11.35, y, w: 1.6, h: 0.55, fontSize: 13, bold: true, color: C.blue, valign: "middle" }));
      if (i < rows.length - 1) s.addShape(pres.shapes.LINE, { x: 0.65, y: y + 0.8, w: 12.1, h: 0, line: { color: C.grey, width: 1 } });
    }
  }
  // 05 User classes
  {
    const s = content("User classes and features", "Người nói: Nguyễn Đức Hoàng. Actor là vai trò, lấy từ kiểm tra quyền trong code (Report 3 mục 2). Chuyên gia đánh giá khoảng trống là tùy chọn, không chặn quyết định của nhóm.");
    table(s, [["User class", "Who", "Main features"],
      ["Guest", "Visitor, not signed in", "Search the corpus, view papers, trends and the public forum"],
      ["Student / Researcher", "Account with a verified e-mail", "Reports, gap analysis, projects, manuscripts, submissions, credits"],
      ["Lecturer", "Verified by an administrator", "Mentor projects, review submissions with rubrics"],
      ["Gap expert (optional)", "Holds GAP_VALIDATION", "Optional opinion on a gap; never blocks the team"],
      ["External reviewer", "E-mail invitation, valid 14 days", "Accept the invitation and review"],
      ["Administrator", "System role ADMIN", "Users, corpus, lecturer verification, moderation"]],
      0.6, 1.5, 12.1, [2.6, 3.3, 6.2], { fontSize: 15, rowH: 0.6 });
    s.addText("Owner, member and moderator are roles inside one project or community; access is checked per object and action.",
      T({ x: 0.6, y: 5.95, w: 12, h: 0.35, fontSize: 13, color: C.muted }));
  }
  // 06 Technology
  {
    const s = content("Technology", "Người nói: Nguyễn Đình Thành. TypeScript từ đầu đến cuối, một cơ sở dữ liệu PostgreSQL có pgvector; dịch vụ tách riêng chỉ có AI reviewer (Python) và trình biên dịch LaTeX.");
    const g = [
      ["Web application", "React 18 · Vite · TypeScript · Tailwind · CodeMirror 6 + Yjs", "LuMonitor"],
      ["Mobile application", "Flutter · Riverpod (Android, iOS)", "LuSmartphone"],
      ["API and background jobs", "Node.js 22 · Express 5 · Prisma 7 · BullMQ (13 workers)", "LuServer"],
      ["Data", "PostgreSQL 16 + pgvector · Redis 7", "LuDatabase"],
      ["AI", "Google Gemini (text, 768-dimension embeddings) · Python FastAPI reviewer", "LuSparkles"],
      ["Delivery and tests", "Docker · Caddy · GitHub Actions · Vitest · Playwright", "LuRocket"],
    ];
    for (let i = 0; i < g.length; i++) {
      const x = 0.6 + (i % 2) * 6.2, y = 1.7 + Math.floor(i / 2) * 1.6;
      s.addShape(pres.shapes.OVAL, { x, y, w: 0.6, h: 0.6, fill: { color: C.soft }, line: { color: C.soft } });
      s.addImage({ data: await icon(g[i][2], C.blue), x: x + 0.14, y: y + 0.14, w: 0.32, h: 0.32 });
      s.addText(g[i][0], T({ x: x + 0.8, y: y - 0.02, w: 5.2, h: 0.35, fontSize: 17, bold: true, color: C.blue }));
      s.addText(g[i][1], T({ x: x + 0.8, y: y + 0.36, w: 5.2, h: 0.6, fontSize: 14 }));
    }
  }
  // 07 Architecture
  {
    const s = content("System architecture", "Người nói: Nguyễn Đình Thành. Một API Express dạng modular monolith (ADR-01), 13 worker BullMQ cho AI và nạp dữ liệu, PostgreSQL 16 + pgvector là kho duy nhất (ADR-02). Chỉ AI reviewer và LaTeX chạy tách riêng (ADR-03, ADR-04).");
    s.addImage(await fit(FIG + "R4_Component_Diagram.png", 0.5, 1.35, 8.4, 5.55));
    const pts = [["One modular API", "Express 5 modular monolith (ADR-01)"], ["Background workers", "13 BullMQ workers for AI and ingestion"],
      ["Separate services", "Python AI reviewer, sandboxed LaTeX (ADR-03, ADR-04)"], ["One data store", "PostgreSQL 16 + pgvector (ADR-02)"],
      ["Trade-off", "One deploy unit; modules scale together"]];
    pts.forEach(([a, b], i) => {
      s.addText(a, T({ x: 9.2, y: 1.6 + i * 1.0, w: 3.7, h: 0.32, fontSize: 15, bold: true, color: C.blue }));
      s.addText(b, T({ x: 9.2, y: 1.93 + i * 1.0, w: 3.7, h: 0.55, fontSize: 13 }));
    });
    s.addText("Report 4, section 1.1", T({ x: 0.5, y: 6.75, w: 4, h: 0.25, fontSize: 10, color: C.muted }));
  }
  // 08 Gap theory
  {
    const s = content("A missing link is only a candidate gap", "Người nói: Lê Anh Hòa. Bốn nguyên tắc nền lấy từ hai bài báo của nhóm (đã được chấp nhận, sắp đăng) và các công trình chúng trích dẫn. Không trình bày đây là kết quả của RQ-1.");
    s.addText("Theoretical basis for how LumiGap treats an AI-proposed gap", T({ x: 0.6, y: 1.35, w: 9, h: 0.35, fontSize: 16, color: C.muted }));
    const P = [
      ["P1", "Candidate gap", "Two concepts never studied together are a candidate", "Swanson 1986; Adamic–Adar 2003"],
      ["P2", "Absence is not proof", "A missing link may be an unindexed paper or an extractor miss (22.2% of 36 gold relations)", "Altman & Bland 1995; ESV-Gap"],
      ["P3", "Gaps close over time", "14–25% of absent concept pairs get 3+ joint papers within 3 years", "GapCast-6G"],
      ["P4", "Abstain when unsure", "Add a reject option when evidence is not enough", "Cortes et al. 2016; Geifman & El-Yaniv 2017"],
    ];
    P.forEach(([k, a, b, src], i) => {
      const y = 1.95 + i * 1.08;
      s.addText(k, T({ x: 0.6, y, w: 0.6, h: 0.4, fontSize: 18, bold: true, color: C.blue }));
      s.addText(a, T({ x: 1.3, y, w: 6.9, h: 0.36, fontSize: 17, bold: true, color: C.navy }));
      s.addText(b, T({ x: 1.3, y: y + 0.38, w: 6.9, h: 0.36, fontSize: 13.5 }));
      s.addText(src, T({ x: 1.3, y: y + 0.72, w: 6.9, h: 0.28, fontSize: 11, color: C.muted }));
    });
    s.addShape(pres.shapes.RECTANGLE, { x: 8.75, y: 2.2, w: 4.0, h: 3.1, fill: { color: C.soft }, line: { color: C.soft } });
    s.addText("In LumiGap", T({ x: 9.05, y: 2.45, w: 3.5, h: 0.4, fontSize: 18, bold: true, color: C.navy }));
    s.addText([
      { text: "An AI gap stays a candidate until the project team supports it", options: { bullet: true, breakLine: true } },
      { text: "A closure check abstains when information is missing", options: { bullet: true, breakLine: true } },
      { text: "Trend forecasts say where to look first, not where a gap is", options: { bullet: true } }],
      T({ x: 9.05, y: 2.95, w: 3.5, h: 2.2, fontSize: 14, paraSpaceAfter: 8 }));
  }
  // 09 Closure + team support rules
  {
    const s = content("Evidence before a verdict", "Người nói: Lê Anh Hòa. Bên trái: thứ tự quyết định của closure check trong code (gap-closure/closure.rules.ts). Bên phải: điều kiện để nhóm ghi nhận ủng hộ một khoảng trống (project-gap-research.service.ts). Thiếu thông tin không bao giờ được coi là không có bằng chứng.");
    s.addText("Gap closure check: the first rule that applies decides", T({ x: 0.6, y: 1.35, w: 7.5, h: 0.35, fontSize: 16, color: C.muted }));
    const R = [
      ["CLOSED", "A screened paper answers the gap, with a quote of 20+ characters", C.navy],
      ["ABSTAIN", "Search errors, pending review, no coverage, no calibration, judge mismatch or error bound too wide", C.amber],
      ["OPEN_CERTIFIED", "Otherwise: searched, screened and calibrated with no answering paper", C.blue],
    ];
    R.forEach(([tag, txt, col], i) => {
      const y = 1.95 + i * 1.2;
      s.addText(String(i + 1), T({ x: 0.6, y, w: 0.4, h: 0.5, fontSize: 22, bold: true, color: C.blue, valign: "middle" }));
      s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: 1.1, y: y + 0.05, w: 1.95, h: 0.42, rectRadius: 0.08, fill: { color: col }, line: { color: col } });
      s.addText(tag, T({ x: 1.1, y: y + 0.05, w: 1.95, h: 0.42, fontSize: 12.5, bold: true, color: C.white, align: "center", valign: "middle" }));
      s.addText(txt, T({ x: 3.25, y, w: 4.8, h: 0.9, fontSize: 14, valign: "middle" }));
    });
    s.addText("“Fail-closed: missing information never counts as absence of evidence” (closure.rules.ts)",
      T({ x: 0.6, y: 5.6, w: 7.6, h: 0.35, fontSize: 12.5, italic: true, color: C.muted }));
    s.addShape(pres.shapes.RECTANGLE, { x: 8.75, y: 1.95, w: 4.0, h: 3.9, fill: { color: C.soft }, line: { color: C.soft } });
    s.addText("Team support needs all three", T({ x: 9.05, y: 2.2, w: 3.5, h: 0.4, fontSize: 17, bold: true, color: C.navy }));
    const need = [["LuFileCheck", "Reviewed supporting evidence from papers still included"], ["LuGauge", "A feasibility verdict that is not NOT_FEASIBLE"], ["LuShieldCheck", "No closure check found the gap CLOSED"]];
    for (let i = 0; i < need.length; i++) {
      s.addImage({ data: await icon(need[i][0], C.blue), x: 9.05, y: 2.85 + i * 0.85, w: 0.34, h: 0.34 });
      s.addText(need[i][1], T({ x: 9.55, y: 2.8 + i * 0.85, w: 3.0, h: 0.7, fontSize: 13.5 }));
    }
    s.addText("Then the gap can become a research question", T({ x: 9.05, y: 5.3, w: 3.6, h: 0.4, fontSize: 13, bold: true, color: C.blue }));
  }
  // 10 Papers
  {
    const s = content("Prior work and accepted papers", "Người nói: Lê Anh Hòa. Hai bài báo của nhóm đã được chấp nhận, sắp đăng. Chỉ trích dẫn là 'accepted, to appear'; số liệu trong bài là của bài báo, không phải kết quả RQ-1 của LumiGap. Phí đăng bài chưa nộp, không nhắc trên slide.");
    const papers = [
      [AS + "esv_p1.png", "ESV-Gap", "Keep a gap only when no paper refutes it and independent papers support it", "AMI 2027 (Springer CCIS), accepted, to appear",
        "150 IoT intrusion-detection papers · 5 candidates: 3 refuted, 1 escalated, 1 kept open · 6/6 fault tests abstained"],
      [AS + "gapcast_p1.png", "GapCast-6G", "Forecast which concept-pair gaps close within three years", "INISCOM 2027, accepted, to appear",
        "194,221 OpenAlex papers · mean AUC 0.809 vs 0.659 for Adamic–Adar"],
    ];
    for (let i = 0; i < 2; i++) {
      const [img, name, sub, venue, data] = papers[i], x = 0.6 + i * 6.25;
      const im = await fit(img, x, 1.5, 2.1, 2.75);
      s.addShape(pres.shapes.RECTANGLE, { x: im.x - 0.03, y: im.y - 0.03, w: im.w + 0.06, h: im.h + 0.06, fill: { color: C.white }, line: { color: C.line, width: 0.75 } });
      s.addImage(im);
      s.addText(name, T({ x: x + 2.35, y: 1.5, w: 3.6, h: 0.55, fontSize: 26, bold: true, color: C.blue }));
      s.addText(sub, T({ x: x + 2.35, y: 2.1, w: 3.6, h: 1.0, fontSize: 15, bold: true, color: C.navy }));
      s.addText(venue, T({ x: x + 2.35, y: 3.3, w: 3.6, h: 0.6, fontSize: 13, bold: true, color: C.amber }));
      s.addText(data, T({ x, y: 4.55, w: 5.8, h: 0.8, fontSize: 13.5 }));
    }
    s.addText("Both are team papers, cited as accepted, to appear; their numbers are not RQ-1 results. Closest prior work: Science4Cast (Krenn et al. 2023).",
      T({ x: 0.6, y: 5.75, w: 12, h: 0.35, fontSize: 12.5, color: C.muted }));
  }
  // 11 RQ-1
  {
    const s = content("RQ-1: do evidence checks give more genuine gaps?", "Người nói: Lê Anh Hòa. Ba cấu hình chạy trên cùng 20 chủ đề, cùng model, cùng gói bằng chứng; hai người gán nhãn mù, báo cáo Cohen's kappa. Chưa chạy: chờ GVHD duyệt. Không nêu con số nào.");
    const cfg = [["A", "Baseline", "LLM only"], ["B", "Local test", "A + observed/expected test on the local corpus"], ["C", "Current product", "B + OpenAlex veto (used in WF-02)"]];
    cfg.forEach(([k, a, b], i) => {
      const x = 0.6 + i * 4.15;
      s.addText(k, T({ x, y: 1.6, w: 0.9, h: 0.9, fontSize: 54, bold: true, color: i === 2 ? C.blue : C.line }));
      s.addText(a, T({ x: x + 0.95, y: 1.75, w: 3, h: 0.36, fontSize: 18, bold: true, color: C.navy }));
      s.addText(b, T({ x: x + 0.95, y: 2.15, w: 3, h: 0.7, fontSize: 14 }));
    });
    const rows = [["Data", "20 computing topics, fixed before the run; nothing is tuned"], ["Metric", "Precision of kept candidates (95% bootstrap interval); candidates kept per topic"],
      ["Judging", "Two blind labellers; Cohen's kappa reported"], ["Decision", "Keep a check only if precision rises"], ["Status", "Not run yet: waits for supervisor sign-off; no number is claimed"]];
    rows.forEach(([a, b], i) => {
      const y = 3.35 + i * 0.5;
      s.addText(a, T({ x: 0.6, y, w: 1.6, h: 0.4, fontSize: 14, bold: true, color: i === 4 ? C.amber : C.blue }));
      s.addText(b, T({ x: 2.3, y, w: 10.3, h: 0.4, fontSize: 14 }));
    });
  }
  // 12 Workflows overview
  {
    const s = pres.addSlide({ masterName: "PLAIN" });
    s.addText("SYSTEM DEMONSTRATION", T({ x: 0.6, y: 0.5, w: 6, h: 0.3, fontSize: 12, bold: true, color: C.muted, charSpacing: 1 }));
    s.addText("WORKFLOWS", T({ x: 0.6, y: 1.25, w: 10, h: 1.4, fontSize: 80, bold: true, color: C.blue }));
    const wf = [["01", "Evidence-grounded report"], ["02", "Discover and assess research gaps"], ["03", "Submission and blind peer review"], ["04", "Lecturer position verification"]];
    wf.forEach(([n, t], i) => {
      const x = 0.6 + (i % 2) * 6.0, y = 3.2 + Math.floor(i / 2) * 0.7;
      s.addText(n, T({ x, y, w: 0.7, h: 0.4, fontSize: 18, bold: true, color: C.blue }));
      s.addText(t, T({ x: x + 0.8, y, w: 5, h: 0.4, fontSize: 20, bold: true, color: C.navy }));
    });
    s.addText("Supporting flows:  S1 trend forecast → research brief → project   ·   S2 PayOS credit top-up, a duplicate webhook credits once (BR-16)",
      T({ x: 0.6, y: 4.85, w: 12, h: 0.35, fontSize: 14, color: C.ink }));
    s.addText("Demo order: S1 → WF-01 → WF-02 → WF-04 → WF-03, then trace the review back to its evidence. One project runs end to end on lumigap.io.vn.",
      T({ x: 0.6, y: 5.35, w: 12, h: 0.35, fontSize: 14, color: C.muted }));
    s.addNotes("Người dẫn demo: Nguyễn Đức Hoàng. Phần demo đi theo một dự án duy nhất. WF-04 làm trước WF-03 vì người phản biện phải là giảng viên đã xác minh. Mỗi workflow đi luồng chính rồi một nhánh ngoại lệ. Tài khoản chuẩn bị sẵn mỗi vai trò một tài khoản.");
  }
  // WF-01
  divider("01", "Evidence-Grounded\nAnalytical Report", "Thao tác: Khoa (tài khoản Student). WF-S1 khoảng 1 phút 30 giây, WF-01 khoảng 2 phút 30 giây.");
  {
    const s = content("WF-01  Evidence-grounded report", "Thao tác: Khoa. Bước 1–2 là luồng hỗ trợ S1 (dự báo xu hướng → brief → project). Xem trước gói bằng chứng miễn phí; credit chỉ trừ khi bấm Generate. Ngoại lệ demo: chạy lại đúng báo cáo → trúng cache → hoàn 50 credit một lần.");
    await stepFlow(s, [
      ["Choose Q1 from a trend forecast (S1)", "Student", "LuTrendingUp"],
      ["Start the project with 5 starter papers", "Student", "LuFolderPlus"],
      ["Set topic and research question Q1", "Student", "LuMessageSquareText"],
      ["Review the evidence pack (free)", "Student", "LuFileSearch"],
      ["Generate the report: 50 credits", "Student", "LuCoins"],
      ["Write cited claims in the background", "Report worker", "LuCpu"],
      ["Open a citation; add the paper to the project", "Student", "LuQuote"],
    ], { notes: [["LuRotateCcw", "Same report run again → cache hit, 50 credits refunded once (BR-04, BR-07)"], ["LuBan", "Not enough credits → blocked before any charge (BR-03)"]] });
  }
  // WF-02
  divider("02", "Discover and Assess\nResearch Gaps", "Thao tác: Hòa (Student; Teammate ở bước đánh giá khả thi). Khoảng 3 phút.");
  {
    const s = content("WF-02  Discover and assess research gaps", "Thao tác: Hòa. Phân tích chạy trên bài nhóm đã sàng lọc INCLUDED (cấu hình C của RQ-1). Nhóm liên kết bằng chứng đã duyệt, đánh giá khả thi, rồi mới ghi nhận ủng hộ; chưa được ủng hộ thì không thêm được câu hỏi. Ý kiến chuyên gia là tùy chọn.");
    await stepFlow(s, [
      ["Check evidence progress", "Student", "LuListChecks"],
      ["Analyse included papers: 30 credits", "Student", "LuScanSearch"],
      ["Propose candidates with counter evidence", "Gap worker", "LuCpu"],
      ["Link reviewed supporting evidence", "Student", "LuLink"],
      ["Rate feasibility", "Student, teammate", "LuGauge"],
      ["Record team support with a rationale", "Project team", "LuUsers"],
      ["Add research question Q2 to the plan", "Student", "LuListPlus"],
    ], { notes: [["LuBan", "Not feasible, or a closure check found the gap CLOSED → team support refused"], ["LuInfo", "Expert validation is optional and never blocks the team's decision"]] });
  }
  // WF-04
  divider("04", "Lecturer Position\nVerification", "Thao tác: Anh (Lecturer L, rồi Admin). Khoảng 1 phút 30 giây. Làm trước WF-03 vì người phản biện phải đã xác minh.");
  {
    const s = content("WF-04  Lecturer verification", "Thao tác: Anh. L chưa vào được trang phản biện; nộp minh chứng vị trí; admin duyệt theo checklist; sau đó L mới phản biện được. Ngoại lệ demo: gửi yêu cầu thứ hai khi đang có một yêu cầu PENDING → bị từ chối (BR-13).");
    await stepFlow(s, [
      ["Open reviews: not allowed yet", "Lecturer", "LuLock"],
      ["Submit position proof (1–6 PDFs)", "Lecturer", "LuUpload"],
      ["Request waits as PENDING", "LumiGap", "LuHourglass"],
      ["Check the evidence with the checklist", "Administrator", "LuClipboardCheck"],
      ["Approve: VERIFIED", "Administrator", "LuBadgeCheck"],
      ["Review and mentor rights open", "Lecturer", "LuLockOpen"],
    ], { notes: [["LuBan", "Second request while one is PENDING → refused (BR-13)"], ["LuInfo", "The administrator can also ask for more information or reject"]] });
  }
  // WF-03
  divider("03", "Manuscript Submission\nand Blind Peer Review", "Thao tác: Thành (Author = Student, rồi Lecturer L). Khoảng 3 phút.");
  {
    const s = content("WF-03  Submission and blind peer review", "Thao tác: Thành. Bản thảo M1 trích một bài bằng chứng của gap G1. L chỉ tìm thấy được vì đã xác minh; thành viên project không được chọn. Người phản biện không thấy tên tác giả. Ngoại lệ: sửa vòng đã gửi → 'Submitted responses are immutable'. Cuối cùng đi ngược từ phiên bản mới về bằng chứng.");
    await stepFlow(s, [
      ["Cite gap evidence in manuscript M1", "Author", "LuPenLine"],
      ["Submit M1 as a PDF", "Author", "LuSend"],
      ["Request review with rubric v1.0", "Author", "LuClipboardList"],
      ["Pick a verified lecturer outside the project", "Author", "LuUserCheck"],
      ["Review blind with the rubric", "Lecturer", "LuEyeOff"],
      ["Ask for a major revision", "Lecturer", "LuMessageSquareWarning"],
      ["Resubmit a new revision", "Author", "LuFilePlus"],
      ["Trace back to gap and evidence", "Author", "LuHistory"],
    ], { notes: [["LuBan", "Edit a submitted round → “Submitted responses are immutable”"], ["LuBan", "Project members cannot review their own project (BR-12)"]] });
  }
  // Delivered
  {
    const s = content("Delivered results and scope", "Người nói: Lê Anh Hòa. Bên trái là phần đã bàn giao và chạy trên production. Bên phải là ranh giới phạm vi và các điểm còn mở, nói thẳng: bản sửa hoàn credit DFID-01 chưa merge, chưa có môi trường staging, RQ-1 chưa chạy.");
    const cols = [["Delivered scope", C.blue, [
      "Four core workflows on the live web app (lumigap.io.vn)",
      "Flutter mobile app for Android and iOS",
      "Trend forecast → research brief → project (S1)",
      "PayOS top-up: a duplicate webhook credits once (BR-16)"]],
      ["Scope boundaries and open items", C.amber, [
      "AI output stays advisory, never a verdict",
      "Out of scope: advisor analytics, data export, journal publishing",
      "Open: refund fix DFID-01 not merged; no staging environment",
      "RQ-1 experiment and AI thresholds not run yet"]]];
    for (let c = 0; c < 2; c++) {
      const [ti, col, items] = cols[c], x = 0.6 + c * 6.25;
      s.addText(ti, T({ x, y: 1.5, w: 5.8, h: 0.4, fontSize: 19, bold: true, color: col }));
      for (let i = 0; i < items.length; i++) {
        s.addImage({ data: await icon(c ? "LuCircleDashed" : "LuCircleCheck", col), x, y: 2.2 + i * 0.85, w: 0.32, h: 0.32 });
        s.addText(items[i], T({ x: x + 0.5, y: 2.17 + i * 0.85, w: 5.3, h: 0.7, fontSize: 15.5 }));
      }
    }
  }
  // Results
  {
    const s = content("Testing and verified results", "Người nói: Nguyễn Đức Hoàng. Số liệu theo Report 5 (RUN-11, RUN-14, RUN-18). Nói rõ: E2E trên production mới đạt 2/5 workflow; còn mở DFID-01 (Critical, bản sửa ở nhánh riêng) và DFID-02 (Major). OBJ-01: 144/144 nhận định có trích dẫn, kiểm tay còn chờ.");
    const st = [["129/139", "committed test cases pass (92.8%)"], ["127/127", "unit test cases"], ["168/168", "API integration tests"], ["2/5", "workflows passed end to end on production"]];
    st.forEach(([n, l], i) => {
      const x = 0.6 + i * 3.1;
      s.addText(n, T({ x, y: 1.6, w: 2.9, h: 0.95, fontSize: 44, bold: true, color: i === 3 ? C.amber : C.blue }));
      s.addText(l, T({ x, y: 2.55, w: 2.8, h: 0.6, fontSize: 14 }));
    });
    table(s, [["Objective", "Result"],
      ["OBJ-01 Reports and gaps grounded in evidence", "144/144 claims cited, 52/52 gaps with a source paper (met); manual check pending"],
      ["OBJ-02 Blind human review", "Integration tests pass; end-to-end not run (partly met)"],
      ["OBJ-03 Only verified lecturers review", "Denial cases pass; end-to-end not run (partly met)"],
      ["OBJ-04 Stable; payments applied once", "Duplicate webhook credits once; 2 defects open (partly met)"]],
      0.6, 3.45, 12.1, [4.4, 7.7], { fontSize: 13, rowH: 0.42 });
    s.addText("RUN-18: manual, production lumigap.io.vn, main 35f91428, 06–07/12/2026  ·  Open: DFID-01 Critical (fix on a branch), DFID-02 Major",
      T({ x: 0.6, y: 5.75, w: 12, h: 0.3, fontSize: 12, color: C.muted }));
  }
  // Thank you, Q&A
  for (const [big, small, note] of [["THANK YOU", "LumiGap · lumigap.io.vn", "Người nói: Lê Anh Hòa. Cảm ơn hội đồng."], ["Q&A", "Questions and discussion", "Mở các slide dự phòng khi hội đồng hỏi (B1–B10)."]]) {
    const s = pres.addSlide({ masterName: "PLAIN" });
    s.addImage({ path: AS + "lumigap_icon.png", x: 0.6, y: 2.2, w: 1.0, h: 1.0 });
    s.addText(big, T({ x: 1.8, y: 1.95, w: 10, h: 1.5, fontSize: 80, bold: true, color: C.blue, valign: "middle" }));
    s.addText(small, T({ x: 1.85, y: 3.55, w: 10, h: 0.5, fontSize: 22, color: C.navy }));
    s.addNotes(note);
  }
  // ---------------- backup
  {
    const s = content("Deployment and demo set-up", "Dự phòng B1. Production chạy trên một VM Azure, chỉ Caddy mở ra internet; mỗi lần push lên main thì triển khai lại. Demo trên production, không reset được; mỗi vai trò một tài khoản chuẩn bị sẵn.", "BACKUP");
    s.addImage(await fit(FIG + "R4_Deployment_Diagram.png", 0.5, 1.35, 8.4, 5.5));
    [["One Azure VM", "lumigap.io.vn and api.lumigap.io.vn"], ["Only Caddy is public", "Other containers stay on the internal network"], ["Redeployed", "On every push to main"], ["Demo accounts", "One prepared account per role; no reset on production"]]
      .forEach(([a, b], i) => {
        s.addText(a, T({ x: 9.2, y: 1.6 + i * 1.15, w: 3.7, h: 0.32, fontSize: 15, bold: true, color: C.blue }));
        s.addText(b, T({ x: 9.2, y: 1.95 + i * 1.15, w: 3.7, h: 0.6, fontSize: 13 }));
      });
  }
  const figSlides = [
    ["System context and actors", "R1_Context_Diagram.png", "Report 1, Figure 1", DOCS + "/diagrams/report1/"],
    ["Logical ERD", "R4_Logical_ERD.png", "Report 4, section 2.2", FIG],
    ["Conceptual ERD", "R4_Conceptual_ERD_CrowsFoot.png", "Report 4, section 2.1", FIG],
    ["WF-01  Activity diagram", "R3_WF01_Activity.png", "Report 3, section 4.1", FIG],
    ["WF-02  Activity diagram", "R3_WF02_Activity.png", "Report 3, section 4.1", FIG],
    ["WF-03  Activity diagram", "R3_WF03_Activity.png", "Report 3, section 4.1", FIG],
    ["WF-04  Activity diagram", "R3_WF04_Activity.png", "Report 3, section 4.1", FIG],
    ["WF-01 worker: a failed paid job is refunded once", "R4_WF01_Seq_Worker.png", "Report 4, section 3.2", FIG],
    ["RQ-1 evaluation design", "RC_Evaluation_Flow.png", "Research Component Report", FIG],
  ];
  for (const [ti, file, src, dir] of figSlides) {
    const f = fs.existsSync(dir + file) ? dir + file : FIG + file;
    const s = content(ti, "Dự phòng: mở khi hội đồng hỏi. Nguồn: " + src + ".", "BACKUP");
    s.addImage(await fit(f, 0.5, 1.3, W - 1.0, 5.55));
    s.addText(src, T({ x: 0.5, y: 6.82, w: 5, h: 0.25, fontSize: 10, color: C.muted }));
  }
  {
    const s = content("Council thresholds against recorded test results", "Dự phòng: ngưỡng của hội đồng so với kết quả đã ghi (Report 5). Hai ngưỡng chưa đạt: test tự động trong CI và tỉ lệ kịch bản demo.", "BACKUP");
    table(s, [["Threshold", "Result", "Status"],
      ["Test cases not fewer than committed", "139 against 79 committed", "Met"],
      ["At least 75% of test cases pass", "129 of 139 (92.8%)", "Met"],
      ["At least 75% of mandatory features pass their main-path test", "15 of 15", "Met"],
      ["At least 50% of test cases run automatically in CI", "129 of 139 automated; CI skips them", "Not met"],
      ["At least 75% main and 50% exception demo scenarios pass", "Main 2 of 5, exception 0 of 5 (RUN-18)", "Not met"],
      ["At most 1 open Critical and 3 open Major defects", "1 Critical (DFID-01), 1 Major (DFID-02)", "Met, at the limit"],
      ["At least 75% of Report 3 use cases, and at least 20", "To be confirmed by the team", "TBD"]],
      0.6, 1.5, 12.1, [5.6, 4.6, 1.9], { fontSize: 13, rowH: 0.5 });
  }
  await pres.writeFile({ fileName: OUT });
  console.log("wrote", OUT);
}
build().catch((e) => { console.error(e); process.exit(1); });
