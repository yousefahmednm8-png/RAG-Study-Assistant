"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { deleteDocument, listDocuments, uploadDocument } from "@/lib/api";
import type { DocumentOut, DocumentStatus } from "@/lib/types";
import { usePrefs } from "@/components/preferences-provider";
import { PreferencesControls } from "@/components/preferences-controls";
import { t } from "@/lib/i18n";

const MAX_MB = 100;
const ACCEPTED = [".pdf", ".txt"];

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
  upload: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12",
  doc: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M16 13H8M16 17H8M10 9H8",
  trash: "M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6",
  check: "M20 6 9 17l-5-5",
  alert: "M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z",
  clock: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2",
};

function statusMeta(status: DocumentStatus) {
  switch (status) {
    case "ready":
      return {
        label: "Ready",
        className: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
        icon: icons.check,
      };
    case "processing":
      return {
        label: "Processing",
        className: "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
        icon: icons.clock,
      };
    default:
      return {
        label: "Failed",
        className: "bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300",
        icon: icons.alert,
      };
  }
}

function formatSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function DocumentsPage() {
  const { lang } = usePrefs();
  const tr = (key: Parameters<typeof t>[1]) => t(lang, key);
  const [docs, setDocs] = useState<DocumentOut[]>([]);
  const [uploading, setUploading] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const fileRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    try {
      setDocs(await listDocuments());
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load documents");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!docs.some((doc) => doc.status === "processing")) return;
    const timer = setInterval(() => {
      void refresh();
    }, 2500);
    return () => clearInterval(timer);
  }, [docs, refresh]);

  const handleUpload = async (file: File) => {
    const name = file.name.toLowerCase();
    if (!ACCEPTED.some((extension) => name.endsWith(extension))) {
      setError("Only PDF and TXT files are supported.");
      return;
    }
    if (file.size > MAX_MB * 1024 * 1024) {
      setError(`That file is too large. The limit is ${MAX_MB} MB.`);
      return;
    }

    setUploading(`${file.name} · ${formatSize(file.size)}`);
    setError(null);
    try {
      await uploadDocument(file);
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Upload failed");
    } finally {
      setUploading(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const handleDelete = async (doc: DocumentOut) => {
    if (!window.confirm(`Delete "${doc.filename}"? This cannot be undone.`)) return;
    try {
      await deleteDocument(doc.id);
      setDocs((current) => current.filter((item) => item.id !== doc.id));
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Delete failed");
    }
  };

  const ready = docs.filter((doc) => doc.status === "ready").length;
  const processing = docs.filter((doc) => doc.status === "processing").length;

  return (
    <div className="min-h-dvh bg-[var(--background)] text-[var(--foreground)]">
      <header className="border-b border-zinc-200 bg-white/70 backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/50">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="rounded-lg p-2 text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-800 focus-visible:outline-2 focus-visible:outline-indigo-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
              aria-label="Back to chat"
            >
              <Icon path={icons.back} className="h-5 w-5" />
            </Link>
            <div>
              <h1 className="text-lg font-semibold tracking-tight">{tr("documents")}</h1>
              <p className="text-xs text-zinc-500">PDF and TXT files your assistant can cite</p>
            </div>
          </div>
          <PreferencesControls />
          <Link
            href="/settings"
            className="rounded-xl border border-zinc-200 px-3 py-2 text-sm font-medium text-zinc-600 transition hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-indigo-500 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            {tr("settings")}
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
        <section className="grid gap-3 sm:grid-cols-3">
          {[
            { label: tr("totalDocs"), value: docs.length },
            { label: tr("readyToSearch"), value: ready },
            { label: tr("processing"), value: processing },
          ].map((stat) => (
            <div
              key={stat.label}
              className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
            >
              <p className="text-2xl font-semibold tabular-nums tracking-tight">{stat.value}</p>
              <p className="text-xs text-zinc-500">{stat.label}</p>
            </div>
          ))}
        </section>

        <section>
          <label
            htmlFor="document-upload"
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              const file = event.dataTransfer.files?.[0];
              if (file) void handleUpload(file);
            }}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-3xl border-2 border-dashed px-6 py-10 text-center transition focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-indigo-500 ${
              dragging
                ? "border-indigo-400 bg-indigo-50/60 dark:border-indigo-500/60 dark:bg-indigo-500/10"
                : "border-zinc-300 bg-white hover:border-indigo-300 hover:bg-indigo-50/30 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:border-indigo-500/40 dark:hover:bg-indigo-500/5"
            }`}
          >
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300">
              <Icon path={icons.upload} className="h-6 w-6" />
            </span>
            <span className="mt-3 text-sm font-semibold">
              {uploading ? "Uploading and indexing…" : tr("dropHere")}
            </span>
            <span className="mt-1 text-xs text-zinc-500">
              {uploading ?? tr("dropOrBrowse")}
            </span>
            <input
              id="document-upload"
              ref={fileRef}
              type="file"
              accept=".pdf,.txt"
              disabled={uploading !== null}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void handleUpload(file);
              }}
              className="sr-only"
            />
          </label>
          {uploading && (
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
              <div className="h-full w-1/2 animate-pulse rounded-full bg-indigo-500" />
            </div>
          )}
        </section>

        {error && (
          <div
            role="alert"
            className="flex flex-wrap items-center gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300"
          >
            <span className="flex-1">{error}</span>
            <button
              type="button"
              onClick={() => void refresh()}
              className="rounded-lg border border-red-300 px-2.5 py-1 text-xs font-medium transition hover:bg-red-100 focus-visible:outline-2 focus-visible:outline-red-500 dark:border-red-500/40 dark:hover:bg-red-500/20"
            >
              Retry
            </button>
          </div>
        )}

        <section>
          <div className="mb-3 flex items-end justify-between">
            <div>
              <h2 className="text-sm font-semibold">Library</h2>
              <p className="text-xs text-zinc-500">
                Processing happens in the background; this list refreshes automatically.
              </p>
            </div>
          </div>

          {loading ? (
            <div className="space-y-2">
              {[0, 1, 2].map((index) => (
                <div
                  key={index}
                  className="h-20 animate-pulse rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"
                />
              ))}
            </div>
          ) : docs.length === 0 ? (
            <div className="rounded-3xl border border-zinc-200 bg-white p-8 text-center shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
              <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-300">
                <Icon path={icons.doc} className="h-6 w-6" />
              </span>
              <h3 className="mt-3 text-sm font-semibold">{tr("noDocs")}</h3>
              <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-zinc-500">
                Upload your first study guide, lecture note, or textbook chapter. The assistant
                will cite the exact page and passage in every answer.
              </p>
            </div>
          ) : (
            <ul className="space-y-2">
              {docs.map((doc) => {
                const meta = statusMeta(doc.status);
                return (
                  <li
                    key={doc.id}
                    className="flex flex-col gap-3 rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm transition hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-zinc-700 sm:flex-row sm:items-center"
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-300">
                      <Icon path={icons.doc} className="h-5 w-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{doc.filename}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-500">
                        <span>{doc.page_count != null ? `${doc.page_count} pages` : "Pages pending"}</span>
                        <span>{new Date(doc.created_at).toLocaleString()}</span>
                      </div>
                      {doc.error && <p className="mt-1 text-xs text-red-600">{doc.error}</p>}
                    </div>
                    <span
                      className={`inline-flex w-fit items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ${meta.className}`}
                    >
                      <Icon path={meta.icon} className="h-3 w-3" />
                      {meta.label}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleDelete(doc)}
                      className="inline-flex w-fit items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium text-zinc-500 transition hover:bg-red-50 hover:text-red-600 focus-visible:outline-2 focus-visible:outline-red-500 dark:hover:bg-red-500/10"
                      aria-label={`Delete ${doc.filename}`}
                    >
                      <Icon path={icons.trash} className="h-3.5 w-3.5" />
                      {tr("delete")}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}
