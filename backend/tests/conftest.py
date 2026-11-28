import os
import sys

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BASE_DIR not in sys.path:
    sys.path.insert(0, BASE_DIR)

import pytest
from app.db import SessionLocal, get_db, engine
from app.main import app
from app.models import Base, Conversation, Message
from fastapi.testclient import TestClient


@pytest.fixture(autouse=True)
def setup_tables():
    Base.metadata.create_all(engine)
    yield


@pytest.fixture
def db():
    session = SessionLocal()
    session.query(Message).delete()
    session.query(Conversation).delete()
    session.commit()
    try:
        yield session
    finally:
        session.query(Message).delete()
        session.query(Conversation).delete()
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
