import logging
import uuid

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import Conversation, Message
from app.schemas import ChatRequest, ChatResponse, MessageOut, SourceOut
from app.security import get_owner_id, require_api_key
from app.services.llm import LLMError
from app.services.rag import answer_question

log = logging.getLogger(__name__)

router = APIRouter(prefix="/chat", tags=["chat"], dependencies=[Depends(require_api_key)])


def _get_owned_conversation(db: Session, owner_id: str, conversation_id: uuid.UUID) -> Conversation:
    conv = db.get(Conversation, conversation_id)
    if conv is None or conv.owner_id != owner_id:
        raise HTTPException(404, "Conversation not found")
    return conv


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

    sources = [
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


@router.get("/{conversation_id}/messages", response_model=list[MessageOut])
def get_messages(
    conversation_id: uuid.UUID,
    db: Session = Depends(get_db),
    owner_id: str = Depends(get_owner_id),
):
    return _get_owned_conversation(db, owner_id, conversation_id).messages