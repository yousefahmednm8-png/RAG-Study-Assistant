# RAG Study Assistant — Agent Guide

Bilingual (Arabic/English) RAG study assistant: FastAPI + Postgres/pgvector/FAISS backend,
Next.js + shadcn/ui frontend.

## Stack

| Layer | Tech |
|---|---|
| Backend | Python 3.10+, FastAPI, SQLAlchemy 2, Pydantic Settings, psycopg3 |
| Retrieval | pgvector, FAISS, rank-bm25 hybrid, `intfloat/multilingual-e5-base` (768d), `BAAI/bge-reranker-v2-m3` |
| Jobs/LLM | Ollama (default), Gemini, Cloudflare |
| Frontend | Next.js App Router, React, Tailwind v4, shadcn/ui + Base UI, AI Elements, next-themes |
| Infra | Docker Compose (`pgvector/pgvector:pg16`), GitHub Actions |

## Commands

```sh
# backend (from repo root)
uv run uvicorn app.main:app --reload --port 8001     # needs cwd=backend
cd backend && CUDA_VISIBLE_DEVICES="" uv run pytest -q
# frontend
cd frontend && npm run lint && npm run build
NEXT_PUBLIC_API_URL=http://127.0.0.1:8001 npm run dev -- -p 3002
```

## Conventions

- **Tests first.** Add/adjust a failing test before changing behavior. Backend tests live in `backend/tests`.
- **Small commits.** One logical change per commit; conventional prefixes (`feat:`, `fix:`, `refactor:`, `test:`, `docs:`).
- **Type hints** on every Python function signature; Pydantic models for request/response.
- **No secrets in code.** Read from env via `Settings`; use `{env:VAR}` in `opencode.json`. Never commit `.env`.
- **Migrations**: use `database-migrations` skill before any schema change; expand/contract, never destructive in one step.
- **RAG changes are measured**: state which metric moves (Hit@k, MRR, nDCG, faithfulness) and run `evaluations/`.
- **UI**: tokens only, no hex/inline styles; every page has loading, empty, and error states.

## Skills — when to use which

| Task | Skill |
|---|---|
| RAG retrieval, chunking, reranking, eval | `rag-engineering` |
| Postgres schema/index/RLS | `postgres-patterns` |
| Schema/data migration | `database-migrations` |
| Caching, locks, rate limits | `redis-patterns` |
| FastAPI endpoints/services | `fastapi-patterns` |
| PyTorch training/debugging | `pytorch-patterns` |
| Python idioms/tests | `python-patterns`, `python-testing` |
| React/Next performance | `vercel-react-best-practices` |
| UI build (shadcn, tokens, states) | `frontend-ui-engineering`, `shadcn` |
| Accessibility audit | `accessibility-engineering` |
| CI/CD, Docker, deploy | `deployment-patterns`, `ci-cd-and-automation` |
| Security review (auth, input, payments) | `security-review`, `security-and-hardening` |
| Debugging a failure | `debugging-and-error-recovery` |
| Review before merge | `code-review-and-quality` |
| MLOps / experiment tracking | `mle-workflow` |

## MCP servers — when to use which

| Server | Use for | State |
|---|---|---|
| `context7` | Up-to-date library/API docs | on |
| `github` | PRs, issues, Actions, code search | on (OAuth via `/mcps`) |
| `playwright` | Browser/E2E testing, screenshots, dark-mode checks | on |
| `duckduckgo` | Web search + page fetch (no key) | on |
| `markitdown` | PDF/DOCX/XLSX → Markdown ingestion | on |
| `hugging-face` | Models, datasets, HF Hub | on |
| `shadcn` | Component/registry search + docs (config lives in `frontend/opencode.json`, so start OpenCode from `frontend/`) | on |
| `postgres` | Schema inspection, read-only queries | **off** until `DATABASE_URI` is set |
| `chrome-devtools` | Console/perf forensics (Chrome only) | **off** |
| `serena` | Semantic code navigation on large repos | **off** |
| `mlflow` | Experiment tracking/traces | **off** |

Prefer native tools (`read`, `grep`, `glob`) over MCP equivalents to save context.

## UI workflow
- Before building any UI, use the shadcn MCP to search for existing components or blocks. Never hand-roll buttons, dialogs, inputs, or cards.
- For chat or RAG interfaces, use AI Elements (Conversation, Message, PromptInput, CodeBlock, etc.) from @/components/ai-elements.
- Install missing components via the shadcn MCP or `npx shadcn@latest add <name>`, never by copying code from memory.
- Use the shadcn skill for project config and composition rules.
- Tailwind only, shadcn CSS variable tokens (bg-background, text-muted-foreground), no inline styles.
- One accent color, 8px spacing scale, max 2 font weights.
- Mobile-first, dark mode, RTL-safe (use logical classes like ms-/me-/ps-/pe-, text-start).
- Every page needs loading, empty, and error states.
- Accessible: labels, focus rings, aria, 44px tap targets.
- Server Components by default; "use client" only when needed.
- Work one page or component at a time. Outline the layout first, then build.
- After building, review the UI for spacing, hierarchy, contrast, and mobile layout, then fix issues.
