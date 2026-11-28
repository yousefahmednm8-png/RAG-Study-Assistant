from functools import lru_cache

import torch
from sentence_transformers import SentenceTransformer

from app.config import settings


@lru_cache(maxsize=1)
def _model() -> SentenceTransformer:
    return SentenceTransformer(
        settings.embedding_model,
        model_kwargs={"torch_dtype": torch.float16},
    )


def warm_up() -> None:
    _model()


def embed_passages(texts: list[str]) -> list[list[float]]:
    # e5 models expect the "passage: " prefix for documents
    prefixed = [f"passage: {t}" for t in texts]
    vectors = _model().encode(prefixed, batch_size=32, normalize_embeddings=True)
    return vectors.tolist()


def embed_query(query: str) -> list[float]:
    # ...and the "query: " prefix for questions
    return _model().encode(f"query: {query}", normalize_embeddings=True).tolist()
