"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/auth-provider";
import { useChatStream } from "@/hooks/use-chat-stream";
import { listConversations, removeConversation } from "@/lib/storage";
import { deleteConversation } from "@/lib/api";
import type { ConversationSummary } from "@/lib/types";

export default function ChatPage() {
  const router = useRouter();
  const { user, loading, logout } = useAuth();
  const chat = useChatStream();
  const [input, setInput] = useState("");
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);

  useEffect(() => {
    if (!loading && !user) {
      const t = setTimeout(() => router.push("/login"), 0);
      return () => clearTimeout(t);
    }
  }, [loading, user, router]);

  useEffect(() => {
    const t = setTimeout(() => setConversations(listConversations()), 0);
    return () => clearTimeout(t);
  }, [chat.conversationId]);

  const send = () => {
    if (!input.trim() || chat.isStreaming) return;
    chat.send(input);
    setInput("");
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  };

  const loadConv = (id: string) => chat.loadConversation(id);

  const removeConv = async (id: string) => {
    try {
      await deleteConversation(id);
    } catch {
      // ignore
    }
    removeConversation(id);
    setConversations(listConversations());
    if (chat.conversationId === id) chat.clear();
  };

  if (loading) return <div className="flex h-screen items-center justify-center">Loading…</div>;

  return (
    <div className="flex h-screen bg-zinc-50 dark:bg-zinc-950">
      {/* Sidebar */}
      <aside className="w-64 border-r border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-semibold">Conversations</h2>
          <button onClick={chat.clear} className="text-sm text-blue-600 hover:underline">
            New
          </button>
        </div>
        <ul className="space-y-1 overflow-y-auto">
          {conversations.map((c) => (
            <li key={c.id} className="flex items-center justify-between rounded px-2 py-1 hover:bg-zinc-100 dark:hover:bg-zinc-800">
              <button onClick={() => loadConv(c.id)} className="flex-1 truncate text-left text-sm">
                {c.title}
              </button>
              <button onClick={() => removeConv(c.id)} className="ml-2 text-xs text-red-500 hover:text-red-700">
                ✕
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-4 border-t border-zinc-200 pt-4 dark:border-zinc-800">
          <Link href="/documents" className="text-sm text-blue-600 hover:underline">Documents</Link>
          <br />
          <Link href="/settings" className="text-sm text-blue-600 hover:underline">Settings</Link>
          <br />
          <button onClick={logout} className="mt-2 text-sm text-red-500 hover:underline">
            Sign out
          </button>
        </div>
      </aside>

      {/* Chat */}
      <main className="flex flex-1 flex-col">
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {chat.messages.length === 0 && (
            <p className="text-center text-zinc-400">Ask a question about your documents.</p>
          )}
          {chat.messages.map((m) => (
            <div
              key={m.id}
              className={`max-w-2xl rounded-lg p-3 ${
                m.role === "user"
                  ? "ml-auto bg-blue-600 text-white"
                  : "bg-white shadow-sm dark:bg-zinc-800"
              }`}
            >
              <p className="whitespace-pre-wrap">{m.content}</p>
              {m.streaming && <span className="animate-pulse">▌</span>}
            </div>
          ))}
          {chat.error && (
            <div className="rounded bg-red-50 p-3 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-300">
              {chat.error}
            </div>
          )}
        </div>

        <div className="border-t border-zinc-200 p-4 dark:border-zinc-800">
          <div className="flex gap-2">
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Ask a question…"
              disabled={chat.isStreaming}
              rows={2}
              className="flex-1 resize-none rounded border border-zinc-300 p-2 dark:border-zinc-700 dark:bg-zinc-800"
            />
            {chat.isStreaming ? (
              <button
                onClick={chat.stop}
                className="rounded bg-red-600 px-4 py-2 text-white"
              >
                Stop
              </button>
            ) : (
              <button
                onClick={send}
                disabled={!input.trim()}
                className="rounded bg-zinc-900 px-4 py-2 text-white disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
              >
                Send
              </button>
            )}
          </div>
        </div>
      </main>

      {/* Sources */}
      <aside className="w-72 border-l border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <h2 className="mb-2 font-semibold">Sources</h2>
        {chat.sources.length === 0 && (
          <p className="text-sm text-zinc-400">Sources will appear here.</p>
        )}
        <ul className="space-y-2 overflow-y-auto">
          {chat.sources.map((s) => (
            <li key={s.source_id} className="rounded border border-zinc-200 p-2 text-sm dark:border-zinc-700">
              <div className="font-medium">{s.filename}</div>
              {s.page != null && <div className="text-xs text-zinc-500">Page {s.page}</div>}
              <div className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">{s.snippet}</div>
              <div className="mt-1 text-xs text-zinc-400">score: {s.score.toFixed(3)}</div>
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}