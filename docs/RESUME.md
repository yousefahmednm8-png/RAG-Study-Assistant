# RAG Study Assistant — Resume Narrative

## One-line summary
Built a full-stack RAG study assistant (FastAPI + Next.js + pgvector) that answers questions over uploaded PDFs/TXTs with cited, page-level sources and a measured retrieval ablation.

## Tech stack
- **Backend:** FastAPI, SQLAlchemy 2, Pydantic v2, Postgres 16 + pgvector, SSE streaming
- **Frontend:** Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4
- **ML:** sentence-transformers (multilingual-e5-base, 768-dim) + BAAI/bge-reranker-v2-m3, fp16 on CUDA; Gemini or Ollama for generation
- **Infra:** Docker Compose, GitHub Actions CI, uv

## What I built (bullet points for resume)
- Designed and shipped a retrieval pipeline: dense search (e5-base, top-15) → cross-encoder rerank (bge-reranker-v2-m3) → top-k context → LLM answer streamed token-by-token over SSE, with `[S1]` citations linking to document/page/chunk.
- Migrated vector storage from in-memory FAISS to Postgres pgvector for transactional consistency, SQL owner filtering, and a single database.
- Benchmarked fp16 vs. fp32 vs. int8 quantization: fp16 saves ~1.6 GB VRAM (50%) with cosine similarity ≥ 0.9999; rejected int8 (+494 MB VRAM, worse Arabic rerank precision).
- Ran a retrieval ablation over 100 labeled questions: dense-only Hit@1 0.69 → dense+reranker Hit@1 0.85 (MRR@5 0.82 → 0.91). Results committed and reproducible.
- Removed JWT auth in favor of single-user local mode, cutting friction and token storage; kept owner-scoped schema for future multi-user reintroduction.
- Built a responsive Next.js UI: drag-and-drop uploads with validation/progress, server-backed conversation history, clickable per-message citations that switch the sources panel, mobile sources sheet, auto-scroll with jump-to-latest, accessible focus/aria-live states.

## Key numbers to quote in interviews
- VRAM: 3226 MB (fp32) → 1622 MB (fp16), −50%
- Hit@1: 0.69 → 0.85 (+16 pts) with reranker
- MRR@5: 0.820 → 0.913
- Recall@5: 0.947 → 0.955
- Backend tests: 9 passing; frontend lint + production build clean

## Talking points / interview questions I can answer
- **Why pgvector over FAISS?** Single DB, transactional, SQL owner filtering, no separate index files; acceptable latency at study-assistant scale.
- **Why fp16 and not int8?** Measured: int8 used more VRAM (+494 MB) and degraded Arabic rerank scores; fp16 gives 50% savings with near-zero quality loss.
- **How do you evaluate retrieval?** Hit@K, MRR@K, Recall@K over 100 labeled (question, relevant-chunks) pairs; ablated candidate-K (15/30/50/100) — top-15 ≈ top-100, so kept 15 for latency.
- **How does citation grounding work?** Each chunk carries doc/page metadata; the LLM is prompted to emit `[S1]` markers; the UI maps them to the source list and clicking scrolls to that passage.
- **Streaming?** SSE with `meta`/`token`/`done`/`error` events; frontend uses an AbortController for stop.
- **Single-user mode trade-off?** No access control — acceptable for a local trusted tool; schema keeps `owner_id` so auth can be reintroduced without query-layer changes.
- **What would you do next?** Hybrid BM25+dense (already evaluated, +recall), chunking strategy ablation, eval-driven prompt iteration, optional auth for shared deployments.

## Git history (clean, on `feat--fastapi-backend`)
- `ae86005` full-stack RAG assistant (JWT auth → later removed)
- `20f3370` refactor to single-user mode
- `afd0bc3` CORS fix for port 3002
- `e692538` UI/UX polish + status fix + cosine claim fix
- `90f8c82` repo hygiene (untrack cache, drop legacy, LICENSE, password)
- `fb3f6aa` docs/CI/Docker reconciliation
