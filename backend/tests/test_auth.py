
from datetime import datetime, timedelta, timezone

import jwt

from app.config import settings
from app.models import Document, User
from app.security import create_access_token

PASSWORD = "correct-horse-battery"


def register(client, email="new@example.com", password=PASSWORD, **extra):
    return client.post("/auth/register", json={"email": email, "password": password, **extra})


def login(client, email="new@example.com", password=PASSWORD):
    return client.post("/auth/login", data={"username": email, "password": password})


def test_register_login_me_flow(client):
    created = register(client, email="New@Example.com")
    assert created.status_code == 201
    assert created.json()["email"] == "new@example.com"
    assert "password" not in created.json() and "password_hash" not in created.json()

    token = login(client).json()["access_token"]
    me = client.get("/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.json()["email"] == "new@example.com"


def test_login_is_case_insensitive_for_email(client):
    register(client)
    assert login(client, email="NEW@example.com").status_code == 200


def test_duplicate_email_returns_409(client):
    register(client)
    assert register(client).status_code == 409


def test_short_password_is_rejected(client):
    assert register(client, password="short").status_code == 422


def test_wrong_password_and_unknown_email_look_identical(client):
    register(client)
    wrong_password = login(client, password="not-the-password")
    unknown_email = login(client, email="nobody@example.com")
    assert wrong_password.status_code == unknown_email.status_code == 401
    assert wrong_password.json() == unknown_email.json()


def test_registration_can_be_closed(client, monkeypatch):
    monkeypatch.setattr(settings, "allow_registration", False)
    assert register(client).status_code == 403


def test_invite_code_is_required_when_configured(client, monkeypatch):
    monkeypatch.setattr(settings, "registration_code", "friends-only")
    assert register(client).status_code == 403
    assert register(client, invite_code="wrong").status_code == 403
    assert register(client, invite_code="friends-only").status_code == 201


def test_protected_routes_reject_missing_and_garbage_tokens(client):
    assert client.get("/documents").status_code == 401
    assert client.get("/documents", headers={"Authorization": "Bearer garbage"}).status_code == 401


def test_expired_token_is_rejected(client, user, monkeypatch):
    monkeypatch.setattr(settings, "access_token_minutes", -1)
    token = create_access_token(user.id)
    assert client.get("/auth/me", headers={"Authorization": f"Bearer {token}"}).status_code == 401


def test_token_signed_with_another_secret_is_rejected(client, user):
    forged = jwt.encode(
        {"sub": str(user.id), "exp": datetime.now(timezone.utc) + timedelta(hours=1)},
        "a-different-secret-that-is-also-long-enough",
        algorithm="HS256",
    )
    assert client.get("/auth/me", headers={"Authorization": f"Bearer {forged}"}).status_code == 401


def test_token_of_deleted_user_is_rejected(client, user, db):
    token = create_access_token(user.id)
    db.delete(user)
    db.commit()
    assert client.get("/auth/me", headers={"Authorization": f"Bearer {token}"}).status_code == 401


def test_users_cannot_see_each_others_documents(client, auth, db):
    other = User(email="other@example.com", password_hash="x")
    db.add(other)
    db.flush()
    doc = Document(owner_id=str(other.id), filename="private.pdf", status="ready")
    db.add(doc)
    db.commit()

    assert client.get("/documents", headers=auth).json() == []
    assert client.get(f"/documents/{doc.id}", headers=auth).status_code == 404