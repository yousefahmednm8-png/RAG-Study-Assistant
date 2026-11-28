
import uuid

from app.models import Conversation, User


def test_conversation_list_is_newest_first_and_private(client, auth, user, db):
    other = User(email="other@example.com", password_hash="x")
    db.add(other)
    db.commit()

    for owner, title in [(user.id, "first"), (other.id, "not mine"), (user.id, "second")]:
        db.add(Conversation(owner_id=str(owner), title=title))
        db.commit()  # separate transactions so created_at differs

    titles = [c["title"] for c in client.get("/chat/conversations", headers=auth).json()]
    assert titles == ["second", "first"]


def test_chat_sets_the_conversation_title(client, auth, monkeypatch):
    monkeypatch.setattr(
        "app.routers.chat.answer_question",
        lambda db, owner, question, top_k=None: ("An answer.", []),
    )
    client.post("/chat", headers=auth, json={"question": "What is force?"})

    conversations = client.get("/chat/conversations", headers=auth).json()
    assert conversations[0]["title"] == "What is force?"


def test_delete_conversation_is_owner_only(client, auth, user, db):
    other = User(email="other@example.com", password_hash="x")
    db.add(other)
    db.commit()
    theirs = Conversation(owner_id=str(other.id), title="theirs")
    mine = Conversation(owner_id=str(user.id), title="mine")
    db.add_all([theirs, mine])
    db.commit()

    assert client.delete(f"/chat/{theirs.id}", headers=auth).status_code == 404
    assert client.delete(f"/chat/{mine.id}", headers=auth).status_code == 204
    assert client.delete(f"/chat/{uuid.uuid4()}", headers=auth).status_code == 404