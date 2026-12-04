import { Router, type Request, type Response } from "express";
import type { CommunityPostScheduleInput } from "@trend/shared-types";
import { AppError } from "../../common/exceptions/app-error.js";
import { requireAuth, requireSystemRole } from "../../common/middleware/auth.js";
import { validate } from "../../common/middleware/validate.js";
import { communityPostsService } from "./community-posts.service.js";
import { IdParamsSchema, ScheduleInputSchema } from "./dto/community-posts.schema.js";

/** Admin → Community posts: schedules of AI news digests published to the forum. */
export const adminCommunityPostsRouter: Router = Router();
adminCommunityPostsRouter.use(requireAuth, requireSystemRole("ADMIN"));

adminCommunityPostsRouter.get("/targets", async (_req: Request, res: Response) => {
  res.json({ success: true, data: await communityPostsService.targets() });
});
adminCommunityPostsRouter.get("/", async (_req: Request, res: Response) => {
  res.json({ success: true, data: await communityPostsService.list() });
});
adminCommunityPostsRouter.post("/", validate(ScheduleInputSchema, "body"), async (req: Request, res: Response) => {
  res.status(201).json({ success: true, data: await communityPostsService.create(req.body as CommunityPostScheduleInput, req.user!.sub) });
});
adminCommunityPostsRouter.put("/:id", validate(IdParamsSchema, "params"), validate(ScheduleInputSchema, "body"), async (req: Request, res: Response) => {
  res.json({ success: true, data: await communityPostsService.update(String(req.params.id), req.body as CommunityPostScheduleInput, req.user!.sub) });
});
adminCommunityPostsRouter.delete("/:id", validate(IdParamsSchema, "params"), async (req: Request, res: Response) => {
  await communityPostsService.remove(String(req.params.id), req.user!.sub);
  res.json({ success: true, data: { deleted: true } });
});
adminCommunityPostsRouter.get("/:id/runs", validate(IdParamsSchema, "params"), async (req: Request, res: Response) => {
  res.json({ success: true, data: await communityPostsService.runs(String(req.params.id)) });
});
adminCommunityPostsRouter.post("/:id/run", validate(IdParamsSchema, "params"), async (req: Request, res: Response) => {
  res.status(202).json({ success: true, data: await communityPostsService.runNow(String(req.params.id), req.user!.sub) });
});

/** Public illustrations of published posts. Ids are random UUIDs and the posts are public forum content. */
export const communityPostImagesRouter: Router = Router();
communityPostImagesRouter.get("/:id", validate(IdParamsSchema, "params"), async (req: Request, res: Response) => {
  const image = await communityPostsService.image(String(req.params.id));
  if (!image) throw AppError.notFound("Image not found");
  res.setHeader("Content-Type", image.mimeType);
  res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  res.send(image.data);
});
