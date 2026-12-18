import type { Request, Response } from "express";
import { fileStorageService } from "../../infrastructure/file-storage.service.js";
import { AppError } from "../../common/exceptions/app-error.js";
import type { UploadFileInput } from "./dto/files.schema.js";

export const filesController = {
  /**
   * Upload a file (image or document)
   * POST /api/v1/files/upload
   */
  async upload(req: Request<unknown, unknown, UploadFileInput>, res: Response) {
    if (!req.user) {
      return res.status(401).json({ success: false, error: { message: "Unauthorized" } });
    }

    if (!req.file) {
      throw AppError.badRequest("No file provided");
    }

    const { folder = "general" } = req.body;

    const result = await fileStorageService.uploadFile(req.file.buffer, {
      folder,
      contentType: req.file.mimetype,
      originalName: req.file.originalname,
      size: req.file.size,
    });

    res.json({
      success: true,
      data: result,
    });
  },

  /**
   * Delete a file
   * DELETE /api/v1/files
   */
  async delete(req: Request, res: Response) {
    if (!req.user) {
      return res.status(401).json({ success: false, error: { message: "Unauthorized" } });
    }

    const { url } = req.body;

    if (!url || typeof url !== "string") {
      throw AppError.badRequest("File URL is required");
    }

    await fileStorageService.deleteFile(url);

    res.json({
      success: true,
      data: { ok: true },
    });
  },
};
