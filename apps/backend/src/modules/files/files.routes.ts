import { Router } from "express";
import multer from "multer";
import { requireVerifiedAuth, requireRole } from "../../common/middleware/auth.js";
import { createRateLimiter } from "../../common/middleware/rate-limit.js";
import { validate } from "../../common/middleware/validate.js";
import { filesController } from "./files.controller.js";
import { UploadFileSchema, DeleteFileSchema } from "./dto/files.schema.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 25 * 1024 * 1024, // 25MB max
  },
});

const router = Router();

// All file routes require authentication
router.use(requireVerifiedAuth);
const writes = createRateLimiter("general-file-writes", { windowMs: 60_000, limit: 20 });

// Upload file
router.post(
  "/upload",
  writes,
  upload.single("file"),
  validate(UploadFileSchema, "body"),
  filesController.upload,
);

// Delete file
router.delete(
  "/",
  // No persisted ownership contract exists for these general uploads yet.
  // Keep destructive object operations restricted until ownership is tracked.
  requireRole("admin"),
  writes,
  validate(DeleteFileSchema, "body"),
  filesController.delete,
);

export default router;
