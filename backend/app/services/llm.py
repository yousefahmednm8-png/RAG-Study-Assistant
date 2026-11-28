import json
from collections.abc import Iterator
from functools import lru_cache

import httpx

from app.config import settings


class LLMError(Exception):
    """Raised when the language model cannot produce an answer."""


def generate(prompt: str) -> str:
    try:
        if settings.llm_provider == "gemini":
            return _gemini(prompt)
        return _ollama(prompt)
    except Exception as exc:  # network, quota, empty response, ...
        raise LLMError(str(exc)) from exc


def _ollama(prompt: str) -> str:
    response = httpx.post(
        f"{settings.ollama_base_url}/api/chat",
        json={
            "model": settings.ollama_model,
            "messages": [{"role": "user", "content": prompt}],
            "stream": False,
        },
        timeout=120,
    )
    response.raise_for_status()
    return response.json()["message"]["content"]


@lru_cache(maxsize=1)
def _gemini_client():
    from google import genai

    if not settings.gemini_api_key:
        raise RuntimeError("GEMINI_API_KEY is not set")
    return genai.Client(api_key=settings.gemini_api_key)


def _gemini(prompt: str) -> str:
    response = _gemini_client().models.generate_content(
        model=settings.gemini_model, contents=prompt
    )
    if not response.text:
        raise RuntimeError("Gemini returned an empty response")
    return response.text.strip()


def generate_stream(prompt: str) -> Iterator[str]:
    """Yield the answer piece by piece. Raises LLMError on any failure."""
    try:
        if settings.llm_provider == "gemini":
            yield from _gemini_stream(prompt)
        else:
            yield from _ollama_stream(prompt)
    except Exception as exc:
        raise LLMError(str(exc)) from exc


def _ollama_stream(prompt: str) -> Iterator[str]:
    payload = {
        "model": settings.ollama_model,
        "messages": [{"role": "user", "content": prompt}],
        "stream": True,
    }
    timeout = httpx.Timeout(120, connect=10)  # 120 s allowed between pieces
    with httpx.stream(
        "POST", f"{settings.ollama_base_url}/api/chat", json=payload, timeout=timeout
    ) as response:
        response.raise_for_status()
        for line in response.iter_lines():  # Ollama sends one JSON object per line
            if not line:
                continue
            data = json.loads(line)
            piece = data.get("message", {}).get("content", "")
            if piece:
                yield piece
            if data.get("done"):
                break


def _gemini_stream(prompt: str) -> Iterator[str]:
    stream = _gemini_client().models.generate_content_stream(
        model=settings.gemini_model, contents=prompt
    )
    for chunk in stream:
        # Some chunks carry no text (e.g. metadata); the caller handles an empty stream.
        if chunk.text:
            yield chunk.text
