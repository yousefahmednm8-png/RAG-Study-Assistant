"use client";

import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/components/auth-provider";
import Link from "next/link";
import { listDocuments, uploadDocument, deleteDocument } from "@/lib/api";
import type { DocumentOut } from "@/lib/types";

export default function DocumentsPage() {
  const { loading } = useAuth();
  const [docs, setDocs] = useState<DocumentOut[]>([]);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const refresh = async () => {
    try {
      setDocs(await listDocuments());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load");
    }
  };

  useEffect(() => {
    if (!loading) {
      const t = setTimeout(() => { void refresh(); }, 0);
      return () => clearTimeout(t);
    }
  }, [loading]);

  // Poll while any document is processing
  useEffect(() => {
    if (!docs.some((d) => d.status === "processing")) return;
    const t = setInterval(refresh, 2500);
    return () => clearInterval(t);
  }, [docs]);

  const handleUpload = async (file: File) => {
    setUploading(true);
    setError(null);
    try {
      await uploadDocument(file);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Delete this document?")) return;
    try {
      await deleteDocument(id);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Delete failed");
    }
  };

  if (loading) return <div className="flex h-screen items-center justify-center">Loading…</div>;

  return (
    <div className="min-h-screen bg-zinc-50 p-6 dark:bg-zinc-950">
      <div className="mx-auto max-w-4xl">
        <div className="mb-4 flex items-center justify-between">
          <h1 className="text-2xl font-semibold">Documents</h1>
          <Link href="/" className="text-sm text-blue-600 hover:underline">Back to chat</Link>
        </div>
        {error && <div className="mb-4 rounded bg-red-50 p-3 text-sm text-red-700">{error}</div>}
        <div className="mb-4">
          <input
            ref={fileRef}
            type="file"
            accept=".pdf,.txt"
            disabled={uploading}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleUpload(f);
            }}
            className="block w-full text-sm"
          />
          {uploading && <p className="mt-1 text-sm text-zinc-500">Uploading…</p>}
        </div>
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-zinc-200 dark:border-zinc-800">
              <th className="p-2 text-left">Filename</th>
              <th className="p-2 text-left">Status</th>
              <th className="p-2 text-left">Pages</th>
              <th className="p-2 text-left">Created</th>
              <th className="p-2"></th>
            </tr>
          </thead>
          <tbody>
            {docs.map((d) => (
              <tr key={d.id} className="border-b border-zinc-100 dark:border-zinc-800">
                <td className="p-2">{d.filename}</td>
                <td className="p-2">
                  <span className={`rounded px-2 py-0.5 text-xs ${
                    d.status === "ready" ? "bg-green-100 text-green-700" :
                    d.status === "error" ? "bg-red-100 text-red-700" :
                    "bg-yellow-100 text-yellow-700"
                  }`}>
                    {d.status}
                  </span>
                  {d.error && <div className="text-xs text-red-600">{d.error}</div>}
                </td>
                <td className="p-2">{d.page_count ?? "—"}</td>
                <td className="p-2">{new Date(d.created_at).toLocaleString()}</td>
                <td className="p-2">
                  <button onClick={() => handleDelete(d.id)} className="text-xs text-red-500 hover:underline">
                    Delete
                  </button>
                </td>
              </tr>
            ))}
            {docs.length === 0 && (
              <tr>
                <td colSpan={5} className="p-4 text-center text-zinc-400">No documents yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}