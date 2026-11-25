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
