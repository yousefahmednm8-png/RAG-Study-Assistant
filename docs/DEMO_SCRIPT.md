# RAG Study Assistant — 2-Minute Demo Script

**Setup (before recording):** Backend on 8001, frontend on 3002, one document already uploaded ("Common Irregular Verbs.pdf"), browser at `http://localhost:3002`, DevTools closed, zoom 100%.

## Beat 1 — Hook (0:00–0:15)
> "This is a RAG study assistant I built. Upload a PDF, ask a question, and every answer is grounded in the document with clickable citations — page and chunk."

Show: the chat screen with the empty composer and the "Add your first document" link. Point at the sources rail ("No sources yet").

## Beat 2 — The document (0:15–0:35)
Navigate to **Documents**.
> "Documents are uploaded, chunked, embedded with multilingual-e5-base in fp16, and stored in Postgres with pgvector."

Show: the stats cards (Total / Ready / Processing), the dropzone, and the document card showing "Ready", page count, timestamp. Hover the delete button (don't click).

## Beat 3 — Ask a question (0:35–1:05)
Back to **Chat**. Click "New chat". Type: *"What are irregular verbs? Give 3 examples with their past forms."* Send.
> "The question is embedded, pgvector returns the top 15 candidates, the bge-reranker-v2-m3 cross-encoder reorders them, and the top 5 go to the LLM."

Show: token streaming, then the answer with `[S1]` markers. Point at the sources rail updating with relevance percentages.

## Beat 4 — Citations (1:05–1:25)
Click an `[S1]` marker in the answer.
> "Citations are not decorative — clicking one switches the sources panel to that answer's passages and scrolls to the exact chunk."

Show: sources panel changes, the active passage highlighted, page number visible.

## Beat 5 — Technical depth (1:25–1:45)
> "I measured the trade-offs: fp16 cuts VRAM from 3.2 GB to 1.6 GB with cosine similarity ≥ 0.9999; int8 was rejected — it used 494 MB *more* VRAM and hurt Arabic rerank precision. A retrieval ablation over 100 questions took Hit@1 from 0.69 to 0.85 with the reranker."

Show: open Settings, point at the pipeline summary card (embedder / candidate retrieval / reranker / final context / generation).

## Beat 6 — Close (1:45–2:00)
> "Single-user, local-first, no login. 9 backend tests, clean lint/build, Docker Compose one-command setup. Repo and ADRs on GitHub."

Show: the conversation list with "RECENT", click "Documents" → back. End on the chat screen.

## Fallbacks
- If streaming is slow: pre-type the question and hit send at 0:35; narration covers the wait.
- If the model is cold: warm it up 2 minutes before recording (`curl /health`).
- If upload fails: the existing "Common Irregular Verbs.pdf" is enough to demo; skip Beat 2's dropzone demo.
