# RAG Study Assistant

A full-stack **Retrieval-Augmented Generation** study assistant. Upload PDF/TXT documents, ask questions, and get answers streamed token-by-token with cited sources (document, page, chunk). Runs in **single-user mode** — open the browser and start asking, no login or signup.

## Architecture

```
Next.js 16 (App Router)  ──HTTP/SSE──▶  FastAPI  ──▶  Postgres + pgvector
   (React 19, Tailwind)                     │
                                            ├── embedder: intfloat/multilingual-e5-base (fp16, CUDA)
                                            ├── reranker: BAAI/bge-reranker-v2-m3 (fp16, CUDA)
                                            └── LLM: Gemini or Ollama
```

**Pipeline:** dense retrieval (e5-base, top-15) → cross-encoder rerank → top-k → LLM answer with sources. All rows are owned by the fixed local owner `local-user`.

## Tech Stack

| Layer | Tech |
|---|---|
| Frontend | Next.js 16, React 19, TypeScript, Tailwind CSS 4 |
| Backend | FastAPI, SQLAlchemy 2, Pydantic v2 |
| Database | Postgres 16 + pgvector |
| Access | No auth — single-user local app |
| ML | sentence-transformers (e5-base 768-dim, bge-reranker-v2-m3), fp16 on CUDA |
| LLM | Gemini (google-genai) or Ollama |
| Streaming | Server-Sent Events (SSE), token-by-token delivery |

## Retrieval Quality (evaluated on 100 questions from the bundled study guide)

| Setup | Hit@1 | MRR@5 | Recall@5 |
|---|---|---|---|
| Dense only | 0.69 | 0.820 | 0.947 |
| Dense → Reranker (top-15) | 0.85 | 0.913 | 0.955 |

## Performance

- **VRAM:** loading embedder + reranker in fp16 saves ~1.6 GB (50%): 3226 MB → 1622 MB.
- **Quality impact of fp16:** embedding cosine similarity fp32 vs fp16 ≥ 0.9999 (max abs diff ≈ 1.7e-4); rerank score diff ≈ 4e-5; ranking identical.
- int8 was measured and rejected: it used **+494 MB more** VRAM and degraded Arabic rerank scores.

## Quick Start

### Prerequisites
Python 3.10+, Node 20+, Postgres 16 with pgvector, (optional) Ollama

### Backend
```bash
cd backend
cp .env.example .env          # fill in GEMINI_API_KEY if using Gemini
uv sync
uv run uvicorn app.main:app --reload --port 8001
```
Verify: `curl http://127.0.0.1:8001/health`

(If ports 8000/3000 are free on your machine, use those instead and update `CORS_ORIGINS` / `NEXT_PUBLIC_API_URL`.)

### Frontend
```bash
cd frontend
npm install
NEXT_PUBLIC_API_URL=http://127.0.0.1:8001 npm run dev -- -p 3002   # http://localhost:3002
```
Point the UI at a different backend in **Settings → Backend URL**, or set `NEXT_PUBLIC_API_URL` before `npm run dev`.

### Docker Compose (one command)
```bash
docker compose up
```

## API

OpenAPI docs at `http://localhost:8001/docs`. No token or header is needed.

- `GET /health`
- `GET/POST/DELETE /documents`, `GET /documents/{id}`
- `POST /chat`, `POST /chat/stream` (SSE), `GET /chat/{id}/messages`
- `GET /chat/conversations`, `DELETE /chat/{id}`

## Tests
```bash
cd backend && CUDA_VISIBLE_DEVICES="" uv run pytest -q   # 9 passed

## Evaluations
`evaluations/` contains an offline retrieval ablation harness (dense vs. BM25 vs. hybrid RRF, with and without the cross-encoder reranker) over 100 labeled questions against the bundled study guide. It runs against the legacy FAISS index in `data/vector_store/`; results are committed under `evaluations/results/`. Run with `cd evaluations && python evaluate.py`.
cd frontend && npm run lint && npm run build
```

## Project Structure
```
rag-study-assistant/
├── backend/          # FastAPI app, models, routers, services, tests
├── frontend/         # Next.js 16 app (chat, documents, settings)
├── phases/           # Design specs
├── evaluations/      # Retrieval eval harness + results
├── docs/             # ADRs and decisions
├── docker-compose.yml
└── .github/workflows/ci.yml
```

## Known Limitations
- **No authentication** — run only on a trusted local machine/network.
- Models are downloaded from Hugging Face on first run.
- Retrieval is capped at dense top-15 before reranking.
- Conversation titles/lists are also cached in browser localStorage.

## License
MIT
