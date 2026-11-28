import uuid

from app.models import Conversation
from app.security import LOCAL_OWNER_ID


def test_conversation_list_is_newest_first_and_private(client, db):
    for owner, title in [
        (LOCAL_OWNER_ID, "first"),
        ("someone-else", "not mine"),
        (LOCAL_OWNER_ID, "second"),
    ]:
        db.add(Conversation(owner_id=owner, title=title))
        db.commit()  # separate transactions so created_at differs

    titles = [c["title"] for c in client.get("/chat/conversations").json()]
    assert titles == ["second", "first"]


def test_chat_sets_the_conversation_title(client, monkeypatch):
    monkeypatch.setattr(
        "app.routers.chat.answer_question",
        lambda db, owner, question, top_k=None: ("An answer.", []),
    )
    client.post("/chat", json={"question": "What is force?"})

    conversations = client.get("/chat/conversations").json()
    assert conversations[0]["title"] == "What is force?"


def test_delete_conversation_is_owner_only(client, db):
    theirs = Conversation(owner_id="someone-else", title="theirs")
    mine = Conversation(owner_id=LOCAL_OWNER_ID, title="mine")
    db.add_all([theirs, mine])
    db.commit()

    assert client.delete(f"/chat/{theirs.id}").status_code == 404
    assert client.delete(f"/chat/{mine.id}").status_code == 204
    assert client.delete(f"/chat/{uuid.uuid4()}").status_code == 404
