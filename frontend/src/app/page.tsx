"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useChatStream } from "@/hooks/use-chat-stream";
import { deleteConversation, listConversations as listServerConversations } from "@/lib/api";
import { usePrefs } from "@/components/preferences-provider";
import { PreferencesControls } from "@/components/preferences-controls";
import { t } from "@/lib/i18n";
import {
  listConversations as listLocalConversations,
  removeConversation,
} from "@/lib/storage";
import type { ConversationSummary, SourceOut } from "@/lib/types";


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
  plus: "M12 5v14M5 12h14",
  send: "M22 2 11 13M22 2l-7 20-4-9-9-4 20-7z",
  stop: "M6 6h12v12H6z",
  book: "M4 19.5A2.5 2.5 0 0 1 6.5 17H20M4 19.5V4.5A2.5 2.5 0 0 1 6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5z",
  settings: "M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6",
  trash: "M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6",
  close: "M18 6 6 18M6 6l12 12",
  sparkle: "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z",
  down: "M12 5v14M19 12l-7 7-7-7",
  doc: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M16 13H8M16 17H8M10 9H8",
};

function MessageBody({
  content,
  sources,
  onCite,
}: {
  content: string;
  sources: SourceOut[];
  onCite: (id: string, sources: SourceOut[]) => void;
}) {
  const parts = content.split(/(\[S\d+\])/g);
  return (
    <p className="whitespace-pre-wrap text-[15px] leading-relaxed">
      {parts.map((part, index) => {
        const match = /^\[S(\d+)\]$/.exec(part);
        const source = match ? sources.find((item) => item.source_id === part.slice(1, -1)) : null;
        if (!match || !source) return <span key={index}>{part}</span>;
        return (
          <button
            key={index}
            type="button"
            onClick={() => onCite(source.source_id, sources)}
            className="mx-0.5 inline-flex items-baseline rounded-full bg-indigo-50 px-1.5 py-0.5 align-baseline text-[11px] font-semibold text-indigo-700 transition hover:bg-indigo-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 dark:bg-indigo-500/15 dark:text-indigo-300 dark:hover:bg-indigo-500/25"
            aria-label={`Open source ${source.source_id}: ${source.filename}`}
          >
            {source.source_id}
          </button>
        );
      })}
    </p>
  );
}

function SourcePanel({
  sources,
  activeSource,
  onSelect,
}: {
  sources: SourceOut[];
  activeSource: string | null;
  onSelect: (id: string) => void;
}) {
  const { lang } = usePrefs();
  const tr = (key: Parameters<typeof t>[1]) => t(lang, key);
  if (sources.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-zinc-300 p-5 text-center dark:border-zinc-700">
        <Icon path={icons.sparkle} className="mx-auto h-6 w-6 text-zinc-400" />
        <p className="mt-2 text-sm font-medium text-zinc-600 dark:text-zinc-300">
          {tr("noSources")}
        </p>
        <p className="mt-1 text-xs leading-relaxed text-zinc-500">
          {tr("noSourcesHint")}
        </p>
      </div>
    );
  }

  return (
    <ul className="space-y-3">
      {sources.map((source) => {
        const active = activeSource === source.source_id;
        const relevance = Math.max(0, Math.min(100, Math.round(source.score * 100)));
        return (
          <li key={source.source_id} id={`source-${source.source_id}`}>
            <button
              type="button"
              onClick={() => onSelect(source.source_id)}
              className={`w-full rounded-2xl border p-3 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 ${
                active
                  ? "border-indigo-400 bg-indigo-50/70 ring-1 ring-indigo-400/40 dark:border-indigo-500/60 dark:bg-indigo-500/10"
                  : "border-zinc-200 bg-white hover:border-zinc-300 hover:shadow-sm dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-zinc-700"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="truncate text-sm font-semibold text-zinc-800 dark:text-zinc-100">
                  {source.filename}
                </span>
                <span className="shrink-0 rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-semibold text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                  {source.source_id}
                </span>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-zinc-500">
                {source.page != null && <span>Page {source.page}</span>}
                <span>Chunk {source.chunk_index + 1}</span>
                <span className="ml-auto font-medium text-zinc-600 dark:text-zinc-300">
                  {relevance}% relevance
                </span>
              </div>
              <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                {source.snippet}
              </p>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export default function ChatPage() {
  const chat = useChatStream();
  const { lang } = usePrefs();
  const tr = (key: Parameters<typeof t>[1]) => t(lang, key);
  const [input, setInput] = useState("");
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [listError, setListError] = useState<string | null>(null);
  const [activeSource, setActiveSource] = useState<string | null>(null);
  const [sourceView, setSourceView] = useState<SourceOut[] | null>(null);
  const [showSources, setShowSources] = useState(false);
  const [autoScroll, setAutoScroll] = useState(true);

  // A citation click pins that answer's sources; otherwise show the latest answer's.
  const visibleSources = sourceView ?? chat.sources;

  const endRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const refreshConversations = useCallback(async () => {
    try {
      const rows = await listServerConversations();
      setConversations(
        rows.map((row) => ({
          id: row.id,
          title: row.title ?? "Untitled conversation",
          updatedAt: row.created_at,
        })),
      );
    } catch {
      setConversations(listLocalConversations());
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refreshConversations();
  }, [chat.conversationId, refreshConversations]);

  useEffect(() => {
    if (autoScroll) {
      endRef.current?.scrollIntoView({ block: "end", behavior: chat.isStreaming ? "auto" : "smooth" });
    }
  }, [chat.messages, chat.isStreaming, autoScroll]);

  const send = () => {
    if (!input.trim() || chat.isStreaming) return;
    chat.send(input);
    setInput("");
    setSourceView(null);
    setAutoScroll(true);
    textareaRef.current?.focus();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      send();
    }
  };

  const handleScroll = () => {
    const element = scrollRef.current;
    if (!element) return;
    const distance = element.scrollHeight - element.scrollTop - element.clientHeight;
    setAutoScroll(distance < 120);
  };

  const openSource = (id: string, sources: SourceOut[]) => {
    setSourceView(sources);
    setActiveSource(id);
    if (window.innerWidth < 1280) setShowSources(true);
    document.getElementById(`source-${id}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  };

  const removeConv = async (id: string) => {
    if (!window.confirm("Delete this conversation? This cannot be undone.")) return;
    try {
      await deleteConversation(id);
      removeConversation(id);
      if (chat.conversationId === id) {
        chat.clear();
        setSourceView(null);
      }
      setListError(null);
      await refreshConversations();
    } catch (cause) {
      setListError(cause instanceof Error ? cause.message : "Could not delete conversation");
    }
  };

  const retry = () => {
    const lastUser = [...chat.messages].reverse().find((message) => message.role === "user");
    if (lastUser) chat.send(lastUser.content);
  };

  const activeTitle =
    conversations.find((conversation) => conversation.id === chat.conversationId)?.title ??
    tr("newSession");

  return (
    <div className="flex h-dvh flex-col bg-[var(--background)] text-[var(--foreground)]">
      <a
        href="#chat"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-indigo-600 focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white"
      >
        Skip to chat
      </a>

      {/* Mobile top bar */}
      <header className="flex items-center justify-between border-b border-zinc-200 bg-white/80 px-4 py-3 backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/80 lg:hidden">
        <Link href="/" className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-sm">
            <Icon path={icons.book} className="h-4 w-4" />
          </span>
          <span className="text-sm font-semibold">{tr("appTitle")}</span>
        </Link>
        <div className="flex items-center gap-1">
          <Link
            href="/documents"
            className="rounded-lg p-2 text-zinc-600 hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-indigo-500 dark:text-zinc-300 dark:hover:bg-zinc-800"
            aria-label="Documents"
          >
            <Icon path={icons.doc} className="h-5 w-5" />
          </Link>
          <PreferencesControls />
          <Link
            href="/settings"
            className="rounded-lg p-2 text-zinc-600 hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-indigo-500 dark:text-zinc-300 dark:hover:bg-zinc-800"
            aria-label={tr("settings")}
          >
            <Icon path={icons.settings} className="h-5 w-5" />
          </Link>
          <button
            type="button"
            onClick={() => setShowSources(true)}
            className="relative rounded-lg p-2 text-zinc-600 hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-indigo-500 dark:text-zinc-300 dark:hover:bg-zinc-800"
            aria-label="Open sources"
          >
            <Icon path={icons.sparkle} className="h-5 w-5" />
            {visibleSources.length > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-indigo-600 px-1 text-[10px] font-semibold text-white">
                {visibleSources.length}
              </span>
            )}
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* Conversation rail */}
        <aside className="hidden w-64 shrink-0 flex-col border-r border-zinc-200 bg-white/70 dark:border-zinc-800 dark:bg-zinc-900/40 lg:flex">
          <div className="flex items-center gap-2 px-4 py-4">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-sm">
              <Icon path={icons.book} className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{tr("appTitle")}</p>
              <p className="text-[11px] text-zinc-500">{tr("tagline")}</p>
            </div>
            <PreferencesControls />
          </div>

          <div className="px-3">
            <button
              type="button"
              onClick={chat.clear}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-zinc-900 px-3 py-2 text-sm font-medium text-white transition hover:bg-zinc-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white"
            >
              <Icon path={icons.plus} className="h-4 w-4" />
              {tr("newChat")}
            </button>
          </div>

          <div className="mt-4 flex-1 overflow-y-auto px-3 pb-3">
            <p className="px-2 pb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              Recent
            </p>
            {conversations.length === 0 ? (
              <p className="px-2 text-xs leading-relaxed text-zinc-500">
                {tr("noConversations")}
              </p>
            ) : (
              <ul className="space-y-1">
                {conversations.map((conversation) => {
                  const active = chat.conversationId === conversation.id;
                  return (
                    <li key={conversation.id} className="group flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => chat.loadConversation(conversation.id)}
                        className={`min-w-0 flex-1 truncate rounded-lg px-2 py-2 text-left text-sm transition focus-visible:outline-2 focus-visible:outline-indigo-500 ${
                          active
                            ? "bg-indigo-50 font-medium text-indigo-800 dark:bg-indigo-500/15 dark:text-indigo-200"
                            : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
                        }`}
                        title={conversation.title}
                      >
                        {conversation.title}
                      </button>
                      <button
                        type="button"
                        onClick={() => void removeConv(conversation.id)}
                        className="rounded-md p-1.5 text-zinc-400 opacity-0 transition hover:bg-red-50 hover:text-red-600 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-red-500 group-hover:opacity-100 dark:hover:bg-red-500/10"
                        aria-label={`Delete conversation ${conversation.title}`}
                      >
                        <Icon path={icons.trash} className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            {listError && <p className="mt-2 px-2 text-xs text-red-600">{listError}</p>}
          </div>

          <div className="border-t border-zinc-200 p-3 dark:border-zinc-800">
            <Link
              href="/documents"
              className="flex items-center gap-2 rounded-lg px-2 py-2 text-sm text-zinc-600 transition hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-indigo-500 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              <Icon path={icons.doc} className="h-4 w-4" />
              Documents
            </Link>
            <Link
              href="/settings"
              className="flex items-center gap-2 rounded-lg px-2 py-2 text-sm text-zinc-600 transition hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-indigo-500 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              <Icon path={icons.settings} className="h-4 w-4" />
              Settings
            </Link>
          </div>
        </aside>

        {/* Chat column */}
        <main id="chat" className="flex min-w-0 flex-1 flex-col">
          <header className="hidden items-center justify-between border-b border-zinc-200 px-6 py-4 dark:border-zinc-800 lg:flex">
            <div className="min-w-0">
              <h1 className="truncate text-lg font-semibold">{activeTitle}</h1>
              <p className="text-xs text-zinc-500">
                Answers are grounded in your uploaded documents and cite their sources.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowSources(true)}
              className="flex items-center gap-2 rounded-xl border border-zinc-200 px-3 py-2 text-sm font-medium text-zinc-600 transition hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-indigo-500 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-800 xl:hidden"
            >
              <Icon path={icons.sparkle} className="h-4 w-4" />
              {tr("sources")}
              {visibleSources.length > 0 && (
                <span className="rounded-full bg-indigo-600 px-1.5 text-[10px] font-semibold text-white">
                  {visibleSources.length}
                </span>
              )}
            </button>
          </header>

          <div
            ref={scrollRef}
            onScroll={handleScroll}
            className="relative flex-1 overflow-y-auto px-4 py-6 sm:px-6"
            aria-live="polite"
            aria-atomic="false"
          >
            <div className="mx-auto flex max-w-3xl flex-col gap-5">
              {chat.messages.length === 0 && (
                <section className="rounded-3xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900 sm:p-8">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-sm">
                    <Icon path={icons.sparkle} className="h-6 w-6" />
                  </div>
                  <h2 className="mt-4 text-xl font-semibold tracking-tight">
                    {tr("heroTitle")}
                  </h2>
                  <p className="mt-1.5 max-w-lg text-sm leading-relaxed text-zinc-500">
                    Upload a PDF or TXT, then ask for explanations, summaries, or practice
                    questions. Every answer points back to the passage it came from.
                  </p>
                  <div className="mt-5 grid gap-2 sm:grid-cols-2">
                    {[
                      { key: "explain", text: tr("explain") },
                      { key: "summarize", text: tr("summarize") },
                      { key: "practice", text: tr("practice") },
                      { key: "compare", text: tr("compare") },
                    ].map((suggestion) => (
                      <button
                        key={suggestion.key}
                        type="button"
                        onClick={() => {
                          setInput(suggestion.text);
                          textareaRef.current?.focus();
                        }}
                        className="rounded-xl border border-zinc-200 px-3 py-2.5 text-left text-sm text-zinc-600 transition hover:border-indigo-300 hover:bg-indigo-50/50 hover:text-indigo-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 dark:border-zinc-800 dark:text-zinc-300 dark:hover:border-indigo-500/40 dark:hover:bg-indigo-500/10 dark:hover:text-indigo-200"
                      >
                        {suggestion.text}
                      </button>
                    ))}
                  </div>
                  <Link
                    href="/documents"
                    className="mt-5 inline-flex items-center gap-2 text-sm font-medium text-indigo-600 hover:text-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 dark:text-indigo-400"
                  >
                    <Icon path={icons.plus} className="h-4 w-4" />
                    {tr("addFirstDoc")}
                  </Link>
                </section>
              )}

              {chat.messages.map((message) => {
                const isUser = message.role === "user";
                return (
                  <article
                    key={message.id}
                    className={`flex flex-col ${isUser ? "items-end" : "items-start"}`}
                  >
                    <div
                      className={`max-w-[92%] rounded-2xl px-4 py-3 shadow-sm sm:max-w-[85%] ${
                        isUser
                          ? "rounded-br-md bg-indigo-600 text-white"
                          : "rounded-bl-md border border-zinc-200 bg-white text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                      }`}
                    >
                      {!isUser && (
                        <div className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                          <span className="flex h-4 w-4 items-center justify-center rounded-full bg-indigo-100 text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-300">
                            <Icon path={icons.sparkle} className="h-2.5 w-2.5" />
                          </span>
                          Assistant
                        </div>
                      )}
                      <MessageBody
                        content={message.content}
                        sources={message.sources}
                        onCite={openSource}
                      />
                      {message.streaming && (
                        <span className="ml-0.5 inline-block h-4 w-1.5 animate-pulse rounded-full bg-indigo-500 align-middle" />
                      )}
                    </div>
                    {!isUser && message.sources.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowSources(true)}
                        className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-zinc-500 hover:text-indigo-600 focus-visible:outline-2 focus-visible:outline-indigo-500 xl:hidden"
                      >
                        <Icon path={icons.sparkle} className="h-3 w-3" />
                        {message.sources.length} source{message.sources.length === 1 ? "" : "s"}
                      </button>
                    )}
                  </article>
                );
              })}

              {chat.error && (
                <div
                  role="alert"
                  className="flex flex-wrap items-center gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300"
                >
                  <span className="flex-1">{chat.error}</span>
                  <button
                    type="button"
                    onClick={retry}
                    className="rounded-lg border border-red-300 px-2.5 py-1 text-xs font-medium transition hover:bg-red-100 focus-visible:outline-2 focus-visible:outline-red-500 dark:border-red-500/40 dark:hover:bg-red-500/20"
                  >
                    Try again
                  </button>
                </div>
              )}
              <div ref={endRef} />
            </div>

            {!autoScroll && chat.messages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setAutoScroll(true);
                  endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
                }}
                className="sticky bottom-4 mx-auto flex items-center gap-1.5 rounded-full border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-600 shadow-lg transition hover:bg-zinc-50 focus-visible:outline-2 focus-visible:outline-indigo-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
              >
                <Icon path={icons.down} className="h-3.5 w-3.5" />
                {tr("jumpToLatest")}
              </button>
            )}
          </div>

          <div className="border-t border-zinc-200 bg-white/70 px-4 py-3 backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/50 sm:px-6 sm:py-4">
            <form
              onSubmit={(event) => {
                event.preventDefault();
                send();
              }}
              className="mx-auto max-w-3xl"
            >
              <label htmlFor="question" className="sr-only">
                Ask a question about your documents
              </label>
              <div className="flex items-end gap-2 rounded-2xl border border-zinc-300 bg-white p-2 shadow-sm transition focus-within:border-indigo-400 focus-within:ring-2 focus-within:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-900">
                <textarea
                  id="question"
                  ref={textareaRef}
                  value={input}
                  onChange={(event) => setInput(event.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="Ask a question about your documents…"
                  rows={2}
                  className="max-h-40 min-h-11 flex-1 resize-none bg-transparent px-2 py-1.5 text-[15px] leading-relaxed outline-none placeholder:text-zinc-400"
                />
                {chat.isStreaming ? (
                  <button
                    type="button"
                    onClick={chat.stop}
                    className="flex h-10 items-center gap-2 rounded-xl bg-red-600 px-3 text-sm font-medium text-white transition hover:bg-red-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500"
                  >
                    <Icon path={icons.stop} className="h-3.5 w-3.5" />
                    Stop
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!input.trim()}
                    className="flex h-10 items-center gap-2 rounded-xl bg-indigo-600 px-3 text-sm font-medium text-white transition hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Icon path={icons.send} className="h-4 w-4" />
                    Send
                  </button>
                )}
              </div>
              <p className="mt-2 text-center text-[11px] text-zinc-500">
                Enter to send · Shift+Enter for a new line
              </p>
            </form>
          </div>
        </main>

        {/* Desktop sources rail */}
        <aside className="hidden w-80 shrink-0 flex-col border-l border-zinc-200 bg-white/50 dark:border-zinc-800 dark:bg-zinc-900/30 xl:flex">
          <div className="border-b border-zinc-200 px-4 py-4 dark:border-zinc-800">
            <h2 className="text-sm font-semibold">{tr("sources")}</h2>
            <p className="text-[11px] text-zinc-500">
              {tr("sourcesLatest")}
            </p>
          </div>
          <div className="flex-1 overflow-y-auto p-3">
            <SourcePanel
              sources={visibleSources}
              activeSource={activeSource}
              onSelect={setActiveSource}
            />
          </div>
        </aside>
      </div>

      {/* Mobile sources sheet */}
      {showSources && (
        <div className="fixed inset-0 z-50 xl:hidden" role="dialog" aria-modal="true" aria-label="Sources">
          <button
            type="button"
            className="absolute inset-0 bg-zinc-950/40 backdrop-blur-sm"
            onClick={() => setShowSources(false)}
            aria-label="Close sources"
          />
          <div className="absolute inset-y-0 right-0 flex w-full max-w-sm flex-col border-l border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-900">
            <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
              <div>
                <h2 className="text-sm font-semibold">{tr("sources")}</h2>
                <p className="text-[11px] text-zinc-500">{visibleSources.length} {tr("sourcesCount")}</p>
              </div>
              <button
                type="button"
                onClick={() => setShowSources(false)}
                className="rounded-lg p-2 text-zinc-500 hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-indigo-500 dark:hover:bg-zinc-800"
                aria-label="Close sources"
              >
                <Icon path={icons.close} className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3">
              <SourcePanel
                sources={visibleSources}
                activeSource={activeSource}
                onSelect={setActiveSource}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
