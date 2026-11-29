"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { health as checkBackendHealth } from "@/lib/api";
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from "@/lib/storage";
import { usePrefs } from "@/components/preferences-provider";
import { PreferencesControls } from "@/components/preferences-controls";
import { t } from "@/lib/i18n";

function Icon({ path, className }: { path: string; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d={path} />
    </svg>
  );
}

const icons = {
  back: "M19 12H5M12 19l-7-7 7-7",
  check: "M20 6 9 17l-5-5",
  alert: "M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z",
  link: "M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.5 1.5M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.5-1.5",
  layers: "M12 2 2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5",
};

type Health =
  | { state: "idle"; message: string }
  | { state: "checking"; message: string }
  | { state: "ok"; message: string }
  | { state: "error"; message: string };

function normalizeUrl(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return DEFAULT_SETTINGS.apiUrl;
  return trimmed.replace(/\/+$/, "");
}

export default function SettingsPage() {
  const { lang } = usePrefs();
  const tr = (key: Parameters<typeof t>[1]) => t(lang, key);
  const [apiUrl, setApiUrl] = useState(() => loadSettings().apiUrl);
  const [saved, setSaved] = useState(false);
  const [health, setHealth] = useState<Health>({ state: "idle", message: "Not checked yet" });
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
  }, []);

  const persist = () => {
    const normalized = normalizeUrl(apiUrl);
    setApiUrl(normalized);
    saveSettings({ apiUrl: normalized });
    setSaved(true);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => setSaved(false), 2200);
    return normalized;
  };

  const checkHealth = async () => {
    persist();
    setHealth({ state: "checking", message: "Checking the backend…" });
    try {
      const result = await checkBackendHealth();
      setHealth(
        result.status === "ok"
          ? { state: "ok", message: "Backend is reachable and healthy." }
          : { state: "error", message: `Unexpected response: ${JSON.stringify(result)}` },
      );
    } catch (cause) {
      setHealth({
        state: "error",
        message: cause instanceof Error ? cause.message : "Could not reach the backend",
      });
    }
  };

  const reset = () => {
    setApiUrl(DEFAULT_SETTINGS.apiUrl);
    saveSettings({ apiUrl: DEFAULT_SETTINGS.apiUrl });
    setSaved(true);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => setSaved(false), 2200);
    setHealth({ state: "idle", message: "Reset to the default URL" });
  };

  const docsUrl = `${normalizeUrl(apiUrl)}/docs`;
  const healthTone =
    health.state === "ok"
      ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"
      : health.state === "error"
        ? "border-red-200 bg-red-50 text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300"
        : "border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300";

  return (
    <div className="min-h-dvh bg-[var(--background)] text-[var(--foreground)]">
      <header className="border-b border-zinc-200 bg-white/70 backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/50">
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-4 sm:px-6">
          <Link
            href="/"
            className="rounded-lg p-2 text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-800 focus-visible:outline-2 focus-visible:outline-indigo-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
            aria-label="Back to chat"
          >
            <Icon path={icons.back} className="h-5 w-5" />
          </Link>
          <div>
            <h1 className="text-lg font-semibold tracking-tight">{tr("settings")}</h1>
            <p className="text-xs text-zinc-500">Connection and retrieval pipeline</p>
          </div>
          <PreferencesControls />
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-5 px-4 py-6 sm:px-6 sm:py-8">
        <section className="rounded-3xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold">Backend connection</h2>
              <p className="mt-1 text-xs leading-relaxed text-zinc-500">
                The FastAPI server that owns documents, retrieval, and streaming.
              </p>
            </div>
            <span className="rounded-full bg-zinc-100 px-2.5 py-1 text-[11px] font-medium text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
              local
            </span>
          </div>

          <label htmlFor="api-url" className="mt-4 block text-xs font-medium text-zinc-600 dark:text-zinc-300">
            API base URL
          </label>
          <input
            id="api-url"
            type="url"
            inputMode="url"
            autoComplete="url"
            spellCheck={false}
            value={apiUrl}
            onChange={(event) => setApiUrl(event.target.value)}
            placeholder="http://127.0.0.1:8001"
            className="mt-1 w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm outline-none transition placeholder:text-zinc-400 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-950"
          />

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={persist}
              className="rounded-xl bg-indigo-600 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500"
            >
              {saved ? "Saved" : "Save"}
            </button>
            <button
              type="button"
              onClick={() => void checkHealth()}
              className="rounded-xl border border-zinc-200 px-3.5 py-2 text-sm font-medium text-zinc-600 transition hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-indigo-500 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              Test connection
            </button>
            <button
              type="button"
              onClick={reset}
              className="rounded-xl px-3 py-2 text-sm text-zinc-500 transition hover:text-zinc-800 focus-visible:outline-2 focus-visible:outline-indigo-500 dark:hover:text-zinc-200"
            >
              Reset
            </button>
          </div>

          <p
            aria-live="polite"
            className={`mt-3 flex items-start gap-2 rounded-xl border px-3 py-2 text-xs ${healthTone}`}
          >
            <Icon
              path={health.state === "error" ? icons.alert : icons.check}
              className="mt-0.5 h-3.5 w-3.5 shrink-0"
            />
            {health.message}
          </p>

          <a
            href={docsUrl}
            target="_blank"
            rel="noreferrer"
            className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600 hover:text-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 dark:text-indigo-400"
          >
            <Icon path={icons.link} className="h-3.5 w-3.5" />
            Open API docs
          </a>
        </section>

        <section className="rounded-3xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300">
              <Icon path={icons.layers} className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-semibold">Retrieval pipeline</h2>
              <p className="text-xs text-zinc-500">What happens between your question and the answer</p>
            </div>
          </div>

          <dl className="mt-4 divide-y divide-zinc-100 dark:divide-zinc-800">
            {[
              ["Embedder", "multilingual-e5-base · 768-dim · fp16"],
              ["Candidate retrieval", "pgvector dense search · top 15"],
              ["Reranker", "bge-reranker-v2-m3 · cross-encoder · fp16"],
              ["Final context", "top 5 passages with page metadata"],
              ["Generation", "Gemini or Ollama · SSE token stream"],
            ].map(([label, value]) => (
              <div key={label} className="flex flex-col gap-0.5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                <dt className="text-xs font-medium text-zinc-500">{label}</dt>
                <dd className="text-xs text-zinc-700 dark:text-zinc-300">{value}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="rounded-3xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <h2 className="text-sm font-semibold">Single-user mode</h2>
          <p className="mt-1 text-xs leading-relaxed text-zinc-500">
            This build is intentionally local-first: no login, no accounts, and all documents
            belong to one owner. Run it on a trusted machine or network. Adding authentication
            later means reintroducing an owner resolver and a login screen.
          </p>
        </section>
      </main>
    </div>
  );
}
