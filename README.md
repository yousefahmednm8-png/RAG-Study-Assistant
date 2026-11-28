# RAG Study Assistant

A full-stack **Retrieval-Augmented Generation** study assistant. Upload PDF/TXT documents, ask questions, and get answers streamed token-by-token with cited sources (document, page, chunk). Multi-user with JWT auth, per-user data isolation, and a Next.js desktop-web UI.

## Architecture

```
Next.js 16 (App Router)  ──HTTP/SSE──▶  FastAPI  ──▶  Postgres + pgvector
   (React 19, Tailwind)                     │
                                            ├── embedder: intfloat/multilingual-e5-base (fp16, CUDA)
                                            ├── reranker: BAAI/bge-reranker-v2-m3 (fp16, CUDA)
                                            ├── LLM: Gemini or Ollama
                                            └── JWT auth (Argon2 passwords, HS256 tokens)
```

**Pipeline:** dense retrieval (e5-base, top-15) → cross-encoder rerank → top-k → LLM answer with sources. Every query is filtered by `owner_id` (the logged-in user).

## Tech Stack

| Layer | Tech |
|---|---|
| Frontend | Next.js 16, React 19, TypeScript, Tailwind CSS 4 |
| Backend | FastAPI, SQLAlchemy 2 (async), Pydantic v2 |
| Database | Postgres 16 + pgvector |
| Auth | JWT (HS256, 12h), Argon2 via pwdlib, OAuth2 form login (Swagger Authorize) |
| ML | sentence-transformers (e5-base 768-dim, bge-reranker-v2-m3), fp16 on CUDA |
| LLM | Gemini (google-genai) or Ollama |
| Streaming | Server-Sent Events (SSE) with token-by-token delivery |

## Retrieval Quality (evaluated on 100 questions from the bundled study guide)

| Setup | Hit@1 | MRR@5 | Recall@5 |
|---|---|---|---|
| Dense only | 0.69 | 0.820 | 0.947 |
| Dense → Reranker (top-15) | 0.85 | 0.913 | 0.955 |

## Performance

- **VRAM:** loading embedder + reranker in fp16 saves ~1.6 GB (50%): 3226 MB → 1622 MB.
- **Quality impact of fp16:** embedding cosine fp32 vs fp16 ≈ 1.0001–1.0004; rerank score diff ≈ 0.00004; ranking identical.

## Quick Start

### Prerequisites
- Python 3.10+, Node 20+, Postgres 16 with pgvector, (optional) Ollama

### Backend
```bash
cd backend
cp .env.example .env          # fill in JWT_SECRET (32+ chars) and GEMINI_API_KEY
uv sync
uv run alembic upgrade head   # or: psql ... -c "ALTER TABLE conversations ADD COLUMN title VARCHAR(120);"
uv run uvicorn app.main:app --reload --port 8000
```
Verify: `curl http://127.0.0.1:8000/health`

### Frontend
```bash
cd frontend
npm install
npm run dev                   # http://localhost:3000
```

### Docker Compose (one command)
```bash
docker compose up
```

## API

Full OpenAPI docs at `http://localhost:8000/docs` (click **Authorize** and enter email/password).

Key endpoints:
- `POST /auth/register`, `POST /auth/login`, `GET /auth/me`
- `GET/POST/DELETE /documents`, `GET /documents/{id}`
- `POST /chat`, `POST /chat/stream` (SSE), `GET /chat/{id}/messages`
- `GET /chat/conversations`, `DELETE /chat/{id}`

All protected routes require `Authorization: Bearer <token>`.

## Tests
```bash
cd backend && CUDA_VISIBLE_DEVICES="" uv run pytest -q   # 20 passed
cd frontend && npm run lint && npm run build
```

## Project Structure
```
rag-study-assistant/
├── backend/          # FastAPI app, models, routers, services, tests
├── frontend/         # Next.js 16 app (chat, documents, auth, settings)
├── phases/           # Design specs (Phase 3 streaming, Phase 4 auth)
├── evaluations/      # Retrieval eval harness + results
├── docs/             # ADRs and decisions
├── docker-compose.yml
└── .github/workflows/ci.yml
```

## Known Limitations
- Token storage in `localStorage` (XSS-readable); httpOnly cookie is the safer pattern (planned).
- 12h token lifetime, no refresh tokens.
- No rate limiting yet (planned, Phase 6).
- Embedding/reranker downloaded from Hugging Face on first run.
- Retrieval capped at dense top-15 before reranking.

## License
MIT