# RAG Study Assistant — Phase 3: Streaming Answers (SSE)

**Goal:** show the answer word by word as the LLM writes it, instead of making the user stare at a spinner until the whole answer is ready.

Streaming does not make the model faster. It makes the app **feel** much faster, because the first words appear after the retrieval step instead of after the entire generation. For a local 31B model that can be the difference between waiting 1–2 seconds and waiting 20.

| File | Change |
|---|---|
| `app/services/llm.py` | **Add** `generate_stream()` (Ollama + Gemini) |
| `app/services/rag.py` | **Split** retrieval out of `answer_question` |
| `app/routers/chat.py` | **Add** `POST /chat/stream` (full file below) |
| `tests/test_chat_stream.py` | **New** tests |
| `README` | Add a before/after timing measurement |

Nothing else changes. `POST /chat` keeps working exactly as before, so your existing tests stay green.

---

## 1. Design: the streaming protocol

### Why SSE (and not WebSockets)

The server only needs to push text to the client in one direction. **Server-Sent Events** is plain HTTP, works through proxies and tunnels, and needs no extra library. WebSockets are for two-way chat, which you do not need.

### Why `POST` + `fetch`, not the browser's `EventSource`

`EventSource` only supports `GET` and cannot send headers such as `X-API-Key` or a login token. Your request needs a JSON body and headers, so the frontend uses `fetch` and reads the response body as a stream (a snippet is in section 7).

### The events

Each event is a small block of text ending with a blank line:

```text
event: meta
data: {"conversation_id": "…", "sources": [ … ]}

event: token
data: {"text": "Force "}

event: token
data: {"text": "is a push "}

event: done
data: {"conversation_id": "…"}
```

| Event | When | Why it exists |
|---|---|---|
| `meta` | First, right after retrieval | The UI can show the sources and the conversation id **while** the answer is still being written |
| `token` | Once per piece of text | The actual answer |
| `done` | After the answer is saved | Tells the UI the stream finished cleanly |
| `error` | Instead of `done` on failure | Once the first byte is sent, the HTTP status is already `200`, so errors must travel **inside** the stream |

### Two design decisions worth understanding

1. **Retrieval happens before the stream starts.** A wrong conversation id gives a proper `404`, and a database failure gives a proper `500`. Only generation problems become `error` events.
2. **The stream saves the answer with its own database session.** The request's session can be closed by FastAPI before a long stream finishes (the timing differs between FastAPI versions). Opening a fresh `SessionLocal()` for the final save works on every version.

---

## 2. Step 1 — Streaming from the LLM

### Add to `app/services/llm.py`

Update the imports at the top:

```python
import json
from collections.abc import Iterator
from functools import lru_cache

import httpx

from app.config import settings
```

Then add these functions (keep `generate`, `_ollama`, `_gemini_client` and `_gemini` exactly as they are):

```python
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
        if chunk.text:
            yield chunk.text
```

**Why it works:** `with httpx.stream(...)` keeps the connection open and hands you lines as they arrive. If the user closes the page, Python closes the generator, which exits the `with` block, which closes the connection to Ollama. That stops the model from generating text nobody will read.

### Verify Step 1

```bash
cd backend
uv run python -c "
from app.services.llm import generate_stream
for piece in generate_stream('Count from 1 to 5, one number per line.'):
    print(repr(piece))
"
```

You should see several small pieces printed one after another, not a single block. If you get one big piece, check that `LLM_PROVIDER` and the model name are right.

---

## 3. Step 2 — Split retrieval from generation

The streaming endpoint needs the retrieved chunks first and the generation second, with the stream in between. Right now `answer_question` does both in one call.

### In `app/services/rag.py`, replace `answer_question` with these two functions

```python
def retrieve_chunks(
    db: Session, owner_id: str, question: str, top_k: int | None = None
) -> list[dict]:
    top_k = top_k or settings.default_top_k

    candidates = dense_search(db, owner_id, embed_query(question), settings.retrieve_k)
    if settings.use_hybrid:
        keyword_hits = fts_search(db, owner_id, question, settings.retrieve_k)
        candidates = rrf(candidates, keyword_hits, limit=settings.retrieve_k)

    return rerank(question, candidates, top_k)


def answer_question(
    db: Session, owner_id: str, question: str, top_k: int | None = None
) -> tuple[str, list[dict]]:
    chunks = retrieve_chunks(db, owner_id, question, top_k)
    if not chunks:
        return NO_ANSWER, []
    return generate(build_prompt(question, chunks)), chunks
```

The behavior of `answer_question` is identical to before; it just reuses `retrieve_chunks`. Your existing tests monkeypatch `answer_question`, so they are unaffected.

### Verify Step 2

```bash
uv run pytest -q
```

All Phase 2 tests should still pass.

---

## 4. Step 3 — The streaming endpoint

This is the full `app/routers/chat.py`. The `/chat` endpoint and the messages endpoint are unchanged apart from reusing a small `_build_sources` helper.

```python
import json
import logging
import time
import uuid

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.db import SessionLocal, get_db
from app.models import Conversation, Message
from app.schemas import ChatRequest, ChatResponse, MessageOut, SourceOut
from app.security import get_owner_id, require_api_key
from app.services.llm import LLMError, generate_stream
from app.services.rag import NO_ANSWER, answer_question, build_prompt, retrieve_chunks

log = logging.getLogger(__name__)

router = APIRouter(prefix="/chat", tags=["chat"], dependencies=[Depends(require_api_key)])


# ------------------------------------------------------------------ helpers
def _get_owned_conversation(
    db: Session, owner_id: str, conversation_id: uuid.UUID
) -> Conversation:
    conv = db.get(Conversation, conversation_id)
    if conv is None or conv.owner_id != owner_id:
        raise HTTPException(404, "Conversation not found")
    return conv


def _build_sources(chunks: list[dict]) -> list[SourceOut]:
    return [
        SourceOut(
            source_id=f"S{i}",
            document_id=c["document_id"],
            filename=c["filename"],
            page=c["page"],
            chunk_index=c["chunk_index"],
            score=c["score"],
            snippet=c["content"][:300],
        )
        for i, c in enumerate(chunks, start=1)
    ]


def _sse(event: str, data: dict) -> str:
    """Format one Server-Sent Event. json.dumps keeps the data on a single line."""
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


def _save_exchange(
    conversation_id: uuid.UUID,
    owner_id: str,
    is_new: bool,
    question: str,
    answer: str,
    sources: list[SourceOut],
) -> None:
    """Persist one question/answer pair using its OWN session (see section 1)."""
    with SessionLocal() as db:
        if is_new:
            db.add(Conversation(id=conversation_id, owner_id=owner_id))
            db.flush()  # the conversation row must exist before its messages
        db.add_all(
            [
                Message(conversation_id=conversation_id, role="user", content=question),
                Message(
                    conversation_id=conversation_id,
                    role="assistant",
                    content=answer,
                    sources=[s.model_dump(mode="json") for s in sources],
                ),
            ]
        )
        db.commit()


# ---------------------------------------------------------- normal endpoint
@router.post("", response_model=ChatResponse)
def chat(
    body: ChatRequest,
    db: Session = Depends(get_db),
    owner_id: str = Depends(get_owner_id),
):
    if body.conversation_id:
        conv = _get_owned_conversation(db, owner_id, body.conversation_id)
    else:
        conv = Conversation(owner_id=owner_id)
        db.add(conv)
        db.flush()

    try:
        answer, chunks = answer_question(db, owner_id, body.question, body.top_k)
    except LLMError:
        log.exception("LLM call failed")
        raise HTTPException(502, "The language model is unavailable. Please try again.")

    sources = _build_sources(chunks)
    db.add_all(
        [
            Message(conversation_id=conv.id, role="user", content=body.question),
            Message(
                conversation_id=conv.id,
                role="assistant",
                content=answer,
                sources=[s.model_dump(mode="json") for s in sources],
            ),
        ]
    )
    db.commit()

    return ChatResponse(conversation_id=conv.id, answer=answer, sources=sources)


# -------------------------------------------------------- streaming endpoint
@router.post("/stream")
def chat_stream(
    body: ChatRequest,
    db: Session = Depends(get_db),
    owner_id: str = Depends(get_owner_id),
):
    started = time.perf_counter()

    # Everything that can fail with a proper HTTP status happens BEFORE streaming.
    if body.conversation_id:
        _get_owned_conversation(db, owner_id, body.conversation_id)
        conversation_id, is_new = body.conversation_id, False
    else:
        conversation_id, is_new = uuid.uuid4(), True  # row is created when the answer is saved

    chunks = retrieve_chunks(db, owner_id, body.question, body.top_k)
    sources = _build_sources(chunks)
    prompt = build_prompt(body.question, chunks) if chunks else None
    question = body.question

    def event_stream():
        parts: list[str] = []

        yield _sse(
            "meta",
            {
                "conversation_id": str(conversation_id),
                "sources": [s.model_dump(mode="json") for s in sources],
            },
        )

        try:
            if prompt is None:
                parts.append(NO_ANSWER)
                yield _sse("token", {"text": NO_ANSWER})
            else:
                for piece in generate_stream(prompt):
                    if not parts:
                        log.info("time to first token: %.2fs", time.perf_counter() - started)
                    parts.append(piece)
                    yield _sse("token", {"text": piece})
        except LLMError:
            log.exception("LLM stream failed")
            yield _sse("error", {"message": "The language model is unavailable. Please try again."})
            return

        answer = "".join(parts).strip()
        if not answer:
            yield _sse("error", {"message": "The language model returned an empty answer."})
            return

        try:
            _save_exchange(conversation_id, owner_id, is_new, question, answer, sources)
        except Exception:
            log.exception("Could not save the exchange")
            yield _sse("error", {"message": "The answer could not be saved."})
            return

        log.info("stream finished in %.2fs", time.perf_counter() - started)
        yield _sse("done", {"conversation_id": str(conversation_id)})

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",  # stops nginx-style proxies from holding the stream back
        },
    )


# ----------------------------------------------------------------- history
@router.get("/{conversation_id}/messages", response_model=list[MessageOut])
def get_messages(
    conversation_id: uuid.UUID,
    db: Session = Depends(get_db),
    owner_id: str = Depends(get_owner_id),
):
    return _get_owned_conversation(db, owner_id, conversation_id).messages
```

### Why the endpoint is a plain `def`, not `async def`

`StreamingResponse` accepts a normal (blocking) generator and runs it in a thread pool for you. That is exactly what you want here, because the Ollama call and the model code are blocking. Do not turn it into `async def` unless you also switch to async HTTP clients, or one slow stream will freeze every other request.

### Verify Step 3

Start the server, then:

```bash
export KEY=replace-with-your-api-key

curl -N -X POST localhost:8000/chat/stream \
  -H "X-API-Key: $KEY" -H "Content-Type: application/json" \
  -d '{"question": "What is force?"}'
```

`-N` turns off curl's own buffering. You should see:

1. one `meta` event immediately after retrieval
2. many `token` events arriving gradually
3. one `done` event

Then measure the difference, which is the evidence for your README:

```bash
# Normal endpoint: nothing arrives until the whole answer is ready
curl -s -o /dev/null -X POST localhost:8000/chat \
  -H "X-API-Key: $KEY" -H "Content-Type: application/json" \
  -d '{"question": "What is force?"}' \
  -w "normal  | first byte: %{time_starttransfer}s | total: %{time_total}s\n"

# Streaming endpoint: first byte arrives early
curl -s -N -o /dev/null -X POST localhost:8000/chat/stream \
  -H "X-API-Key: $KEY" -H "Content-Type: application/json" \
  -d '{"question": "What is force?"}' \
  -w "stream  | first byte: %{time_starttransfer}s | total: %{time_total}s\n"
```

The **total** time should be about the same. The **first byte** time for streaming should be much smaller. The server log also prints `time to first token` and `stream finished in`.

Also check the database: the exchange should be saved after a stream.

```bash
psql -U rag_user -h localhost rag -c "select role, left(content, 60) from messages order by id desc limit 2;"
```

---

## 5. Step 4 — Tests

Create `tests/test_chat_stream.py`:

```python
import json
import uuid

from sqlalchemy import func, select

from app.models import Conversation
from app.services.llm import LLMError
from app.services.rag import NO_ANSWER


def fake_chunk():
    return {
        "chunk_id": uuid.uuid4(),
        "document_id": uuid.uuid4(),
        "filename": "guide.pdf",
        "page": 4,
        "chunk_index": 2,
        "content": "Force is a push or a pull.",
        "score": 0.93,
    }


def parse_sse(text):
    events = []
    for block in text.strip().split("\n\n"):
        event_line, data_line = block.split("\n", 1)
        events.append(
            (event_line.removeprefix("event: "), json.loads(data_line.removeprefix("data: ")))
        )
    return events


def patch_retrieval(monkeypatch, chunks):
    monkeypatch.setattr(
        "app.routers.chat.retrieve_chunks", lambda db, owner, question, top_k=None: chunks
    )


def test_stream_sends_meta_tokens_done_and_saves_history(client, auth, monkeypatch):
    patch_retrieval(monkeypatch, [fake_chunk()])
    monkeypatch.setattr(
        "app.routers.chat.generate_stream", lambda prompt: iter(["Force ", "is a push ", "[S1]."])
    )

    response = client.post("/chat/stream", headers=auth, json={"question": "What is force?"})

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/event-stream")
    events = parse_sse(response.text)
    names = [name for name, _ in events]
    assert names[0] == "meta"
    assert names[-1] == "done"
    assert names.count("token") == 3

    meta = events[0][1]
    assert meta["sources"][0]["source_id"] == "S1"

    history = client.get(f"/chat/{meta['conversation_id']}/messages", headers=auth).json()
    assert [m["role"] for m in history] == ["user", "assistant"]
    assert history[1]["content"] == "Force is a push [S1]."


def test_stream_reports_llm_failure_and_stores_nothing(client, auth, db, monkeypatch):
    patch_retrieval(monkeypatch, [fake_chunk()])

    def broken(prompt):
        yield "Fo"
        raise LLMError("model died")

    monkeypatch.setattr("app.routers.chat.generate_stream", broken)

    response = client.post("/chat/stream", headers=auth, json={"question": "What is force?"})

    names = [name for name, _ in parse_sse(response.text)]
    assert names[-1] == "error"
    assert "done" not in names
    assert db.scalar(select(func.count()).select_from(Conversation)) == 0


def test_stream_without_relevant_chunks_returns_no_answer_message(client, auth, monkeypatch):
    patch_retrieval(monkeypatch, [])

    response = client.post("/chat/stream", headers=auth, json={"question": "Unrelated?"})

    events = parse_sse(response.text)
    assert events[0][1]["sources"] == []
    assert ("token", {"text": NO_ANSWER}) in events
    assert events[-1][0] == "done"


def test_stream_unknown_conversation_returns_404_before_streaming(client, auth):
    body = {"question": "hi", "conversation_id": str(uuid.uuid4())}
    assert client.post("/chat/stream", headers=auth, json=body).status_code == 404


def test_stream_requires_api_key(client):
    assert client.post("/chat/stream", json={"question": "hi"}).status_code == 401
```

Run:

```bash
uv run pytest -q
```

### What these tests protect

| Test | Protects against |
|---|---|
| meta → tokens → done + history | Broken event order, answer not saved, wrong text saved |
| LLM failure | Half-saved conversations, errors with no signal to the client |
| No relevant chunks | The "I could not find..." path crashing on `prompt is None` |
| Unknown conversation | Streaming starting before ownership is checked |
| API key | An unprotected new route (easy to forget on a new endpoint) |

Like in Phase 2: temporarily break something (for example remove `yield _sse("done", ...)`) and confirm a test fails.

---

## 6. Step 5 — Frontend client (preparation for the next phase)

You do not need this to finish Phase 3, but it shows how the stream is consumed. This is plain JavaScript that you will reuse in Next.js. For local experiments only, it takes the API key as a parameter; in the real app the browser will use the user's login instead.

```js
export async function streamChat({
  question, conversationId, apiKey, signal,
  onMeta, onToken, onDone, onError,
}) {
  const res = await fetch("http://localhost:8000/chat/stream", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-API-Key": apiKey },
    body: JSON.stringify({ question, conversation_id: conversationId ?? null }),
    signal, // pass an AbortController signal to implement a "Stop" button
  });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    // an event ends with a blank line; network chunks can split events anywhere
    let end;
    while ((end = buffer.indexOf("\n\n")) !== -1) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);

      const event = /^event: (.*)$/m.exec(block)?.[1];
      const data = JSON.parse(/^data: (.*)$/m.exec(block)?.[1] ?? "null");

      if (event === "meta") onMeta?.(data);
      else if (event === "token") onToken?.(data.text);
      else if (event === "done") onDone?.(data);
      else if (event === "error") onError?.(data.message);
    }
  }
}
```

The key idea is the `buffer`: the network may cut an event in half, so you only parse a block once its closing blank line has arrived.

---

## 7. Design notes and known limits

| Topic | What to know | If it matters later |
|---|---|---|
| **One thread per active stream** | Each running stream occupies a thread-pool thread for its full duration. The default pool is around 40 threads, so roughly that many simultaneous answers. Plenty for a portfolio demo. | Async HTTP client + async endpoint, or a separate LLM worker |
| **User closes the tab** | The generator is closed, the connection to Ollama is closed, generation stops. The partial answer is **not** saved. | Save partial answers in a `finally` block if you want them in history |
| **Proxy buffering** | Some proxies hold responses until they finish, which destroys streaming. `X-Accel-Buffering: no` handles nginx-style proxies. | Check this when you deploy behind a tunnel or reverse proxy |
| **First event waits for retrieval** | The `meta` event only arrives after embedding + search + reranking. | Send an early `status` event by moving retrieval inside the generator (with its own session) |
| **Swagger UI** | `/docs` cannot display a live stream well. | Test with `curl -N` |
| **Citations arrive mid-stream** | `[S1]` appears while text is still coming. The `meta` event already delivered the sources, so the UI can link them immediately. | Nothing to do; this is a feature |

---

## Definition of done for Phase 3

- [ ] `curl -N` shows `meta`, gradual `token` events, then `done`
- [ ] First-byte time for streaming is clearly lower than for `/chat` (record both numbers)
- [ ] The exchange appears in the `messages` table after a stream
- [ ] Stopping Ollama mid-answer produces an `error` event, not a hung connection
- [ ] Closing `curl` (Ctrl+C) mid-stream stops the model (watch Ollama's GPU/CPU usage drop)
- [ ] `uv run pytest -q` is fully green, including `test_chat_stream.py`
- [ ] Commit: `feat: streaming chat endpoint (SSE)`, with the timing numbers in the commit message or README

## What comes after Phase 3

1. **Next.js frontend with real login.** The streaming client above plugs into the chat UI, and the API key is replaced by per-user authentication through `get_owner_id()`.
2. **Follow-up questions.** Rewrite "what about the second one?" into a standalone question using the stored history, before retrieval.
3. **Job queue for ingestion**, then **Docker Compose** and **deployment**.
