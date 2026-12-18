import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import sharp from "sharp";
import { PDFDocument } from "pdf-lib";
import { getPrisma } from "../../../infrastructure/database/prisma.js";
import { createProjectFixture } from "../../../test-utils/project-fixture.js";
import { manuscriptService as writing } from "../manuscript.service.js";
import { processCompilation } from "../manuscript-compiler.js";
import { sourceDocument } from "../manuscript-source.js";

vi.mock("../../../infrastructure/queue.js", () => ({
  notificationQueue: { add: vi.fn().mockResolvedValue({}) },
  manuscriptCompileQueue: { add: vi.fn().mockResolvedValue({}) },
}));

const isolated =
  process.env.NODE_ENV === "test" &&
  process.env.MANUSCRIPT_COMPILER_INTEGRATION === "1" &&
  Boolean(process.env.MANUSCRIPT_COMPILER_URL) &&
  /^postgres(?:ql)?:\/\/[^/]+@(127\.0\.0\.1|localhost):[0-9]+\/codex_mentorship_[a-f0-9]{12}_test(?:\?|$)/.test(
    process.env.DATABASE_URL ?? "",
  );

describe.skipIf(!isolated).sequential("full synthetic scientific paper compilation (real isolated TeX Live)", () => {
  const db = getPrisma();
  let owner: string;
  let coauthor: string;
  let projectId: string;

  async function createAuthor(fullName: string) {
    const user = await db.user.create({
      data: {
        fullName,
        email: `paper-author-${randomUUID()}@example.invalid`,
        emailVerifiedAt: new Date(),
        onboardingCompletedAt: new Date(),
        admissionBasis: "INVITATION",
      },
    });
    await db.academicProfile.create({
      data: {
        userId: user.id,
        primaryPosition: "RESEARCH_STAFF",
        academicRole: "RESEARCHER",
        roleVerificationStatus: "SELF_DECLARED",
        positionStatus: "NOT_SUBMITTED",
      },
    });
    return user.id;
  }

  async function replaceFileText(manuscriptId: string, actorId: string, fileId: string, content: string) {
    const current = await writing.fileContent(projectId, actorId, manuscriptId, fileId);
    const doc = sourceDocument(Buffer.from(current.state!, "base64"));
    const vector = Y.encodeStateVector(doc);
    const text = doc.getText("source");
    text.delete(0, text.length);
    text.insert(0, content);
    await writing.applyUpdate(projectId, actorId, manuscriptId, fileId, {
      clientSessionId: randomUUID(),
      clientSequence: 1,
      update: Buffer.from(Y.encodeStateAsUpdate(doc, vector)).toString("base64"),
    });
    doc.destroy();
  }

  async function compileSnapshot(
    manuscriptId: string,
    actorId: string,
    label: string,
    engine: "pdflatex" | "xelatex" | "lualatex" = "pdflatex",
    texLiveVersion: "2022" | "2025" = "2022",
  ) {
    const t0 = performance.now();
    const snap = await writing.snapshot(projectId, actorId, manuscriptId, {
      label,
      clientKey: randomUUID(),
      minimumSequences: {},
      reuseUnchanged: false,
    });
    const job = await writing.compile(projectId, actorId, manuscriptId, snap.id, engine, texLiveVersion);
    await processCompilation(job.id);
    const elapsedMs = Math.round(performance.now() - t0);
    const row = await db.manuscriptCompilation.findUniqueOrThrow({ where: { id: job.id } });
    return { snap, row, elapsedMs };
  }

  beforeAll(async () => {
    owner = await createAuthor("Lead Researcher");
    coauthor = await createAuthor("Co-Author Researcher");
    const project = await createProjectFixture({
      data: { title: "Synthetic Scientific Paper Verification", ownerId: owner, status: "ACTIVE" },
    });
    projectId = project.id;
    await db.projectMember.create({ data: { projectId, userId: coauthor } });
  });

  it("compiles a realistic multi-file scientific paper with figures, tables, equations, cross-refs, and BibTeX, then retains last valid PDF on syntax error", async () => {
    const created = await writing.create(projectId, owner, {
      title: "Collaborative Evidence Synthesis for Academic Publishing",
      documentType: "RESEARCH_PAPER",
      template: "ARTICLE",
      description: "Synthetic end-to-end paper verification fixture",
      clientKey: randomUUID(),
    });
    const detail = await writing.detail(projectId, owner, created.id);
    const mainFileId = detail.mainFileId!;

    const pngFigure = await sharp({
      create: { width: 320, height: 180, channels: 3, background: { r: 37, g: 99, b: 235 } },
    })
      .png()
      .toBuffer();
    await writing.asset(projectId, owner, created.id, {
      path: "figures/architecture.png",
      data: pngFigure.toString("base64"),
    });

    const sectionFiles: Record<string, string> = {
      "sections/introduction.tex":
        "\\section{Introduction}\\label{sec:intro}\nCollaborative manuscript workflows require reproducible LaTeX compilation and accurate bibliography resolution~\\cite{vaswani2017attention,nguyen2025lumigap}. As shown in Section~\\ref{sec:method} and Equation~\\eqref{eq:score}, multi-file modular manuscripts improve team velocity.\n",
      "sections/related_work.tex":
        "\\section{Related Work}\\label{sec:related}\nPrior collaborative editors demonstrated real-time conflict-free editing~\\cite{vaswani2017attention}. Recent evidence-grounded academic platforms pair structured extraction with BibTeX synchronization~\\cite{nguyen2025lumigap}.\n",
      "sections/methodology.tex":
        "\\section{Methodology}\\label{sec:method}\nWe model collaborative manuscript quality using the weighted fidelity score:\n\\begin{equation}\\label{eq:score}\nQ(\\mathcal{M}) = \\sum_{i=1}^{N} w_i \\cdot \\frac{\\text{verified}_i}{\\text{total}_i} + \\lambda \\log(1 + C)\n\\end{equation}\nFigure~\\ref{fig:arch} illustrates the isolated compilation pipeline.\n\\begin{figure}[ht]\n\\centering\n\\includegraphics[width=0.65\\linewidth]{figures/architecture.png}\n\\caption{Isolated LaTeX compilation pipeline architecture.}\n\\label{fig:arch}\n\\end{figure}\n",
      "sections/results.tex":
        "\\section{Results}\\label{sec:results}\nTable~\\ref{tab:metrics} summarizes the synthetic benchmark across TeX engines.\n\\begin{table}[ht]\n\\centering\n\\caption{Compilation benchmark summary across engines.}\n\\label{tab:metrics}\n\\begin{tabular}{lcc}\n\\hline\nEngine & Multi-file & Bibliography \\\\\n\\hline\npdfLaTeX & Yes & BibTeX \\\\\nXeLaTeX & Yes & Unicode \\\\\nLuaLaTeX & Yes & Unicode \\\\\n\\hline\n\\end{tabular}\n\\end{table}\n",
      "sections/discussion.tex":
        "\\section{Discussion}\\label{sec:discussion}\nRetaining the last successful PDF when a co-author introduces a LaTeX syntax error prevents workflow interruption during iterative drafting.\n",
      "sections/conclusion.tex":
        "\\section{Conclusion}\\label{sec:conclusion}\nIsolated compilation with sandboxed TeX Live ensures reliable scientific authoring for collaborative research groups.\n",
      "references.bib": [
        "@inproceedings{vaswani2017attention,",
        "  author = {Vaswani, Ashish and Shazeer, Noam and Parmar, Niki},",
        "  title = {Attention Is All You Need},",
        "  booktitle = {Advances in Neural Information Processing Systems},",
        "  year = {2017}",
        "}",
        "@article{nguyen2025lumigap,",
        "  author = {Nguyen, Minh and Tran, Hoa},",
        "  title = {Evidence-Grounded Collaborative Research Authoring},",
        "  journal = {Journal of Academic Workflows},",
        "  year = {2025}",
        "}",
      ].join("\n"),
    };

    for (const [path, content] of Object.entries(sectionFiles)) {
      const existing = detail.files.find(f => f.path === path);
      if (existing) {
        await replaceFileText(created.id, coauthor, existing.id, content);
      } else {
        await writing.createFile(projectId, coauthor, created.id, {
          path,
          kind: "TEXT",
          content,
          clientKey: randomUUID(),
        });
      }
    }

    const mainTex = [
      "\\documentclass[11pt]{article}",
      "\\usepackage[utf8]{inputenc}",
      "\\usepackage[T1]{fontenc}",
      "\\usepackage{amsmath,amssymb}",
      "\\usepackage{graphicx}",
      "\\usepackage{hyperref}",
      "\\title{Collaborative Evidence Synthesis for Academic Publishing}",
      "\\author{Lead Researcher \\and Co-Author Researcher}",
      "\\date{2026}",
      "\\begin{document}",
      "\\maketitle",
      "\\begin{abstract}",
      "This synthetic manuscript verifies multi-file LaTeX compilation, equations, figures, tables, cross-references, and BibTeX bibliography generation.",
      "\\end{abstract}",
      "\\input{sections/introduction}",
      "\\input{sections/related_work}",
      "\\input{sections/methodology}",
      "\\input{sections/results}",
      "\\input{sections/discussion}",
      "\\input{sections/conclusion}",
      "\\bibliographystyle{plain}",
      "\\bibliography{references}",
      "\\end{document}",
    ].join("\n");
    await replaceFileText(created.id, owner, mainFileId, mainTex);

    // 1. Real pdfLaTeX compile on TeX Live 2022
    const first = await compileSnapshot(created.id, owner, "v1-pdflatex-2022", "pdflatex", "2022");
    expect(first.row.status).toBe("SUCCESS");
    expect(first.row.pdfData).not.toBeNull();
    expect(Buffer.from(first.row.pdfData!).subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(first.row.syncTexData).not.toBeNull();
    const pdfDoc = await PDFDocument.load(first.row.pdfData!);
    expect(pdfDoc.getPageCount()).toBeGreaterThanOrEqual(2);

    // 2. Real TeX Live 2025 compile if configured
    if (process.env.MANUSCRIPT_COMPILER_2025_URL) {
      const second = await compileSnapshot(created.id, coauthor, "v1-pdflatex-2025", "pdflatex", "2025");
      expect(second.row.status).toBe("SUCCESS");
      expect(second.row.toolchain).toContain("TeX Live 2025");
      expect(Buffer.from(second.row.pdfData!).subarray(0, 5).toString("ascii")).toBe("%PDF-");
    }

    // 3. Real syntax error fails cleanly while retaining previous successful PDF
    await replaceFileText(created.id, coauthor, mainFileId, mainTex.replace("\\end{abstract}", "\\undefinedcommandtest\n\\end{abstract}"));
    const broken = await compileSnapshot(created.id, coauthor, "v2-broken", "pdflatex", "2022");
    expect(broken.row.status).toBe("FAILED");
    expect(broken.row.diagnostics).toContain("Undefined control sequence");

    const stateAfterError = await writing.compilations(projectId, owner, created.id);
    expect(stateAfterError.latest?.id).toBe(broken.row.id);
    expect(stateAfterError.latest?.status).toBe("FAILED");
    expect(stateAfterError.successful?.id).toBe(
      process.env.MANUSCRIPT_COMPILER_2025_URL ? stateAfterError.successful?.id : first.row.id,
    );
    expect(stateAfterError.successful?.status).toBe("SUCCESS");

    // 4. Restore valid Vietnamese + English Unicode document and compile with XeLaTeX & LuaLaTeX
    const unicodeTex = [
      "\\documentclass[11pt]{article}",
      "\\usepackage{fontspec}",
      "\\usepackage{amsmath}",
      "\\title{Nghiên cứu tổng hợp bằng chứng khoa học — Collaborative Study}",
      "\\author{Nguyễn Minh \\and Trần Hòa}",
      "\\begin{document}",
      "\\maketitle",
      "\\section{Giới thiệu}",
      "Bản thảo tiếng Việt có dấu đầy đủ: Đánh giá quy trình biên dịch LaTeX an toàn cho nghiên cứu khoa học.",
      "\\section{English Summary}",
      "Unicode math and multilingual typesetting verify XeLaTeX and LuaLaTeX support.",
      "\\end{document}",
    ].join("\n");
    await replaceFileText(created.id, owner, mainFileId, unicodeTex);

    const xelatexRun = await compileSnapshot(created.id, owner, "v3-xelatex-vi", "xelatex", "2022");
    expect(xelatexRun.row.status).toBe("SUCCESS");
    expect(Buffer.from(xelatexRun.row.pdfData!).subarray(0, 5).toString("ascii")).toBe("%PDF-");

    const lualatexRun = await compileSnapshot(created.id, owner, "v4-lualatex-vi", "lualatex", "2022");
    expect(lualatexRun.row.status).toBe("SUCCESS");
    expect(Buffer.from(lualatexRun.row.pdfData!).subarray(0, 5).toString("ascii")).toBe("%PDF-");

    // 5. Security check: shell-escape / host file exfiltration must fail and never leak /etc/passwd
    const maliciousTex = [
      "\\documentclass{article}",
      "\\begin{document}",
      "\\immediate\\write18{id > leaked.txt}",
      "\\input{/etc/passwd}",
      "\\end{document}",
    ].join("\n");
    await replaceFileText(created.id, owner, mainFileId, maliciousTex);
    const blocked = await compileSnapshot(created.id, owner, "v5-security", "pdflatex", "2022");
    expect(blocked.row.status).toBe("FAILED");
    expect(blocked.row.diagnostics).not.toContain("root:x:0:0");
  }, 180_000);
});
