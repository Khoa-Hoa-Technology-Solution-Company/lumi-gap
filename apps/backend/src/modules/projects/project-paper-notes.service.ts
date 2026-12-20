import type { z } from "zod";
import type { ProjectPaperNote, ProjectPaperNoteList } from "@trend/shared-types";
import { AppError } from "../../common/exceptions/app-error.js";
import type { createPaperNoteSchema, updatePaperNoteSchema } from "./dto/project-research.schema.js";
import { withWorkspace, workspaceEvent, workspacePeople, workspacePerson } from "./workspace-access.js";
import { researchPaper } from "./project-evidence.service.js";

function toDto(
  row: {
    id: string;
    projectId: string;
    paperId: string;
    authorId: string;
    content: string;
    quote: string;
    locator: string;
    createdAt: Date;
    updatedAt: Date;
  },
  authorName: string,
  actorId: string,
  role: string | null,
  readOnly: boolean,
): ProjectPaperNote {
  return {
    id: row.id,
    projectId: row.projectId,
    paperId: row.paperId,
    authorId: row.authorId,
    authorName,
    content: row.content,
    quote: row.quote,
    locator: row.locator,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    canEdit: !readOnly && row.authorId === actorId,
    canDelete: !readOnly && (row.authorId === actorId || role === "OWNER"),
  };
}

export const projectPaperNotesService = {
  async list(projectId: string, actorId: string, paperId: string): Promise<ProjectPaperNoteList> {
    return withWorkspace(projectId, actorId, {}, async context => {
      const link = await researchPaper(context, paperId);
      const rows = await context.tx.projectPaperNote.findMany({
        where: { projectId: context.project.id, paperId },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        take: 200,
      });
      const people = await workspacePeople(
        context.tx,
        rows.map(row => row.authorId),
        context.actorId,
      );
      const readOnly = context.project.status === "ARCHIVED";
      return {
        items: rows.map(row =>
          toDto(row, workspacePerson(people, row.authorId).name, context.actorId, context.role, readOnly),
        ),
        legacyNote: link.notes?.trim() ? link.notes : null,
      };
    });
  },

  async create(
    projectId: string,
    actorId: string,
    paperId: string,
    input: z.infer<typeof createPaperNoteSchema>,
  ): Promise<ProjectPaperNote> {
    return withWorkspace(projectId, actorId, { write: true }, async context => {
      await researchPaper(context, paperId);
      const created = await context.tx.projectPaperNote.create({
        data: {
          projectId: context.project.id,
          paperId,
          authorId: context.actorId,
          content: input.content,
          quote: input.quote,
          locator: input.locator,
        },
      });
      await workspaceEvent(context, "PAPER_NOTE_ADDED", "PAPER_NOTE", created.id, { paperId });
      const people = await workspacePeople(context.tx, [created.authorId], context.actorId);
      return toDto(created, workspacePerson(people, created.authorId).name, context.actorId, context.role, false);
    });
  },

  async update(
    projectId: string,
    actorId: string,
    paperId: string,
    noteId: string,
    input: z.infer<typeof updatePaperNoteSchema>,
  ): Promise<ProjectPaperNote> {
    return withWorkspace(projectId, actorId, { write: true }, async context => {
      await researchPaper(context, paperId);
      const existing = await context.tx.projectPaperNote.findFirst({
        where: { id: noteId, projectId: context.project.id, paperId },
      });
      if (!existing) throw AppError.notFound("Note not found");
      if (existing.authorId !== context.actorId) {
        throw AppError.forbidden("You can only edit your own reading notes");
      }
      const updated = await context.tx.projectPaperNote.update({
        where: { id: existing.id },
        data: { content: input.content },
      });
      const people = await workspacePeople(context.tx, [updated.authorId], context.actorId);
      return toDto(updated, workspacePerson(people, updated.authorId).name, context.actorId, context.role, false);
    });
  },

  async remove(
    projectId: string,
    actorId: string,
    paperId: string,
    noteId: string,
  ): Promise<{ deleted: true; id: string }> {
    return withWorkspace(projectId, actorId, { write: true }, async context => {
      await researchPaper(context, paperId);
      const existing = await context.tx.projectPaperNote.findFirst({
        where: { id: noteId, projectId: context.project.id, paperId },
      });
      if (!existing) throw AppError.notFound("Note not found");
      if (existing.authorId !== context.actorId && context.role !== "OWNER") {
        throw AppError.forbidden("Only the note author or project owner can delete this note");
      }
      await context.tx.projectPaperNote.delete({ where: { id: existing.id } });
      return { deleted: true, id: existing.id };
    });
  },
};
