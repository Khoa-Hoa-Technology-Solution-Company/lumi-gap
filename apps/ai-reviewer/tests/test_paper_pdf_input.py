import asyncio
from io import BytesIO
from types import SimpleNamespace

import pytest
from fastapi import HTTPException, UploadFile
from pypdf import PdfWriter

from app.internal_routes import UNREADABLE_PDF, internal_router


@pytest.mark.parametrize("route", ["review", "format-check"])
@pytest.mark.parametrize("locked", [False, True], ids=["malformed", "password-protected"])
def test_unreadable_pdf_is_an_input_error(route, locked, monkeypatch):
    def unexpected_client(*args, **kwargs):
        pytest.fail("Invalid PDFs must be rejected before contacting Gemini")

    monkeypatch.setattr("app.reviewer.genai.Client", unexpected_client)
    router = internal_router(None, SimpleNamespace(settings=lambda **kwargs: {}))
    endpoint = next(r.endpoint for r in router.routes if getattr(r, "path", None) == f"/internal/{route}")
    stream = BytesIO()
    if locked:
        writer = PdfWriter()
        writer.add_blank_page(width=612, height=792)
        writer.encrypt("test-only")
        writer.write(stream)
    else:
        stream.write(b"%PDF-1.4\n%%EOF")
    stream.seek(0)
    file = UploadFile(filename="paper.pdf", file=stream)
    with pytest.raises(HTTPException) as error:
        if route == "review":
            asyncio.run(endpoint(file=file, strictness="balanced", paper_type="auto", api_key="offline", model="test"))
        else:
            asyncio.run(endpoint(file=file, preset_name="IEEE Conference · A4"))
    assert error.value.status_code == 422
    assert error.value.detail == UNREADABLE_PDF
