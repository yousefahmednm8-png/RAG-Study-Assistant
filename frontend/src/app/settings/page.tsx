"use client";

import Link from "next/link";
import { useState } from "react";
import { useAuth } from "@/components/auth-provider";
import { health } from "@/lib/api";
import { loadSettings, saveSettings } from "@/lib/storage";

export default function SettingsPage() {
  const { user, logout } = useAuth();
  const [apiUrl, setApiUrl] = useState(() => loadSettings().apiUrl);
  const [healthStatus, setHealthStatus] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const checkHealth = async () => {
    setHealthStatus("checking…");
    try {
      const h = await health();
      setHealthStatus(h.status === "ok" ? "OK" : JSON.stringify(h));
    } catch (e) {
      setHealthStatus(e instanceof Error ? e.message : "error");
    }
  };

  const save = () => {
    setSaving(true);
    const s = loadSettings();
    saveSettings({ ...s, apiUrl });
    setSaving(false);
  };

  return (
    <div className="min-h-screen bg-zinc-50 p-6 dark:bg-zinc-950">
      <div className="mx-auto max-w-md space-y-4">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-semibold">Settings</h1>
          <Link href="/" className="text-sm text-blue-600 hover:underline">Back to chat</Link>
        </div>
        <div className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
          <label className="block text-sm font-medium">Backend URL</label>
          <input
            value={apiUrl}
            onChange={(e) => setApiUrl(e.target.value)}
            className="mt-1 w-full rounded border border-zinc-300 px-3 py-2 dark:border-zinc-700 dark:bg-zinc-800"
          />
          <div className="mt-2 flex gap-2">
            <button onClick={save} disabled={saving} className="rounded bg-zinc-900 px-3 py-1 text-sm text-white disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900">
              Save
            </button>
            <button onClick={checkHealth} className="rounded border border-zinc-300 px-3 py-1 text-sm dark:border-zinc-700">
              Check health
            </button>
          </div>
          {healthStatus && <p className="mt-2 text-sm text-zinc-500">Health: {healthStatus}</p>}
        </div>
        <div className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
          <p className="text-sm">Signed in as <strong>{user?.email}</strong></p>
          <button onClick={logout} className="mt-2 rounded bg-red-600 px-3 py-1 text-sm text-white">
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
}