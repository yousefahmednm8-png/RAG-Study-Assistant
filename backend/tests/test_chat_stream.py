import json
import uuid

from app.models import Conversation
from app.services.llm import LLMError
from app.services.rag import NO_ANSWER
from sqlalchemy import func, select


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


def test_stream_sends_meta_tokens_done_and_saves_history(client, monkeypatch):
    patch_retrieval(monkeypatch, [fake_chunk()])
    monkeypatch.setattr(
        "app.routers.chat.generate_stream", lambda prompt: iter(["Force ", "is a push ", "[S1]."])
    )

    response = client.post("/chat/stream", json={"question": "What is force?"})

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/event-stream")
    events = parse_sse(response.text)
    names = [name for name, _ in events]
    assert names[0] == "meta"
    assert names[-1] == "done"
    assert names.count("token") == 3

    meta = events[0][1]
    assert meta["sources"][0]["source_id"] == "S1"

    history = client.get(f"/chat/{meta['conversation_id']}/messages").json()
    assert [m["role"] for m in history] == ["user", "assistant"]
    assert history[1]["content"] == "Force is a push [S1]."


def test_stream_reports_llm_failure_and_stores_nothing(client, db, monkeypatch):
    patch_retrieval(monkeypatch, [fake_chunk()])

    def broken(prompt):
        yield "Fo"
        raise LLMError("model died")

    monkeypatch.setattr("app.routers.chat.generate_stream", broken)

    response = client.post("/chat/stream", json={"question": "What is force?"})

    names = [name for name, _ in parse_sse(response.text)]
    assert names[-1] == "error"
    assert "done" not in names
    assert db.scalar(select(func.count()).select_from(Conversation)) == 0


def test_stream_without_relevant_chunks_returns_no_answer_message(client, monkeypatch):
    patch_retrieval(monkeypatch, [])

    response = client.post("/chat/stream", json={"question": "Unrelated?"})

    events = parse_sse(response.text)
    assert events[0][1]["sources"] == []
    assert ("token", {"text": NO_ANSWER}) in events
    assert events[-1][0] == "done"


def test_stream_unknown_conversation_returns_404_before_streaming(client):
    body = {"question": "hi", "conversation_id": str(uuid.uuid4())}
    assert client.post("/chat/stream", json=body).status_code == 404


def test_stream_works_without_a_token(client, monkeypatch):
    patch_retrieval(monkeypatch, [])

    response = client.post("/chat/stream", json={"question": "hi"})

    assert response.status_code == 200
    assert parse_sse(response.text)[-1][0] == "done"