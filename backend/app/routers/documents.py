import uuid
from pathlib import Path

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    HTTPException,
    Query,
    Response,
    UploadFile,
)
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.models import Document
from app.schemas import DocumentOut
from app.services.ingestion import process_document

from app.security import get_current_user, get_owner_id

router = APIRouter(
    prefix="/documents", tags=["documents"], dependencies=[Depends(get_current_user)]
)

ALLOWED_EXTENSIONS = {".pdf", ".txt"}


def _get_owned(db: Session, owner_id: str, doc_id: uuid.UUID) -> Document:
    doc = db.get(Document, doc_id)
    if doc is None or doc.owner_id != owner_id:
        raise HTTPException(404, "Document not found")
    return doc


@router.post("", response_model=DocumentOut, status_code=202)
def upload_document(
    file: UploadFile,
    background: BackgroundTasks,
    db: Session = Depends(get_db),
    owner_id: str = Depends(get_owner_id),
):
    name = Path(file.filename or "").name
    ext = Path(name).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(415, "Only PDF and TXT files are supported")

    limit = settings.max_upload_mb * 1024 * 1024
    data = file.file.read(limit + 1)
    if not data:
        raise HTTPException(400, "The file is empty")
    if len(data) > limit:
        raise HTTPException(413, f"File is larger than {settings.max_upload_mb} MB")
    if ext == ".pdf" and not data.startswith(b"%PDF"):
        raise HTTPException(400, "The file is not a valid PDF")

    doc = Document(owner_id=owner_id, filename=name[:255])
    db.add(doc)
    db.commit()
    db.refresh(doc)

    background.add_task(process_document, doc.id, name, data)
    return doc


@router.get("", response_model=list[DocumentOut])
def list_documents(
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    owner_id: str = Depends(get_owner_id),
):
    stmt = (
        select(Document)
        .where(Document.owner_id == owner_id)
        .order_by(Document.created_at.desc())
        .offset(offset)
        .limit(limit)
    )
    return db.scalars(stmt).all()


@router.get("/{doc_id}", response_model=DocumentOut)
def get_document(
    doc_id: uuid.UUID,
    db: Session = Depends(get_db),
    owner_id: str = Depends(get_owner_id),
):
    return _get_owned(db, owner_id, doc_id)


@router.delete("/{doc_id}", status_code=204)
def delete_document(
    doc_id: uuid.UUID,
    db: Session = Depends(get_db),
    owner_id: str = Depends(get_owner_id),
):
    db.delete(_get_owned(db, owner_id, doc_id))
    db.commit()
    return Response(status_code=204)