import os
import sys

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BASE_DIR not in sys.path:
    sys.path.insert(0, BASE_DIR)

os.environ.setdefault("JWT_SECRET", "test-secret-" + "x" * 40)

import pytest
from app.config import settings
from app.db import engine
from app.models import Base

@pytest.fixture(autouse=True)
def setup_tables():
    Base.metadata.create_all(engine)
    yield
from app.db import SessionLocal, get_db
from app.main import app
from app.models import Conversation, Message, User
from app.security import create_access_token, hash_password
from fastapi.testclient import TestClient

_TEST_PASSWORD_HASH = hash_password("correct-horse-battery")


@pytest.fixture
def db():
    session = SessionLocal()
    session.query(Message).delete()
    session.query(Conversation).delete()
    session.query(User).delete()
    session.commit()
    try:
        yield session
    finally:
        session.query(Message).delete()
        session.query(Conversation).delete()
        session.query(User).delete()
        session.commit()
        session.close()


@pytest.fixture
def client(db):
    def override_get_db():
        session = SessionLocal()
        try:
            yield session
        finally:
            session.close()

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


@pytest.fixture
def user(db):
    account = User(email="test@example.com", password_hash=_TEST_PASSWORD_HASH)
    db.add(account)
    db.commit()
    return account


@pytest.fixture
def auth(user):
    return {"Authorization": f"Bearer {create_access_token(user.id)}"}