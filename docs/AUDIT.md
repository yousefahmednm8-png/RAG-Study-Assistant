# Static Audit Report — RAG Study Assistant

**Date:** 2026-12-16  
**Scope:** Full repository — FastAPI backend, Next.js frontend, evaluation harness, legacy `src/`, Docker/CI configuration, docs, and git history hygiene.  
**Method:** Static review of source and configuration plus git history inspection. No penetration testing. A local production frontend build and backend startup were exercised to capture documentation screenshots; findings marked _(static)_ were not runtime-verified.

## Summary

| Severity | Count | Themes |
|---|---:|---|
| High | 3 | Destructive test setup, Docker Compose path, CI backend job |
| Medium | 5 | Relevance rendering, misleading hybrid-search UI, evaluation/backend drift, startup model dependency, missing migrations |
| Low | 8 | Hardcoded dev credentials, README/doc drift, link-safety modal disabled, test coverage gaps, repo hygiene |

Verified positives:

- README evaluation numbers match `evaluations/results/retrieval_ablation_v2_summary.json` (dense Hit@1 0.69, MRR@5 0.8195 → reported 0.820, Recall@5 0.9467 → reported 0.947; dense→reranker K=15: 0.85 / 0.9133 / 0.955).
- 9 backend tests exist (5 stream, 3 conversation, 1 no-auth), matching the README count.
- `.env` and `backend/.env` are ignored and were **never committed**; no tracked secrets, private keys, or personal PDFs found in full git history. Local env files do contain live third-party keys (Zhipu, Cloudflare, Gemini, JWT secret) — keep them ignored and prefer a secrets manager/least-privilege keys.
- Upload validation is solid for a local app: extension allow-list, PDF magic-byte check, basename-only filename, 100 MB cap (`backend/app/routers/documents.py:43-55`).
- SSE contract is well structured: failures before streaming return proper HTTP status; terminal `done` / `error` events; client supports abort (`backend/app/routers/chat.py:118-186`, `frontend/src/lib/sse.ts:59-138`).
- Single-user/no-auth mode is an explicit, documented decision (`docs/DECISIONS.md` ADR-1), not an oversight.

---

## High

### H1. Test suite wipes conversations from the configured database
**Evidence:** `backend/tests/conftest.py:21-32` opens `SessionLocal()` from the app's real `DATABASE_URL` and runs `session.query(Message).delete()` / `session.query(Conversation).delete()` in fixture setup and teardown. The README tells users to run `cd backend && uv run pytest -q` against that same environment.  
**Impact:** Running tests locally destroys the user's saved chat history and conversations (the database has 8 conversations / 44 messages at audit time). Also makes tests order-dependent and unsafe to parallelize.  
**Suggested fix:** Give tests a dedicated `TEST_DATABASE_URL` (or schema), refuse to run if the DB name doesn't end in `_test`, or wrap each test in a transaction rollback. Scope the delete statements to fixture-created rows.

### H2. `docker compose up` path is likely non-functional _(static)_
**Evidence:**
- `docker-compose.yml:25` provides `DATABASE_URL` for the `rag` DB but nothing creates the `vector` extension; `backend/app/main.py:16` calls `Base.metadata.create_all(engine)` and `backend/app/models.py:50` defines a `Vector(768)` column, which fails with `type "vector" does not exist` on a fresh pgvector database.
- `docker-compose.yml:31-32` bind-mounts `./backend:/app`, hiding `/app/.venv` and `/app/pyproject.toml` created by `backend/Dockerfile:10-14`. `CMD ["uv", "run", "uvicorn", ...]` then runs from a directory without a project or installed dependencies.
- `docker-compose.yml:27` sets `LLM_PROVIDER: gemini` but never passes `GEMINI_API_KEY` (and there is no `env_file`), so chat requests fail with an SSE `error` / HTTP 502.
- `docker-compose.yml:42-43` bind-mounts the host `frontend` over `/app` and runs `npm install && npm run dev` at startup, mixing host `node_modules` with `node:20-alpine` and bypassing the production build.

**Impact:** The "one-command" path advertised in the README does not work on a clean machine.  
**Suggested fix:** Add an init SQL/command `CREATE EXTENSION IF NOT EXISTS vector;`, pass `GEMINI_API_KEY`/`OLLAMA_*` via `env_file: .env`, run the container from the image (or mount only `./backend/app:/app/app`), and build/serve the frontend in its own Dockerfile.

### H3. CI backend job is set up to fail / hang on a fresh runner _(static)_
**Evidence:** `.github/workflows/ci.yml:13-36` starts `pgvector/pgvector:pg16` without creating the `vector` extension, so `Base.metadata.create_all` in `backend/tests/conftest.py:17` fails on `Chunk.embedding` (`backend/app/models.py:50`). In addition, every `TestClient(app)` context (`conftest.py:42`) triggers the lifespan warm-up (`backend/app/main.py:15-19`), downloading and loading both Hugging Face models on CPU with no cache (`ci.yml:34`), which is very slow and can hit runner timeouts.  
**Impact:** The PR status check cannot go green without these fixes; CI gives no real signal today.  
**Suggested fix:** Add a `CREATE EXTENSION vector` step (or init script), point tests at a dedicated test DB, and either mock `embeddings.warm_up`/`reranker.warm_up` for unit tests or cache the models with `actions/cache` and mark them as an optional longer job.

---

## Medium

### M1. Evidence "relevance %" collapses to 0% when reranker logits are negative
**Evidence:** `frontend/src/app/page.tsx:477-488` computes `topScore = Math.max(...scores, 0)` and then `relative = topScore > 0 ? round(score / topScore * 100) : 0`. `bge-reranker-v2-m3` returns raw logits (`backend/app/services/reranker.py:24-28`), which are frequently negative for relevant passages, especially with Arabic or short chunks. When every score is ≤ 0, `topScore` is 0 and every source renders "relevance 0%". This was visible in an earlier live-chat capture where all five passages showed 0% while the answer cited them.  
**Impact:** Misleading evidence UI; looks broken exactly when the reranker is least confident.  
**Suggested fix:** Show a monotonic transform (e.g., `sigmoid(score)` or normalized rank) or scale relative to the max using `max(score) - min(score)`; keep raw score available in a tooltip. Update the label from "relevance" to "relative score" if it stays uncalibrated.

### M2. Settings UI claims hybrid keyword search runs, but it is disabled by default
**Evidence:** `frontend/src/lib/i18n.ts:131-140` / `267-276` ("Vector + keyword search … full-text search adds exact terms") is rendered as a static five-step pipeline on Settings. `backend/app/config.py:18` defaults `use_hybrid = False`; `backend/app/services/rag.py:51-53` only calls `fts_search` + `rrf` when `use_hybrid` is true.  
**Impact:** Users/recruiters reading the Settings page are told keyword search is active when the shipped path is dense→rerank only.  
**Suggested fix:** Either make the copy conditional on backend config exposed via `/health`/`/config`, or reword step 03 to "Vector search (optional keyword fusion via USE_HYBRID)".

### M3. Evaluation harness measures the legacy FAISS pipeline, not the shipped backend
**Evidence:** `evaluations/evaluate.py:4-7` imports `src.*` and loads `data/vector_store/index.faiss`. `src/embeddings.py:8` and `src/reranker.py:11` instantiate models without `torch_dtype=float16`, while the shipped backend runs fp16 (`backend/app/services/embeddings.py:11-14`, `reranker.py:9-14`) against Postgres/pgvector. `evaluations/results/*` are ~2.6 MB of committed JSON.  
**Impact:** The README numbers are reproducible only for the legacy path; drift in `backend/app/services/*` (chunk size, RRF, hnsw, fp16) would not be caught.  
**Suggested fix:** Add a backend-path eval (against a scratch Postgres + pgvector) or explicitly label the numbers as "legacy FAISS pipeline, fp32; fp16 parity measured separately" in the README. Consider keeping only summary JSONs in git and publishing details as artifacts.

### M4. Models are loaded during app startup, coupling boot to HF availability
**Evidence:** `backend/app/main.py:15-19` calls `embeddings.warm_up()` and `reranker.warm_up()` in lifespan; each downloads from Hugging Face if not cached (`backend/app/services/embeddings.py:9-14`, `reranker.py:9-14`). No `HF_HOME` or offline mode is documented in `.env.example`. In this audit, cold startup from a local cache took several minutes and blocked `/health` and the UI's "Test connection".  
**Impact:** Slow/fragile startup; `/health` is unavailable while models load; anyone without HF network access cannot boot.  
**Suggested fix:** Document `HF_HOME` and pre-download commands; optionally make warm-up non-blocking or lazy-but-singleton, and expose readiness separately from liveness.

### M5. No schema migrations; `create_all` + leftover auth tables
**Evidence:** `backend/app/main.py:16` uses `Base.metadata.create_all(engine)`; there is no Alembic. `backend/app/models.py:16-22` still defines `User` (email/password_hash) even though auth was removed. Existing installs need manual SQL updates (referenced in `docs/DECISIONS.md` ADR-5).  
**Impact:** Future column/index changes (HNSW parameters, chunk metadata) risk drift between dev, existing local DBs, and CI; dead `users` table creates confusion.  
**Suggested fix:** Adopt Alembic with an initial migration; drop or clearly archive the unused `User` model/table.

### M6. README/docs drift fixed in this change; remaining stale references
**Evidence (pre-rewrite):** README had an unclosed code fence swallowing the Evaluations/Structure sections, claimed `cd evaluations && python evaluate.py` (which needs the project installed or `PYTHONPATH=.`), and didn't mention creating the `vector` extension. `AGENTS.md` still lists Cloudflare as an LLM provider and says backend tests live in `tests`, while the backend tests live in `backend/tests`.  
**Status:** README is rewritten in this PR. `AGENTS.md` / provider list still need a pass.  
**Suggested fix:** Update `AGENTS.md` provider and test-path notes; add a first-run SQL snippet (`CREATE EXTENSION IF NOT EXISTS vector;`) to setup docs.

---

## Low

1. **Hardcoded development DB password** `change-me-in-production` appears in `docker-compose.yml:6,25`, `.github/workflows/ci.yml:17,36`, and `backend/.env.example:1`. Low risk in CI/local-only contexts, but secret scanners will flag it and users may copy it. Prefer `${POSTGRES_PASSWORD:?set in .env}` in compose and a randomized/CI-scoped credential in workflows.
2. **Streamdown link-safety disabled:** `frontend/src/app/page.tsx:400` passes `linkSafety={{ enabled: false }}`, removing the external-link confirmation modal for model-generated markdown. Streamdown/React-Markdown still sanitize unsafe URL protocols by default, so this is a UX/defense-in-depth reduction rather than an active XSS. Consider re-enabling and only trusting `#source-*` chips.
3. **No security headers / CSP** in `frontend/next.config.ts` (static build). Local-first app; add `headers()` with `X-Content-Type-Options`, `Referrer-Policy`, and a CSP when deploying beyond localhost.
4. **Test coverage gaps:** only chat streaming, conversation ownership, and no-auth smoke are covered. No tests for upload validation/ingestion, retrieval SQL/RRF, or reranker ordering. `/chat/stream` error paths are well covered — good baseline to extend.
5. **SSE error detail loss:** `frontend/src/lib/sse.ts:79-81` reports only HTTP status for non-OK responses, discarding the backend's `detail` message (e.g., "Conversation not found" or validation reasons). Parse `errorText` like `api.ts` does.
6. **Upload memory footprint:** `backend/app/routers/documents.py:48-53` reads up to 100 MB into memory, then the background task keeps the bytes while parsing/embedding (`ingestion.py:39-68`). Acceptable for single-user local use; stream to a temp file if concurrent uploads matter.
7. **Repo hygiene:** `PROJECT_SPEC.md` is an empty tracked file; `.gitignore:4` has a `.backend/.env` typo (harmless because `.env` already matches nested paths); tracked `.agents/` (31 files), `skills-lock.json`, legacy `src/` and `data/vector_store/` add noise; large `evaluations/results/*details*.json` files (~2.6 MB) inflate clones.
8. **CI trigger tied to one dev branch:** `.github/workflows/ci.yml:5` runs on `main` and the literal `feat--fastapi-backend`; future branches only get PR runs. Add `permissions: contents: read` and a concurrency group to cancel superseded runs.

---

## Notes on security posture (by design)

- No authentication/authorization: all rows belong to `local-user` (`backend/app/security.py`). Safe only on a trusted machine/network; `uvicorn` defaults to `127.0.0.1` but Docker publishes `8000:8000` on all interfaces — avoid exposing it.
- CORS is limited to the listed localhost origins (`backend/app/config.py:9`, `main.py:24-29`); keep it explicit if you change ports.
- RAG prompt explicitly instructs the model to treat context as data (`backend/app/services/rag.py:14-32`), reducing but not eliminating prompt-injection risk from untrusted PDFs. Citation regex uses only server-generated `source_id`s.
- All SQL access is owner-scoped and parameterized through SQLAlchemy; no raw SQL string building was found.
