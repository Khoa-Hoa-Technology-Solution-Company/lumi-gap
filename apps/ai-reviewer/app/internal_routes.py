from __future__ import annotations

import shutil
import tempfile
import uuid
from pathlib import Path
from typing import Any, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from pdfplumber.utils.exceptions import PdfminerException
from pydantic import BaseModel
from pypdf.errors import PyPdfError

from app.config import ALLOWED_STRICTNESS, OUTPUT_DIR, UPLOAD_DIR, system_gemini_base_url
from app.format_checker import PRESETS, analyze_format, report_markdown
from app.reviewer import ALLOWED_PAPER_TYPES, GeminiReviewProvider, safe_slug, write_artifacts
from app.security import Security
from app.pdf_utils import NoTextLayerError
from app.pre_review import PreReviewRequest, run_pre_review
from app.rag_routes import rag_router
from app.internal_auth import verify_internal_key

UNREADABLE_PDF = "Không thể đọc PDF. Hãy kiểm tra tệp có bị hỏng hoặc đặt mật khẩu, rồi xuất lại PDF và thử lại."


def internal_router(database, security: Security) -> APIRouter:
    router = APIRouter(prefix="/internal", dependencies=[Depends(verify_internal_key)])
    router.include_router(rag_router)

    @router.get("/health")
    def internal_health() -> dict[str, Any]:
        settings = security.settings(reveal=False)
        return {
            "status": "ok",
            "service": "ai-reviewer",
            "system_gemini_configured": bool(settings.get("gemini_api_key")),
            "gemini_model": settings.get("gemini_model", "gemini-2.0-flash"),
        }

    @router.get("/format-presets")
    def get_presets() -> list[dict[str, Any]]:
        return [
            {
                "name": p["name"],
                "description": p.get("description", ""),
                "source_url": p.get("source_url", ""),
                "rules": p.get("rules", {}),
            }
            for p in PRESETS
        ]

    @router.post("/pre-review")
    def pre_review(payload: PreReviewRequest) -> dict[str, Any]:
        settings = security.settings(reveal=True)
        api_key = settings.get("gemini_api_key")
        if not api_key:
            raise HTTPException(status_code=503, detail="AI pre-review is disabled because Gemini is not configured")
        model = settings.get("gemini_model", "gemini-3.7-flash")
        try:
            analysis = run_pre_review(payload, api_key=api_key, model=model, base_url=system_gemini_base_url())
            return {"status": "completed", "provider": "gemini", "model": model, "analysis": analysis}
        except ValueError as exc:
            raise HTTPException(status_code=502, detail=str(exc)) from exc
        except Exception as exc:
            raise HTTPException(status_code=502, detail="AI pre-review could not produce valid structured analysis") from exc

    @router.post("/format-check")
    async def format_check(
        file: UploadFile = File(None),
        preset_name: str = Form("IEEE Conference · A4"),
    ) -> dict[str, Any]:
        selected_preset = next((p for p in PRESETS if p["name"] == preset_name), None)
        if not selected_preset:
            allowed = ", ".join(p["name"] for p in PRESETS)
            raise HTTPException(status_code=422, detail=f"Mẫu định dạng không hợp lệ: {preset_name}. Hỗ trợ: {allowed}")

        temp_file: Optional[Path] = None
        target_path: Optional[Path] = None

        try:
            if not file:
                raise HTTPException(status_code=400, detail="Cần cung cấp file PDF")
            suffix = Path(file.filename or "paper.pdf").suffix
            with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
                shutil.copyfileobj(file.file, tmp)
                temp_file = Path(tmp.name)
            target_path = temp_file

            analysis = analyze_format(target_path, selected_preset)
            markdown = report_markdown(analysis)
            outcome = analysis.get("outcome", "needs_manual_review")
            counts = analysis.get("counts", {"pass": 0, "fail": 0, "warning": 0, "not_assessed": 0})
            if outcome == "checks_passed":
                summary = f"Đạt tất cả phép kiểm tra tự động ({counts.get('pass', 0)} mục đạt)."
            elif outcome == "needs_changes":
                summary = (
                    f"Phát hiện {counts.get('fail', 0)} lỗi cần chỉnh sửa · "
                    f"{counts.get('pass', 0)} đạt, {counts.get('warning', 0)} cần đối chiếu."
                )
            else:
                summary = (
                    f"0 lỗi bắt buộc · {counts.get('pass', 0)} mục đạt, "
                    f"{counts.get('warning', 0)} cần đối chiếu, {counts.get('not_assessed', 0)} kiểm tra thủ công."
                )

            return {
                "preset": selected_preset["name"],
                "preset_description": selected_preset.get("description", ""),
                "source_url": selected_preset.get("source_url", ""),
                "rules": selected_preset.get("rules", {}),
                "outcome": outcome,
                "passed": outcome == "checks_passed",
                "counts": counts,
                "findings": analysis.get("findings", []),
                "limitations": analysis.get("limitations", []),
                "summary": summary,
                "measurements": analysis.get("measurements", {}),
                "report_markdown": markdown,
            }
        except HTTPException:
            raise
        except PdfminerException as exc:
            raise HTTPException(status_code=422, detail=UNREADABLE_PDF) from exc
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        finally:
            if temp_file and temp_file.exists():
                temp_file.unlink(missing_ok=True)

    @router.post("/review")
    async def review_paper(
        file: UploadFile = File(None),
        strictness: str = Form("balanced"),
        paper_type: str = Form("auto"),
        api_key: Optional[str] = Form(None),
        model: Optional[str] = Form(None),
    ) -> dict[str, Any]:
        if strictness not in ALLOWED_STRICTNESS:
            raise HTTPException(status_code=422, detail=f"Strictness phải là một trong {ALLOWED_STRICTNESS}")
        if paper_type not in ALLOWED_PAPER_TYPES:
            raise HTTPException(status_code=422, detail=f"Loại bài báo phải là một trong {ALLOWED_PAPER_TYPES}")

        settings = security.settings(reveal=True)
        active_key = api_key or settings.get("gemini_api_key")
        if not active_key:
            raise HTTPException(status_code=503, detail="Gemini API Key chưa được cấu hình")

        active_model = model or settings.get("gemini_model", "gemini-2.0-flash")

        temp_file: Optional[Path] = None
        target_path: Optional[Path] = None

        try:
            if not file:
                raise HTTPException(status_code=400, detail="Cần cung cấp file PDF")
            suffix = Path(file.filename or "paper.pdf").suffix
            with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
                shutil.copyfileobj(file.file, tmp)
                temp_file = Path(tmp.name)
            target_path = temp_file

            provider = GeminiReviewProvider(model=active_model, api_key=active_key, base_url=None if api_key else system_gemini_base_url())
            result = provider.review(target_path, strictness, paper_type=paper_type)

            job_id = int(uuid.uuid4().int % 1_000_000_000)
            scores, report, out_dir = write_artifacts(result, target_path, strictness, job_id)

            rec = (
                result.get("overall_recommendation", {}).get("decision")
                or result.get("recommendation")
                or "Borderline"
            )
            bilingual_review = result.get("remarks", {}) or result.get("review", {})

            return {
                "success": True,
                "strictness": strictness,
                "paper_type": paper_type,
                "model": active_model,
                "profile": result.get("profile", {}),
                "scores": scores,
                "bilingual_review": bilingual_review,
                "recommendation": rec,
                "analysis": {
                    "paper_type": paper_type,
                    "issues": result.get("issues", []),
                    "claims": result.get("claims", []),
                    "reproducibility": result.get("reproducibility"),
                    "validation_warnings": result.get("validation_warnings", []),
                    "criteria": result.get("criteria", {}),
                },
                "report_markdown": report,
                "artifacts_dir": str(out_dir.resolve()),
            }
        except HTTPException:
            raise
        except NoTextLayerError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        except PyPdfError as exc:
            raise HTTPException(status_code=422, detail=UNREADABLE_PDF) from exc
        except Exception as exc:
            raise HTTPException(status_code=500, detail="Không thể hoàn tất phản biện bài báo.") from exc
        finally:
            if temp_file and temp_file.exists():
                temp_file.unlink(missing_ok=True)

    return router
