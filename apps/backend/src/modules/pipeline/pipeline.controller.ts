import type { Request, Response } from "express";
import { PAPER_ANALYSIS_BACKLOG_JOB, paperAnalysisQueue } from "../../infrastructure/queue.js";
import { pipelineService } from "./pipeline.service.js";

export const pipelineController = {
  async status(_req: Request, res: Response) {
    const data = await pipelineService.getStatus();
    res.json({ success: true, data });
  },

  /** Queues a paper knowledge (AI extraction) run now instead of waiting for PAPER_ANALYSIS_CRON. */
  async triggerPaperAnalysis(_req: Request, res: Response) {
    const job = await paperAnalysisQueue.add("manual-paper-analysis", {}, PAPER_ANALYSIS_BACKLOG_JOB);
    res.status(202).json({ success: true, data: { jobId: job.id, status: "queued" } });
  },
};
