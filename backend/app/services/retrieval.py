import re

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Chunk, Document

# Select explicit columns so the 768-float embedding is not loaded for every hit.
_COLUMNS = (
    Chunk.id,
    Chunk.document_id,
    Document.filename,
    Chunk.page,
    Chunk.chunk_index,
    Chunk.content,
)


def _to_dict(row, score: float) -> dict:
    return {
        "chunk_id": row.id,
        "document_id": row.document_id,
        "filename": row.filename,
        "page": row.page,
        "chunk_index": row.chunk_index,
        "content": row.content,
        "score": float(score),
    }


def dense_search(db: Session, owner_id: str, query_vec: list[float], k: int) -> list[dict]:
    distance = Chunk.embedding.cosine_distance(query_vec)
    stmt = (
        select(*_COLUMNS, distance.label("distance"))
        .join(Document, Document.id == Chunk.document_id)
        .where(Document.owner_id == owner_id, Document.status == "ready")
        .order_by(distance)
        .limit(k)
    )
    return [_to_dict(row, 1 - row.distance) for row in db.execute(stmt)]


def fts_search(db: Session, owner_id: str, question: str, k: int) -> list[dict]:
    """Keyword search with Postgres full-text. Terms are OR-ed: with AND, a long
    natural-language question would almost never match any chunk."""
    terms = re.findall(r"\w+", question.lower())[:30]
    if not terms:
        return []
    tsquery = func.to_tsquery("simple", " | ".join(terms))
    rank = func.ts_rank_cd(Chunk.tsv, tsquery)
    stmt = (
        select(*_COLUMNS, rank.label("rank"))
        .join(Document, Document.id == Chunk.document_id)
        .where(
            Document.owner_id == owner_id,
            Document.status == "ready",
            Chunk.tsv.op("@@")(tsquery),
        )
        .order_by(rank.desc())
        .limit(k)
    )
    return [_to_dict(row, row.rank) for row in db.execute(stmt)]


def rrf(*rankings: list[dict], limit: int, k: int = 60) -> list[dict]:
    """Reciprocal Rank Fusion: merge several ranked lists into one."""
    items: dict = {}
    scores: dict = {}
    for ranking in rankings:
        for position, item in enumerate(ranking, start=1):
            key = item["chunk_id"]
            items.setdefault(key, item)
            scores[key] = scores.get(key, 0.0) + 1.0 / (k + position)
    best = sorted(scores, key=scores.get, reverse=True)[:limit]
    return [items[key] for key in best]