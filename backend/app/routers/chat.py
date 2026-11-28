import json
import logging
import time
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query,Response
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import SessionLocal, get_db
from app.models import Conversation, Message
from app.schemas import ChatRequest, ChatResponse, ConversationOut, MessageOut, SourceOut
from app.security import get_current_user, get_owner_id
from app.services.llm import LLMError, generate_stream
from app.services.rag import NO_ANSWER, answer_question, build_prompt, retrieve_chunks

log = logging.getLogger(__name__)

router = APIRouter(prefix="/chat", tags=["chat"], dependencies=[Depends(get_current_user)])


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
            db.add(Conversation(id=conversation_id, owner_id=owner_id,title=question[:80]))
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
        conv = Conversation(owner_id=owner_id,title=body.question[:80])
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

@router.get("/conversations",response_model=list[ConversationOut])
def list_conversation(
    limit:int=Query(50,ge=1,le=200),
    db:Session=Depends(get_db),
    owner_id:str=Depends(get_owner_id)
):
    stmt=(
        select(Conversation)
        .where(Conversation.owner_id==owner_id)
        .order_by(Conversation.created_at.desc())
        .limit(limit)
    )
    return db.scalars(stmt).all()
@router.delete("/{conversation_id}",status_code=204)
def delete_conversation(
    conversation_id:uuid.UUID,
    db:Session=Depends(get_db),
    owner_id:str=Depends(get_owner_id),):

    db.delete(_get_owned_conversation(db,owner_id,conversation_id))
    db.commit()
    return Response(status_code=204)

# ----------------------------------------------------------------- history
@router.get("/{conversation_id}/messages", response_model=list[MessageOut])
def get_messages(
    conversation_id: uuid.UUID,
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    owner_id: str = Depends(get_owner_id),
):
    _get_owned_conversation(db, owner_id, conversation_id)
    stmt = (
        select(Message)
        .where(Message.conversation_id == conversation_id)
        .order_by(Message.id)
        .offset(offset)
        .limit(limit)
    )
    return db.scalars(stmt).all()