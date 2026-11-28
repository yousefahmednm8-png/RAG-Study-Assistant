import io
import logging
import uuid

from pypdf import PdfReader

from app.db import SessionLocal
from app.models import Chunk, Document
from app.services.chunking import chunk_text
from app.services.embeddings import embed_passages

log = logging.getLogger(__name__)


def _clean(text: str) -> str:
    # PostgreSQL text columns reject NUL bytes, which some PDFs contain
    return text.replace("\x00", "").strip()


def extract_pages(filename: str, data: bytes) -> list[tuple[int | None, str]]:
    """Return [(page_number_or_None, text), ...] for non-empty pages."""
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""

    if ext == "pdf":
        reader = PdfReader(io.BytesIO(data))
        pages = [
            (number, _clean(page.extract_text() or ""))
            for number, page in enumerate(reader.pages, start=1)
        ]
        return [(number, text) for number, text in pages if text]

    if ext == "txt":
        text = _clean(data.decode("utf-8", errors="ignore"))
        return [(None, text)] if text else []

    raise ValueError(f"Unsupported file type: .{ext}")


def process_document(doc_id: uuid.UUID, filename: str, data: bytes) -> None:
    """Runs in the background after the upload response has been sent."""
    with SessionLocal() as db:
        try:
            pages = extract_pages(filename, data)
            pieces = [
                (page, piece) for page, text in pages for piece in chunk_text(text)
            ]
            if not pieces:
                raise ValueError("No text could be extracted (is this a scanned PDF?)")

            vectors = embed_passages([text for _, text in pieces])

            doc = db.get(Document, doc_id)
            if doc is None:  # deleted while it was processing
                return

            db.add_all(
                Chunk(
                    document_id=doc_id,
                    chunk_index=index,
                    page=page,
                    content=text,
                    embedding=vector,
                )
                for index, ((page, text), vector) in enumerate(zip(pieces, vectors))
            )
            doc.status = "ready"
            doc.page_count = len(pages)
            db.commit()  # chunks and status change land together or not at all

        except Exception as exc:
            db.rollback()
            log.exception("Ingestion failed for document %s", doc_id)
            doc = db.get(Document, doc_id)
            if doc is not None:
                doc.status = "failed"
                doc.error = str(exc)[:500]
                db.commit()
