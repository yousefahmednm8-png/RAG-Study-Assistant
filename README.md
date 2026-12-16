<div align="center">

# RAG Study Assistant

**Upload your study documents. Ask anything. Get streamed answers with page-level, clickable citations.**

[![CI](https://github.com/yousefahmednm8-png/RAG-Study-Assistant/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/yousefahmednm8-png/RAG-Study-Assistant/actions/workflows/ci.yml)
[![Backend](https://img.shields.io/badge/backend-FastAPI%20%2B%20pgvector-0e7c74)](backend/app/main.py)
[![Frontend](https://img.shields.io/badge/frontend-Next.js%2016%20%2B%20React%2019-000000)](frontend)
[![Python](https://img.shields.io/badge/python-3.10%2B-3776AB?logo=python&logoColor=white)](pyproject.toml)
[![License: MIT](https://img.shields.io/badge/license-MIT-yellow.svg)](LICENSE)

[Overview](#overview) · [How it works](#how-it-works) · [Screenshots](#screenshots) · [Retrieval quality](#retrieval-quality) · [Quick start](#quick-start) · [API](#api) · [Evaluation](#evaluation) · [Audit](docs/AUDIT.md)

<img src="docs/assets/screenshot-home-light.png" alt="RAG Study Assistant chat home — light theme" width="900" />

</div>

## Overview

A full-stack, local-first study assistant for PDF and TXT documents. Every answer is grounded in retrieved passages and cites the exact document, page, and chunk it came from.

- **Grounded answers** — dense retrieval (`intfloat/multilingual-e5-base`, 768-d, fp16) → cross-encoder rerank (`BAAI/bge-reranker-v2-m3`) → top-5 context → inline `[S1]` citations.
- **Streaming by default** — tokens arrive over Server-Sent Events; the UI supports stop/abort and renders markdown with interactive citation chips.
- **Evidence rail** — each answer's passages, page numbers, and chunks appear alongside the chat; clicking a citation focuses its passage.
- **Bilingual & themeable** — English and Arabic with full RTL layout, light / dark / system themes, mobile-first layout.
- **Single-user local-first** — no accounts or login; owner-scoped schema (`local-user`) keeps the door open for multi-user later.
- **Measured pipeline** — a 100-question retrieval ablation ships in `evaluations/`; reranking lifts Hit@1 from **0.69** to **0.85**.

## Architecture

```mermaid
flowchart LR
    subgraph Browser["Next.js 16 · React 19 · Tailwind 4"]
        UI["Chat · Documents · Settings"]
        Stream["SSE client + AbortController"]
    end

    subgraph API["FastAPI"]
        Docs["/documents"]
        Chat["/chat · /chat/stream"]
        Ingest["Ingestion<br/>pypdf → chunk → embed"]
        RAG["RAG service<br/>dense top-15 → rerank → top-5"]
        LLM["LLM client<br/>Ollama · Gemini"]
    end

    DB[("Postgres 16<br/>+ pgvector HNSW")]
    Models["e5-base (fp16)<br/>bge-reranker-v2-m3 (fp16)"]

    UI --> Docs --> Ingest
    Ingest --> Models
    Ingest --> DB
    Stream --> Chat --> RAG
    RAG --> Models
    RAG --> DB
    RAG --> LLM
    LLM --> Chat
    Chat --> Stream
```

### Stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, shadcn/ui + Base UI, AI Elements, Streamdown |
| Backend | Python 3.10+, FastAPI, SQLAlchemy 2, Pydantic v2, psycopg 3 |
| Database | PostgreSQL 16 + pgvector (cosine HNSW index, optional `tsvector` GIN for keyword fusion) |
| ML models | `intfloat/multilingual-e5-base` (768-d), `BAAI/bge-reranker-v2-m3`, both fp16 on CUDA |
| Generation | Ollama (default) or Google Gemini (`google-genai`) |
| Streaming | Server-Sent Events on `POST /chat/stream` |
| Tooling / infra | uv, Docker Compose, GitHub Actions, pytest |

## How it works

### 1 · Upload and index

```mermaid
flowchart LR
    A["PDF / TXT upload"] --> B["Validate extension,<br/>PDF magic bytes, ≤100 MB"]
    B --> C["Document row:<br/>status = processing"]
    C --> D["Background task:<br/>extract pages → chunk 500 chars"]
    D --> E["Embed passages<br/>e5-base · fp16 · normalized"]
    E --> F["Insert chunks + embedding<br/>status = ready"]
    D -. failure .-> G["status = error<br/>error message stored"]
```

- Filenames are reduced to their basename; files are never written to disk (`backend/app/routers/documents.py`).
- Text is extracted page-by-page with `pypdf`, cleaned of NUL bytes, and split by paragraphs into ~500-character chunks with 50-character overlap for oversized paragraphs (`backend/app/services/chunking.py`).
- Chunks and the `ready` status are committed in one transaction; failures roll back and mark the document `error` (`backend/app/services/ingestion.py`).
- Relevant columns: `documents`, `chunks (content, embedding VECTOR(768), tsv)`, `conversations`, `messages (sources JSONB)` (`backend/app/models.py`).

### 2 · Ask a question

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser (Next.js)
    participant A as FastAPI
    participant P as Postgres + pgvector
    participant M as Embedder + Reranker
    participant L as LLM

    B->>A: POST /chat/stream {question, conversation_id?, top_k?}
    A->>P: Validate conversation ownership (if supplied)
    A->>M: Embed "query: question" (e5-base, fp16)
    A->>P: Cosine top-15 ready chunks (owner-scoped)
    opt USE_HYBRID=true
        A->>P: Postgres full-text search → RRF fusion
    end
    A->>M: Cross-encoder rerank → top-k (default 5)
    A-->>B: SSE meta {conversation_id, sources:[S1..]}
    A->>L: Prompt with [S1]..[Sn] passages
    loop Token stream
        L-->>A: token
        A-->>B: SSE token {text}
    end
    A->>P: Save user + assistant messages with sources JSON
    A-->>B: SSE done {conversation_id}
```

- **Retrieval:** `pgvector` cosine distance over ready documents for `local-user`; `retrieve_k` defaults to 15 (`backend/app/services/retrieval.py`, `rag.py`).
- **Optional hybrid:** set `USE_HYBRID=true` to add Postgres full-text search (`simple` config) fused with dense results via Reciprocal Rank Fusion before reranking.
- **Reranking:** the cross-encoder reorders the candidates; its raw logits become the `score` sent to the UI.
- **Prompt grounding:** the model is instructed to answer only from the numbered passages, cite them as `[S1]`, and treat passage text as data rather than instructions (`backend/app/services/rag.py`).
- **Streaming contract:** `meta` → zero or more `token` → `done`; failures before streaming return HTTP status codes (404/422), failures mid-stream emit `error` and save nothing. If retrieval returns no chunks, a fixed `NO_ANSWER` token is streamed instead of calling the LLM.
- **History:** conversations and messages persist in Postgres; the browser also caches conversation summaries in `localStorage`.

### 3 · Read the evidence

- `[S1]` chips are markdown links intercepted by the app: hover shows a preview; click highlights and scrolls to the matching passage in the Evidence rail.
- The Evidence rail shows document name, page (or chunk index for TXT), a snippet, and a relative score bar (raw reranker logit scaled against the top hit, not a calibrated probability).

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/assets/screenshot-chat-dark.png" alt="Live chat in dark mode with citations and evidence rail" /><br/><sub><b>Grounded chat</b> — streamed answer, inline citations, evidence rail (dark)</sub></td>
    <td width="50%"><img src="docs/assets/screenshot-home-light.png" alt="Empty chat home in light theme" /><br/><sub><b>Reading Desk</b> — empty state with suggested prompts (light)</sub></td>
  </tr>
  <tr>
    <td><img src="docs/assets/screenshot-documents-dark.png" alt="Documents library in dark mode" /><br/><sub><b>Documents</b> — drag-and-drop upload, stats, background indexing (dark)</sub></td>
    <td><img src="docs/assets/screenshot-settings-dark.png" alt="Settings page in dark mode" /><br/><sub><b>Settings</b> — backend URL check, theme/language, pipeline summary (dark)</sub></td>
  </tr>
  <tr>
    <td><img src="docs/assets/screenshot-rtl-dark.png" alt="Arabic RTL chat home in dark mode" /><br/><sub><b>Arabic RTL</b> — mirrored layout with translated UI and logical spacing (dark)</sub></td>
    <td align="center"><sub>Captured from the production build at 1440×900.</sub></td>
  </tr>
</table>

## Retrieval quality

Evaluated offline on **100 labeled questions** against the bundled study corpus. The harness ablates dense, BM25, hybrid RRF, and cross-encoder reranking (`evaluations/evaluate.py`).

<img src="docs/assets/retrieval-quality.png" alt="Bar chart: Hit@1, MRR@5 and Recall@5 for dense retrieval vs dense plus reranker" width="800" />

| Retrieval setup | Hit@1 | MRR@5 | Recall@5 |
|---|---:|---:|---:|
| Dense only (e5-base, top-15) | 0.690 | 0.820 | 0.947 |
| **Dense → reranker (shipped path, K=15)** | **0.850** | **0.913** | **0.955** |
| BM25 | 0.370 | 0.505 | 0.638 |
| Hybrid (dense + BM25, RRF) | 0.570 | 0.731 | 0.863 |
| Hybrid + reranker | 0.850 | 0.912 | 0.945 |

- Reranking adds **+16 pts Hit@1** and **+9.3 pts MRR@5** over dense-only.
- Increasing rerank candidates from 15 → 30 → 50 → 100 produced identical Hit@1 (0.85), which is why `retrieve_k=15` is kept for latency.
- Hybrid + reranker matches the shipped dense → reranker path, so keyword fusion stays optional (`USE_HYBRID=false`).
- *Caveat:* numbers come from the legacy FAISS/fp32 evaluation path, not the pgvector/fp16 runtime; see [`docs/AUDIT.md`](docs/AUDIT.md) M3.

### Memory footprint

<img src="docs/assets/vram-precision.png" alt="Horizontal bar chart: peak VRAM for fp32 3226 MB, fp16 1622 MB, int8 2116 MB" width="800" />

| Precision | Peak VRAM | Outcome |
|---|---:|---|
| fp32 | 3,226 MB | Baseline |
| **fp16 (shipped)** | **1,622 MB** | −50% VRAM; cosine similarity vs fp32 ≥ 0.9999, rerank score diff ≈ 4e-5, identical ranking |
| int8 | 2,116 MB | Rejected: +494 MB more VRAM and worse Arabic rerank scores |

Details in [`docs/DECISIONS.md`](docs/DECISIONS.md) (ADR-2, ADR-6).

## Quick start

### Prerequisites

- Python 3.10+ and [uv](https://docs.astral.sh/uv/)
- Node.js 20+ and npm
- PostgreSQL 16 with the **pgvector** extension (`CREATE EXTENSION IF NOT EXISTS vector;`)
- NVIDIA GPU recommended for fp16 inference (CPU works but is slower)
- Ollama running locally, or a Gemini API key
- ~3 GB free disk for the two Hugging Face models on first run (they load at startup)

### 1 · Backend

```bash
# from the repository root
uv sync

# create a database and enable pgvector
createdb rag
psql -d rag -c "CREATE EXTENSION IF NOT EXISTS vector;"

cd backend
cp .env.example .env
# edit .env: DATABASE_URL, and either GEMINI_API_KEY (with LLM_PROVIDER=gemini)
# or keep LLM_PROVIDER=ollama and point OLLAMA_BASE_URL/OLLAMA_MODEL at a running model

uv run uvicorn app.main:app --reload --port 8001
```

Check readiness: `curl http://127.0.0.1:8001/health`

> Startup warms both models; the first launch downloads from Hugging Face (or set `HF_HOME` to a cache directory and `HF_HUB_OFFLINE=1` when offline).

### 2 · Frontend

```bash
cd frontend
npm install
NEXT_PUBLIC_API_URL=http://127.0.0.1:8001 npm run dev -- -p 3002
```

Open <http://localhost:3002>. The backend URL can also be changed at runtime under **Settings → API base URL**.

### Configuration

Backend settings come from `backend/.env` via Pydantic Settings (`backend/app/config.py`):

| Variable | Default | Purpose |
|---|---|---|
| `DATABASE_URL` | *(required)* | SQLAlchemy Postgres DSN, e.g. `postgresql+psycopg://rag_user:pass@localhost:5432/rag` |
| `CORS_ORIGINS` | `["http://localhost:3000","http://localhost:3002","http://127.0.0.1:3002"]` | Allowed browser origins (JSON list) |
| `LLM_PROVIDER` | `ollama` | `ollama` or `gemini` |
| `OLLAMA_BASE_URL` / `OLLAMA_MODEL` | `http://localhost:11434` / `gemma4:31b-cloud` | Ollama endpoint and model |
| `GEMINI_API_KEY` / `GEMINI_MODEL` | *(empty)* / `gemini-3.5-flash-lite` | Gemini credentials and model |
| `EMBEDDING_MODEL` / `EMBEDDING_DIM` | `intfloat/multilingual-e5-base` / `768` | Embedding model and column dimension |
| `RERANKER_MODEL` | `BAAI/bge-reranker-v2-m3` | Cross-encoder model |
| `RETRIEVE_K` / `DEFAULT_TOP_K` | `15` / `5` | Candidate depth / final passages sent to the LLM |
| `USE_HYBRID` | `false` | Enable Postgres FTS + RRF before reranking |
| `MAX_UPLOAD_MB` | `100` | Upload size cap |

The frontend reads `NEXT_PUBLIC_API_URL` at build time (defaults to `http://127.0.0.1:8000`).

### Docker Compose (work in progress)

A `docker-compose.yml` and `backend/Dockerfile` are included, but the Compose path has known gaps (pgvector extension bootstrap, env passthrough, bind mounts). See [`docs/AUDIT.md`](docs/AUDIT.md) H2 before relying on it.

## API

Interactive OpenAPI docs: <http://127.0.0.1:8001/docs>. No token or header is required in single-user mode.

| Method | Path | Description |
|---|---|---|
| `GET` | `/health` | Liveness check |
| `GET`, `POST`, `DELETE` | `/documents`, `/documents/{id}` | List, upload (202 + background processing), delete documents |
| `POST` | `/chat` | Non-streaming answer with sources |
| `POST` | `/chat/stream` | SSE stream: `meta`, `token`, `done`, `error` |
| `GET` | `/chat/conversations` | Recent conversations (`limit`, default 50, max 200) |
| `GET` | `/chat/{id}/messages` | Paginated message history with stored sources |
| `DELETE` | `/chat/{id}` | Delete a conversation and its messages |

**Upload details:** `.pdf` and `.txt` only, ≤ `MAX_UPLOAD_MB`, PDF must start with `%PDF`; response returns immediately with `status: "processing"`; poll `GET /documents` until `ready` or `error`.

**Chat request body:** `{ "question": "…", "conversation_id": "uuid?", "top_k": 1..15? }`.

## Evaluation

```bash
# from the repository root (requires the legacy FAISS index under data/vector_store/)
uv run python evaluations/evaluate.py
```

The harness writes summary and per-question details to `evaluations/results/retrieval_ablation_v2_*.json`. It requires downloading both Hugging Face models. Questions and ground-truth relevant chunks live in `evaluations/questions.json`.

## Tests

```bash
cd backend
CUDA_VISIBLE_DEVICES="" uv run pytest -q    # 9 tests
```

> **Warning:** the current fixtures delete `messages` and `conversations` in whatever database `DATABASE_URL` points to (`docs/AUDIT.md` H1). Point `DATABASE_URL` at a throwaway database before running the suite.

Frontend checks:

```bash
cd frontend
npm run lint
npm run build
```

## Project structure

```text
rag-study-assistant/
├── backend/
│   ├── app/
│   │   ├── main.py            # FastAPI app, CORS, model warm-up
│   │   ├── config.py          # Pydantic settings
│   │   ├── models.py          # SQLAlchemy models (pgvector, JSONB, tsv)
│   │   ├── routers/           # /documents and /chat endpoints
│   │   └── services/          # chunking, ingestion, embeddings, retrieval, reranker, rag, llm
│   └── tests/                 # 9 pytest tests (streaming, conversations, no-auth)
├── frontend/                  # Next.js 16 app (chat, documents, settings)
├── evaluations/               # Retrieval ablation harness + committed results
├── data/vector_store/         # Legacy FAISS index used by evaluations
├── src/                       # Legacy evaluation pipeline modules
├── docs/
│   ├── AUDIT.md               # Static audit report (this PR)
│   ├── DECISIONS.md           # Architecture decision records
│   ├── DEMO_SCRIPT.md         # 2-minute walkthrough script
│   ├── RESUME.md              # Project narrative and talking points
│   └── assets/                # README screenshots and charts
├── docker-compose.yml
└── .github/workflows/ci.yml
```

## Design decisions

Key trade-offs are recorded as ADRs in [`docs/DECISIONS.md`](docs/DECISIONS.md):

- **Single-user, no login** — local study tool; auth added friction without protecting a real multi-user deployment. Owner-scoped columns remain for future auth.
- **Postgres + pgvector instead of FAISS** — one database for relational and vector data, SQL owner filtering, transactional consistency.
- **SSE instead of WebSocket** — unidirectional server→client streaming with a simple contract.
- **fp16 instead of int8** — measured 50% VRAM reduction with negligible quality change; int8 cost more memory and hurt Arabic reranking.
- **Dense → rerank over hybrid by default** — hybrid RRF matched the dense → reranker quality at extra complexity, so it stays optional.

## Known limitations

- **No authentication** — run only on a trusted machine/network; do not expose port 8001/8000 publicly.
- **Model download at first startup** — startup takes minutes on a cold cache; `/health` is not available until warm-up completes.
- **Default retriever is dense only** — keyword fusion requires `USE_HYBRID=true`.
- **Relative relevance bars** — scores are raw reranker logits normalized against the top hit, not calibrated probabilities.
- **Evaluation provenance** — published retrieval metrics were measured on the legacy FAISS/fp32 path, not the pgvector/fp16 backend (see audit M3).
- **Fresh setup gaps** — read [`docs/AUDIT.md`](docs/AUDIT.md) for test-database safety, CI, and Docker findings.

## License

[MIT](LICENSE)
