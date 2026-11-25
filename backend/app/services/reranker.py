from functools import lru_cache

from app.config import settings
from sentence_transformers import CrossEncoder


@lru_cache(maxsize=1)
def _model() -> CrossEncoder:
    return CrossEncoder(settings.reranker_model)


def warm_up() -> None:
    _model()


def rerank(query: str, candidates: list[dict], top_k: int) -> list[dict]:
    if not candidates:
        return []
    scores = _model().predict([(query, c["content"]) for c in candidates])
    ranked = sorted(
        zip(candidates, scores), key=lambda pair: float(pair[1]), reverse=True
    )
    return [{**chunk, "score": float(score)} for chunk, score in ranked[:top_k]]
