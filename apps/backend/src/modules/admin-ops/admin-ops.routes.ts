import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { requireAuth, requireSystemRole } from "../../common/middleware/auth.js";
import { validate } from "../../common/middleware/validate.js";
import { adminOpsService } from "./admin-ops.service.js";

const AlertsQuerySchema = z.object({ lang: z.enum(["en", "vi"]).default("en"), refresh: z.enum(["true", "false"]).optional() });

/** Admin early warnings: deterministic rules over live metrics, polled by the admin dashboard. */
export const adminOpsRouter: Router = Router();
adminOpsRouter.use(requireAuth, requireSystemRole("ADMIN"));
adminOpsRouter.get("/alerts", validate(AlertsQuerySchema, "query"), async (req: Request, res: Response) => {
  const query = req.query as unknown as z.infer<typeof AlertsQuerySchema>;
  res.json({ success: true, data: await adminOpsService.alerts(query.lang, query.refresh === "true") });
});
