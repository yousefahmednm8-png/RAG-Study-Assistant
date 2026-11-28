from app.models import Document
from app.security import LOCAL_OWNER_ID


def test_endpoints_work_without_a_token(client, db):
    doc = Document(owner_id=LOCAL_OWNER_ID, filename="local.txt", status="ready")
    db.add(doc)
    db.commit()
    try:
        assert client.get("/documents").status_code == 200
        assert "local.txt" in [d["filename"] for d in client.get("/documents").json()]
        assert client.get("/chat/conversations").status_code == 200
    finally:
        db.delete(doc)
        db.commit()
