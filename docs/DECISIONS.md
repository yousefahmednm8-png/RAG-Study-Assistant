# Architecture Decision Records (ADRs)

## ADR-1: Single-user mode, no login
**Decision:** Remove login/registration and JWT entirely. All data is owned by the fixed string `local-user`.
**Why:** The app is a local study tool; auth added friction without protecting a real multi-user deployment. Dropping it removes token storage, user tables in the request path, and the invite-code flow.
**Trade-off:** No access control — only run it on a trusted machine/network. Adding auth later means reintroducing an owner resolver and a login UI.

## ADR-2: fp16 for embedding and reranker models
**Decision:** Load both models with `model_kwargs={"torch_dtype": torch.float16}`.
**Why:** Saves ~1.6 GB VRAM (50%): 3226 MB → 1622 MB. CUDA tensor cores make fp16 faster.
**Quality impact (measured):** embedding cosine similarity fp32 vs fp16 ≥ 0.9999 (max abs diff ≈ 1.7e-4); rerank score diff ≈ 4e-5; ranking identical.
**Caveat:** on CPU fp16 can be slower/unstable; re-run the comparison if switching models. int8 was also measured and rejected (see ADR-5).

## ADR-3: pgvector instead of FAISS
**Decision:** Store vectors in Postgres via pgvector.
**Why:** Single database for relational + vector data; owner filtering with SQL; transactional consistency; no separate index files.
**Trade-off:** Slightly slower than in-memory FAISS for very large corpora; acceptable at study-assistant scale.

## ADR-4: SSE for streaming (not WebSocket)
**Decision:** Use Server-Sent Events on `POST /chat/stream`.
**Why:** Unidirectional server→client matches the use case; simpler than WebSocket; works through most proxies.
**Detail:** Events: `meta` (conversation_id + sources), `token` (text), `done`, `error`.

## ADR-5: Keep the owner_id column, fixed value
**Decision:** Keep `owner_id VARCHAR(64)` on documents/conversations but always set it to `local-user`.
**Why:** Retrieval and deletion code stays unchanged and owner-scoped; no migration of the query layer. Pre-existing rows were reassigned to `local-user` in a one-off SQL update.
**Trade-off:** No per-user isolation; acceptable in single-user mode.

## ADR-6: Reject int8 quantization
**Decision:** Keep fp16 and do not ship bitsandbytes quantization.
**Why:** Measured int8 used 2116 MB vs fp16's 1622 MB (+494 MB), embedding cosine dropped to ~0.999, and Arabic rerank scores drifted up to 0.012. No benefit, measurable cost.
