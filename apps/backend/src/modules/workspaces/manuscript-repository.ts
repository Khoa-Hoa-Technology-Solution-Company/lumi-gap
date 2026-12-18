import { z } from "zod";
import { zipSync, unzipSync } from "fflate";
import { AppError } from "../../common/exceptions/app-error.js";
import { manuscriptService } from "./manuscript.service.js";
import { githubManuscriptSourceSchema } from "./manuscript-github-source.js";
import { importManuscriptSchema } from "./dto/manuscript.schema.js";

const bundleSchema = z.object({ files: z.array(z.object({ path: z.string().min(1).max(240), content: z.string().max(7_000_000).regex(/^[A-Za-z0-9+/]*={0,2}$/).refine(value => value.length % 4 === 0) }).strict()).min(1).max(201) }).strict();
export const importRepositorySchema = importManuscriptSchema.extend({
  mainFile: z.string().max(240),
  repository: githubManuscriptSourceSchema.shape.repository.optional(),
  branch: githubManuscriptSourceSchema.shape.branch.optional(),
  head: githubManuscriptSourceSchema.shape.head.optional(),
}).refine(({ repository, branch, head }) => (!repository && !branch && !head) || Boolean(repository && branch && head), "Provide the repository, branch and reviewed GitHub commit together");
const bundleFiles = (archive: Uint8Array) => Object.entries(unzipSync(archive)).map(([path, bytes]) => ({ path, content: Buffer.from(bytes).toString("base64") }));
export const manuscriptRepository = {
  async import(project: string, actor: string, { repository, branch, head, ...input }: z.infer<typeof importRepositorySchema>, payload: Uint8Array) {
    await manuscriptService.list(project, actor);
    let parsed: unknown;
    try { parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(payload)); } catch { throw AppError.badRequest("Invalid source bundle"); }
    const result = bundleSchema.safeParse(parsed);
    if (!result.success) throw AppError.badRequest("Invalid source bundle");
    const files: Record<string, Uint8Array> = Object.create(null);
    for (const file of result.data.files) {
      if (Object.hasOwn(files, file.path)) throw AppError.badRequest("Duplicate source path");
      const bytes = Buffer.from(file.content, "base64");
      if (bytes.toString("base64") !== file.content) throw AppError.badRequest("Invalid source encoding");
      files[file.path] = bytes;
    }
    // Reuse the atomic import, full path/CRC/source/asset checks and retry receipts.
    const github = repository && branch && head ? { repository, branch, head } : undefined;
    return manuscriptService.importZip(project, actor, { ...input, ...(github ? { github } : {}) }, zipSync(files, { mtime: new Date("1980-01-01T00:00:00Z") }));
  },
  async source(project: string, actor: string, id: string, snapshot: string) {
    return { files: bundleFiles(await manuscriptService.export(project, actor, id, snapshot)) };
  },
  async preview(project: string, actor: string, id: string) {
    const { archive, ...version } = await manuscriptService.githubSyncPreview(project, actor, id);
    return { ...version, files: bundleFiles(archive).filter(file => file.path !== "lumigap-version.json") };
  },
};
