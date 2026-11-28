# Architecture Decision Records (ADRs)

## ADR-1: Own JWT auth instead of managed auth (Clerk/Supabase/Auth0)
**Decision:** Issue JWTs from the FastAPI backend (HS256, 12h expiry).
**Why:** We already run Postgres; learning the fundamentals (password hashing, token signing, dependency injection) is valuable. Managed auth is a valid production choice, but being able to explain *why* we did it ourselves is a strong interview answer.
**Trade-off:** No refresh tokens, no email verification, no password reset. Acceptable for invite-only signup.

## ADR-2: Argon2 via pwdlib (not passlib/bcrypt)
**Decision:** Use `pwdlib` with `PasswordHash.recommended()` (Argon2).
**Why:** Argon2 is the current recommendation. `passlib` is unmaintained. `pwdlib` is its maintained successor.
**Detail:** A dummy hash is pre-computed so unknown emails and wrong passwords take similar time (timing-safe).

## ADR-3: fp16 for embedding and reranker models
**Decision:** Load both models with `model_kwargs={"torch_dtype": torch.float16}`.
**Why:** Saves ~1.6 GB VRAM (50%): 3226 MB → 1622 MB. CUDA tensor cores make fp16 faster.
**Quality impact (measured):** embedding cosine fp32 vs fp16 ≈ 1.0001–1.0004 (max abs diff 0.00017); rerank score diff ≈ 0.00004; ranking identical. Negligible.
**Caveat:** on CPU fp16 can be slower/unstable; re-run the comparison if switching models.

## ADR-4: pgvector instead of FAISS
**Decision:** Store vectors in Postgres via pgvector.
**Why:** Single database for relational + vector data; per-user filtering with SQL; transactional consistency; no separate index files.
**Trade-off:** Slightly slower than in-memory FAISS for very large corpora; acceptable for study-assistant scale.

## ADR-5: SSE for streaming (not WebSocket)
**Decision:** Use Server-Sent Events on `POST /chat/stream`.
**Why:** Unidirectional server→client matches the use case; simpler than WebSocket; works through most proxies; native browser `EventSource`/`fetch` + ReadableStream.
**Detail:** Events: `meta` (conversation_id + sources), `token` (text), `done`, `error`.

## ADR-6: owner_id stays a string
**Decision:** `owner_id` column is `VARCHAR(64)` holding `str(user.id)`, not a FK.
**Why:** No migration of existing tables; retrieval code untouched; deletion of a user doesn't cascade (acceptable for now).

## ADR-7: JWT in localStorage (for now)
**Decision:** Store the access token in `localStorage`.
**Why:** Simplest for a learning project; matches the existing storage layer.
**Risk:** XSS-readable. Production should use an httpOnly cookie held by a Next.js server route. Changing later only touches `api.ts`/`sse.ts` token retrieval.

## ADR-8: Closed registration by flag or invite code
**Decision:** `ALLOW_REGISTRATION` flag + optional `REGISTRATION_CODE`.
**Why:** Open signup on a public URL lets strangers burn LLM compute. Invite code lets friends try it.