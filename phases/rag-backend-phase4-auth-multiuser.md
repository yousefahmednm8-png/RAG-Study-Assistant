# RAG Study Assistant — Phase 4: Accounts, Login, and Multi-User Data

**Goal:** replace the shared API key with real user accounts, so every user only ever sees their own documents and chats. This is the last backend change before the frontend.

Your code already prepared for this. Every query filters on `owner_id`, and the only place that decides who the owner is is `get_owner_id()`. In this phase that function stops returning `"public"` and returns the logged-in user instead.

| File | Change |
|---|---|
| `.env`, `app/config.py` | **Replace** `API_KEY` with JWT settings |
| `app/models.py` | **Add** `User`; **add** `Conversation.title` |
| `app/schemas.py` | **Add** auth and conversation schemas |
| `app/security.py` | **Rewrite**: hashing, tokens, `get_current_user`, `get_owner_id` |
| `app/routers/auth.py` | **New**: register, login, me |
| `app/routers/documents.py`, `chat.py` | **Edit**: swap the dependency; add conversation list/delete |
| `app/main.py` | **Edit**: include router, update CORS headers |
| `migrations/` | **New** Alembic migration |
| `tests/` | **Update** fixtures; **new** auth and conversation tests |

> This phase assumes you finished Phase 2 Part B (Alembic) and Phase 3 (streaming).

---

## 1. Design decisions

| Decision               | Choice                                      | Why                                                                                                                                                                                                                                                         |
| ---------------------- | ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Who issues tokens      | **Your own FastAPI backend** (JWT)          | You already have Postgres. You learn the fundamentals, and there is no third-party account to depend on. Managed auth (Supabase, Clerk, Auth0) is a fine production choice, and being able to say why you did it yourself first is a good interview answer. |
| Password storage       | **Argon2** via `pwdlib`                     | Argon2 is the current recommendation. The older `passlib` library is no longer maintained.                                                                                                                                                                  |
| Token                  | **JWT, `HS256`, expiry 12 hours**           | Simple and stateless. No refresh tokens yet (see limits in section 9).                                                                                                                                                                                      |
| Login format           | **Form data** (`OAuth2PasswordRequestForm`) | This is what makes the **Authorize** button in Swagger (`/docs`) work with a username and password. The "username" field carries the email.                                                                                                                 |
| Who can register       | **Closed by flag, or by invite code**       | An open signup on a public URL lets strangers burn your LLM and compute. An invite code lets friends try it.                                                                                                                                                |
| `owner_id` column type | **Stays a string** holding `str(user.id)`   | No change to the `documents` and `conversations` tables, and the retrieval code is untouched. The trade-off: no foreign key, so deleting a user does not cascade. Acceptable for now.                                                                       |

---

## 2. Step 1 — Dependencies and configuration

```bash
cd backend
uv add pyjwt "pwdlib[argon2]" email-validator
```

Generate a secret (at least 32 characters):

```bash
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

### `.env`: remove `API_KEY`, add:

```env
JWT_SECRET=paste-the-generated-secret-here
ACCESS_TOKEN_MINUTES=720
ALLOW_REGISTRATION=true
REGISTRATION_CODE=
```

`REGISTRATION_CODE` empty means anyone can register. Set it to a phrase to require it.

### `app/config.py`

Change the import line to:

```python
from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
```

Replace `api_key: str` with these fields, and add the validator at the end of the class:

```python
    jwt_secret: str
    jwt_algorithm: str = "HS256"
    access_token_minutes: int = 720
    allow_registration: bool = True
    registration_code: str = ""

    @field_validator("jwt_secret")
    @classmethod
    def _secret_long_enough(cls, value: str) -> str:
        if len(value) < 32:
            raise ValueError("JWT_SECRET must be at least 32 characters")
        return value
```

**Why the validator:** a short secret makes tokens guessable. Failing at startup is better than running insecurely.

---

## 3. Step 2 — Models, schemas, and the migration

### `app/models.py`

Add the `User` model (for example above `Document`):

```python
class User(Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    email: Mapped[str] = mapped_column(String(320), unique=True, index=True)  # stored lowercase
    password_hash: Mapped[str] = mapped_column(String(255))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
```

In `Conversation`, add a title (used by the chat history list in the frontend):

```python
    title: Mapped[str | None] = mapped_column(String(120), nullable=True)
```

### `app/schemas.py`

Add `EmailStr` to the pydantic import (`from pydantic import BaseModel, ConfigDict, EmailStr, Field`) and append:

```python
class RegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    invite_code: str | None = None


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: str
    created_at: datetime


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"


class ConversationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    title: str | None
    created_at: datetime
```

The password has a maximum length so nobody can send a 10 MB "password" to make the server spend time hashing it. `UserOut` has no password field, so a hash can never leak through a response.

### Migration

```bash
uv run alembic revision --autogenerate -m "add users and conversation title"
```

**Read the generated file.** It should contain a `create_table("users", ...)` with a unique index on `email`, and `add_column("conversations", ...title...)`. Delete any unrelated index noise, then:

```bash
uv run alembic upgrade head
psql -U rag_user -h localhost rag -c "\d users"
```

If you skipped Alembic: `create_all` will create `users` on the next start, but you must add the column by hand: `ALTER TABLE conversations ADD COLUMN title VARCHAR(120);`

---

## 4. Step 3 — `app/security.py` (rewrite)

Replace the whole file:

```python
import uuid
from datetime import datetime, timedelta, timezone

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from pwdlib import PasswordHash
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.models import User

_password_hash = PasswordHash.recommended()  # Argon2
_DUMMY_HASH = _password_hash.hash("not-a-real-password")

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/auth/login")


# ---------------------------------------------------------------- passwords
def hash_password(password: str) -> str:
    return _password_hash.hash(password)


def verify_password(password: str, hashed: str) -> bool:
    return _password_hash.verify(password, hashed)


def authenticate(db: Session, email: str, password: str) -> User | None:
    user = db.scalar(select(User).where(User.email == email.lower()))
    if user is None:
        # Do the same amount of work even when the email does not exist,
        # so response time does not reveal which emails are registered.
        verify_password(password, _DUMMY_HASH)
        return None
    return user if verify_password(password, user.password_hash) else None


# ------------------------------------------------------------------- tokens
def create_access_token(user_id: uuid.UUID) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(user_id),
        "iat": now,
        "exp": now + timedelta(minutes=settings.access_token_minutes),
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm=settings.jwt_algorithm)


def _unauthorized() -> HTTPException:
    return HTTPException(
        status.HTTP_401_UNAUTHORIZED,
        "Invalid or expired token",
        headers={"WWW-Authenticate": "Bearer"},
    )


def get_current_user(
    token: str = Depends(oauth2_scheme), db: Session = Depends(get_db)
) -> User:
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret,
            algorithms=[settings.jwt_algorithm],  # never trust the algorithm in the token
            options={"require": ["exp", "sub"]},
        )
        user_id = uuid.UUID(payload["sub"])
    except (jwt.InvalidTokenError, ValueError):
        raise _unauthorized()

    user = db.get(User, user_id)
    if user is None:  # account deleted after the token was issued
        raise _unauthorized()
    return user


def get_owner_id(user: User = Depends(get_current_user)) -> str:
    """The one seam from Phase 1: ownership now comes from the logged-in user."""
    return str(user.id)
```

**Points worth understanding**

- Passing `algorithms=[...]` explicitly is a classic JWT security rule. Without it, some libraries accept a token that claims to use no signature at all.
- `require: ["exp", "sub"]` rejects tokens that never expire or have no subject.
- `get_current_user` checks the database on every request. That is one cheap query, and it means deleting a user takes effect immediately.
- Wrong password and unknown email produce the same error and take similar time, so the endpoint does not reveal which emails exist.

---

## 5. Step 4 — Auth router and wiring

### `app/routers/auth.py` (new)

```python
import secrets

from fastapi import APIRouter, Depends, HTTPException
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.models import User
from app.schemas import RegisterRequest, TokenOut, UserOut
from app.security import authenticate, create_access_token, get_current_user, hash_password

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/register", response_model=UserOut, status_code=201)
def register(body: RegisterRequest, db: Session = Depends(get_db)):
    if not settings.allow_registration:
        raise HTTPException(403, "Registration is closed")

    if settings.registration_code:
        supplied = (body.invite_code or "").encode()
        if not secrets.compare_digest(supplied, settings.registration_code.encode()):
            raise HTTPException(403, "Invalid invite code")

    email = body.email.lower()
    if db.scalar(select(User.id).where(User.email == email)):
        raise HTTPException(409, "Email already registered")

    user = User(email=email, password_hash=hash_password(body.password))
    db.add(user)
    try:
        db.commit()
    except IntegrityError:  # two requests registered the same email at once
        db.rollback()
        raise HTTPException(409, "Email already registered")
    db.refresh(user)
    return user


@router.post("/login", response_model=TokenOut)
def login(form: OAuth2PasswordRequestForm = Depends(), db: Session = Depends(get_db)):
    user = authenticate(db, form.username, form.password)  # "username" holds the email
    if user is None:
        raise HTTPException(
            401, "Incorrect email or password", headers={"WWW-Authenticate": "Bearer"}
        )
    return TokenOut(access_token=create_access_token(user.id))


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(get_current_user)):
    return user
```

### `app/main.py`

```python
from app.routers import auth, chat, documents      # add auth
...
    allow_headers=["Authorization", "Content-Type"],   # was X-API-Key
...
app.include_router(auth.router)                    # add this line
app.include_router(documents.router)
app.include_router(chat.router)
```

### `app/routers/documents.py` and `app/routers/chat.py`

In both files change the import:

```python
from app.security import get_current_user, get_owner_id
```

and the router declaration, replacing `require_api_key`:

```python
router = APIRouter(
    prefix="/documents", tags=["documents"], dependencies=[Depends(get_current_user)]
)
```

(same change with `prefix="/chat", tags=["chat"]` in `chat.py`).

**Why keep a router-level dependency when each endpoint already has `get_owner_id`:** a safety net. If you add a new endpoint later and forget `get_owner_id`, it is still protected. FastAPI runs a shared dependency once per request, so there is no extra cost.

---

## 6. Step 5 — Conversation list, delete, and titles

The frontend needs a sidebar of past chats.

### `app/routers/chat.py`

Update the imports:

```python
from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import select
...
from app.schemas import ChatRequest, ChatResponse, ConversationOut, MessageOut, SourceOut
```

Set the title when a conversation is created. In the normal `chat` endpoint:

```python
        conv = Conversation(owner_id=owner_id, title=body.question[:80])
```

and in `_save_exchange`:

```python
            db.add(Conversation(id=conversation_id, owner_id=owner_id, title=question[:80]))
```

Add these two endpoints **above** the `/{conversation_id}/messages` route:

```python
@router.get("/conversations", response_model=list[ConversationOut])
def list_conversations(
    limit: int = Query(50, ge=1, le=200),
    db: Session = Depends(get_db),
    owner_id: str = Depends(get_owner_id),
):
    stmt = (
        select(Conversation)
        .where(Conversation.owner_id == owner_id)
        .order_by(Conversation.created_at.desc())
        .limit(limit)
    )
    return db.scalars(stmt).all()


@router.delete("/{conversation_id}", status_code=204)
def delete_conversation(
    conversation_id: uuid.UUID,
    db: Session = Depends(get_db),
    owner_id: str = Depends(get_owner_id),
):
    db.delete(_get_owned_conversation(db, owner_id, conversation_id))
    db.commit()
    return Response(status_code=204)
```

---

## 7. Step 6 — Keep your existing data and the eval script working

Everything you uploaded so far is owned by `"public"`, which no real user matches. After registering your account (see the Verify section), claim the old data:

```sql
select id, email from users;      -- copy your id

update documents     set owner_id = '<your-user-id>' where owner_id = 'public';
update conversations set owner_id = '<your-user-id>' where owner_id = 'public';
```

Run it with `psql -U rag_user -h localhost rag`.

Your Phase 2 evaluation script searches as owner `"public"`. Give it an `--owner` option. In `evaluation/eval_backend.py`:

1. Delete the line `OWNER = "public"`.
2. In `main()`, next to the other `add_argument` call, add:

```python
    parser.add_argument("--owner", default="public", help="your user id (owner of the uploaded PDF)")
```

3. After `args = parser.parse_args()` add `owner = args.owner`, and inside `main()` replace every `OWNER` with `owner` (there are four, in the retrieval functions).

Run it as `uv run python -m evaluation.eval_backend --filename "your-file.pdf" --owner <your-user-id>`. The numbers should be unchanged from Phase 2.

---

## 8. Step 7 — Tests

### Update `tests/conftest.py`

Replace the environment lines at the top:

```python
os.environ["DATABASE_URL"] = TEST_DB_URL
os.environ["JWT_SECRET"] = "test-secret-" + "x" * 40
```

Update the imports and fixtures (keep `_schema`, `client`, and `db` as they are):

```python
from app.models import Base, User  # noqa: E402
from app.security import create_access_token, hash_password  # noqa: E402

_TEST_PASSWORD_HASH = hash_password("correct-horse-battery")  # hashed once, not per test
```

Add `users` to the truncate statement:

```python
text("TRUNCATE users, documents, chunks, conversations, messages RESTART IDENTITY CASCADE")
```

Replace the `auth` fixture with these two:

```python
@pytest.fixture
def user(db):
    account = User(email="test@example.com", password_hash=_TEST_PASSWORD_HASH)
    db.add(account)
    db.commit()
    return account


@pytest.fixture
def auth(user):
    return {"Authorization": f"Bearer {create_access_token(user.id)}"}
```

### Edit `tests/test_documents.py`

- Rename `test_requires_api_key` to `test_requires_login` (the assertion stays: `401`).
- In `test_delete_removes_chunks`, add the `user` fixture and use the real owner:

```python
def test_delete_removes_chunks(client, auth, user, db):
    doc = Document(owner_id=str(user.id), filename="a.txt", status="ready")
```

Tests in `test_chat.py`, `test_chat_stream.py`, `test_ingestion.py`, and `test_retrieval.py` need no changes.

### New `tests/test_auth.py`

```python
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
```

### New `tests/test_conversations.py`

```python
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
```

Run everything:

```bash
uv run pytest -q
```

### What the new tests protect

| Test | Protects against |
|---|---|
| register/login/me flow | Broken signup, hash leaking in a response |
| wrong password vs unknown email | Revealing which emails have accounts |
| expired, forged, deleted-user tokens | The three classic ways a "valid-looking" token should still fail |
| invite code and closed registration | Strangers creating accounts on a public deployment |
| users cannot see each other's documents | The most important property of a multi-user app |

As before, prove the tests work: remove the `Document.owner_id == owner_id` filter from `list_documents` and confirm `test_users_cannot_see_each_others_documents` fails.

---

## 9. Verify end to end

Start the server (`uv run uvicorn app.main:app --reload --reload-dir app`), then:

```bash
# 1) register (add "invite_code" if you set REGISTRATION_CODE)
curl -s -X POST localhost:8000/auth/register \
  -H "Content-Type: application/json" \
  -d '{"email": "you@example.com", "password": "a-long-password-here"}'

# 2) log in (form data, field is called "username")
curl -s -X POST localhost:8000/auth/login \
  -d "username=you@example.com&password=a-long-password-here"

# 3) put the token in a variable and call a protected route
export TOKEN=<paste access_token>
curl -s localhost:8000/auth/me -H "Authorization: Bearer $TOKEN"
curl -s localhost:8000/documents -H "Authorization: Bearer $TOKEN"

# 4) streaming still works with the new header
curl -N -X POST localhost:8000/chat/stream \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"question": "What is force?"}'
```

Then in the browser at `http://localhost:8000/docs`, click **Authorize**, enter your email and password, and try an endpoint.

**Two-user check (the real test):** register a second account, log in as it, and confirm that `GET /documents` returns an empty list and that your first user's document id gives `404`.

---

## 10. What this does and does not give you

| Topic | Status | Notes |
|---|---|---|
| Passwords | ✅ Argon2 hashed | Never stored or logged in plain text |
| Per-user data isolation | ✅ Enforced on every query and tested | |
| Token storage in the browser | ⚠️ Decided in Phase 5 | `localStorage` can be read by any script injected into the page. A safer pattern is to let the Next.js server keep the token in an `httpOnly` cookie. |
| Token lifetime | ⚠️ 12 h, no refresh | Shorter access tokens + refresh tokens are a hardening step |
| Brute-force protection | ❌ Not yet | Add rate limiting in Phase 6, where the client IP behind a proxy is handled properly. Argon2's cost already slows guessing. |
| Email verification, password reset | ❌ Not yet | Not needed with invite-only signup |
| HTTPS | ❌ Required in production | Tokens travel in headers; without HTTPS they can be sniffed. Handled at deployment. |
| Rotating `JWT_SECRET` | Logs everyone out | Expected behavior |

---

## Definition of done for Phase 4

- [ ] `API_KEY` is gone from `.env`, `config.py`, `security.py`, and the routers
- [ ] Register → login → `/auth/me` works; Swagger **Authorize** works
- [ ] Your old documents are claimed by your user (`update ... set owner_id`), and the eval script runs with `--owner`
- [ ] Two accounts cannot see each other's documents or conversations
- [ ] Streaming chat works with the `Authorization` header
- [ ] `uv run pytest -q` is fully green, including `test_auth.py` and `test_conversations.py`
- [ ] Commit: `feat: user accounts and JWT auth`

## What comes next

**Phase 5: the Next.js frontend.** Login and register pages, a document upload page with live status, and a chat page with streaming answers, clickable sources, and a conversation sidebar. It uses everything built so far: the stream client from Phase 3, and the endpoints and token from this phase.
