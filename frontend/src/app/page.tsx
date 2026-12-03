"use client";

import Link from "next/link";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  AlertTriangleIcon,
  ArrowUpRightIcon,
  BookOpenIcon,
  CheckIcon,
  CopyIcon,
  FileTextIcon,
  HelpCircleIcon,
  ListChecksIcon,
  MessageSquareIcon,
  PanelLeftIcon,
  PlusIcon,
  QuoteIcon,
  ScaleIcon,
  Settings2Icon,
  ShieldCheckIcon,
  SparklesIcon,
  Trash2Icon,
  type LucideIcon,
} from "lucide-react";
import type { Components } from "streamdown";

import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from "@/components/ai-elements/conversation";
import {
  Message,
  MessageAction,
  MessageContent,
  MessageResponse,
  MessageToolbar,
} from "@/components/ai-elements/message";
import {
  PromptInput,
  PromptInputFooter,
  PromptInputProvider,
  PromptInputSubmit,
  PromptInputTextarea,
  usePromptInputController,
} from "@/components/ai-elements/prompt-input";
import { PreferencesControls } from "@/components/preferences-controls";
import { usePrefs } from "@/components/preferences-provider";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "@/components/ui/hover-card";
import { Progress } from "@/components/ui/progress";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { useChatStream } from "@/hooks/use-chat-stream";
import {
  deleteConversation as deleteServerConversation,
  listConversations as listServerConversations,
} from "@/lib/api";
import { t, type Lang } from "@/lib/i18n";
import {
  listConversations as listLocalConversations,
  removeConversation,
} from "@/lib/storage";
import type { ChatMessage, ConversationSummary, SourceOut } from "@/lib/types";
import { cn } from "@/lib/utils";

/* -------------------------------------------------------------------------- */
/* Evidence context — citation chips and the rail share one focus handler      */
/* -------------------------------------------------------------------------- */

interface EvidenceApi {
  byId: Map<string, SourceOut>;
  focus: (id: string) => void;
  lang: Lang;
}

const EvidenceContext = createContext<EvidenceApi | null>(null);

/** Turn `[S1]` into a markdown link so Streamdown routes it to CitationChip. */
function linkCitations(content: string): string {
  // Models cite one or several sources, e.g. "[S1]" or "[S1, S3]". Link each id
  // separately so every chip resolves to its evidence card.
  return content.replace(
    /\[(S\d+(?:\s*,\s*S\d+)*)\](?!\()/g,
    (_match, group: string) =>
      group
        .split(",")
        .map((id) => id.trim())
        .map((id) => `[${id}](#source-${id})`)
        .join(", "),
  );
}

/** Render a citation as a verdigris chip with a hover preview of the passage. */
function CitationChip({
  href,
  children,
  node: _node,
}: {
  href?: string;
  children?: React.ReactNode;
  node?: unknown;
}) {
  const evidence = useContext(EvidenceContext);

  if (!href?.startsWith("#source-")) {
    return (
      <a
        href={href}
        rel="noreferrer"
        target="_blank"
        className="font-sans text-[0.85em] font-medium text-primary underline decoration-primary/40 underline-offset-2"
      >
        {children}
      </a>
    );
  }

  const id = decodeURIComponent(href.slice("#source-".length));
  const source = evidence?.byId.get(id);
  const lang = evidence?.lang ?? "en";

  return (
    <HoverCard>
      <HoverCardTrigger
        render={
          <a
            href={href}
            onClick={(event) => {
              event.preventDefault();
              evidence?.focus(id);
            }}
            className="mx-0.5 inline-flex translate-y-[-1px] items-center rounded-md border border-primary/30 bg-primary/8 px-1.5 align-baseline font-sans text-[0.72em] font-semibold leading-[1.6] text-primary no-underline transition-colors hover:border-primary/50 hover:bg-primary/15 focus-visible:ring-2 focus-visible:ring-ring/50"
            aria-label={
              source
                ? `${t(lang, "openSource")}: ${source.filename}`
                : t(lang, "openSource")
            }
          />
        }
      >
        {children}
      </HoverCardTrigger>
      {source ? (
        <HoverCardContent className="w-80">
          <div className="flex items-center justify-between gap-2">
            <span className="rounded bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-primary">
              {source.source_id}
            </span>
            <span className="text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
              {source.page
                ? `${t(lang, "page")} ${source.page}`
                : `${t(lang, "chunk")} ${source.chunk_index + 1}`}
            </span>
          </div>
          <p className="mt-2 truncate font-sans text-xs font-medium">
            {source.filename}
          </p>
          <p className="mt-1.5 line-clamp-4 font-sans text-xs leading-relaxed text-muted-foreground">
            {source.snippet}
          </p>
          <p className="mt-2 font-sans text-[10px] font-medium text-primary">
            {t(lang, "openSource")} →
          </p>
        </HoverCardContent>
      ) : null}
    </HoverCard>
  );
}

const markdownComponents = { a: CitationChip } as Components;

/* -------------------------------------------------------------------------- */
/* Small pieces                                                               */
/* -------------------------------------------------------------------------- */

function groupHistory(items: ConversationSummary[], startOfToday: number) {
  const weekAgo = startOfToday - 6 * 24 * 60 * 60 * 1000;
  const groups: {
    key: "today" | "previous7" | "earlier";
    items: ConversationSummary[];
  }[] = [
    { key: "today", items: [] },
    { key: "previous7", items: [] },
    { key: "earlier", items: [] },
  ];

  for (const item of items) {
    const time = new Date(item.updatedAt).getTime();
    if (!Number.isFinite(time) || time >= startOfToday) {
      groups[0].items.push(item);
    } else if (time >= weekAgo) {
      groups[1].items.push(item);
    } else {
      groups[2].items.push(item);
    }
  }

  return groups.filter((group) => group.items.length > 0);
}

function StudyMark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "relative grid size-9 shrink-0 place-items-center rounded-xl border border-primary/25 bg-primary/10 text-primary",
        className,
      )}
      aria-hidden="true"
    >
      <BookOpenIcon className="size-[18px]" strokeWidth={1.75} />
      <span className="absolute -end-0.5 -top-0.5 size-2 rounded-full bg-primary" />
    </span>
  );
}

function SidebarSkeleton() {
  return (
    <div className="space-y-2 px-2" aria-hidden="true">
      {[0, 1, 2, 3].map((row) => (
        <Skeleton key={row} className="h-10 w-full rounded-lg" />
      ))}
    </div>
  );
}

function SuggestionButton({
  label,
  icon: Icon,
}: {
  label: string;
  icon: LucideIcon;
}) {
  const controller = usePromptInputController();

  return (
    <Button
      type="button"
      variant="outline"
      onClick={() => {
        controller.textInput.setInput(label);
        requestAnimationFrame(() => {
          document
            .querySelector<HTMLTextAreaElement>('textarea[name="message"]')
            ?.focus();
        });
      }}
      className="h-auto min-h-11 justify-start gap-2.5 whitespace-normal rounded-xl border-border/70 bg-card/70 px-3 py-2.5 text-start text-[13px] font-normal text-muted-foreground transition-colors hover:border-primary/30 hover:bg-card hover:text-foreground"
    >
      <Icon className="size-4 shrink-0 text-primary/80" aria-hidden="true" />
      <span>{label}</span>
    </Button>
  );
}

function Composer({
  onSend,
  isStreaming,
  onStop,
}: {
  onSend: (text: string) => void;
  isStreaming: boolean;
  onStop: () => void;
}) {
  const { lang } = usePrefs();

  return (
    <PromptInput
      onSubmit={({ text }) => {
        const value = text.trim();
        if (!value || isStreaming) return;
        onSend(value);
      }}
      className={cn(
        "[&_[data-slot=input-group]]:rounded-[1.65rem]",
        "[&_[data-slot=input-group]]:border-border/80",
        "[&_[data-slot=input-group]]:bg-card",
        "[&_[data-slot=input-group]]:shadow-[0_28px_70px_-46px_oklch(0.21_0.015_160/0.55)]",
        "dark:[&_[data-slot=input-group]]:shadow-[0_28px_70px_-40px_oklch(0_0_0/0.8)]",
      )}
    >
      <PromptInputTextarea
        aria-label={t(lang, "askAria")}
        placeholder={t(lang, "askPlaceholder")}
        className="min-h-[3.5rem] px-4 pt-4 text-[0.975rem] leading-relaxed"
      />
      <PromptInputFooter className="justify-end px-2.5 pb-2.5 pt-1">
        <PromptInputSubmit
          status={isStreaming ? "streaming" : undefined}
          onStop={onStop}
          aria-label={isStreaming ? t(lang, "stop") : t(lang, "send")}
          className="size-11 rounded-full shadow-sm"
        />
      </PromptInputFooter>
    </PromptInput>
  );
}

function CopyAction({ text }: { text: string }) {
  const { lang } = usePrefs();
  const [copied, setCopied] = useState(false);

  const copy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard may be blocked outside a secure context */
    }
  }, [text]);

  return (
    <MessageAction
      tooltip={copied ? t(lang, "copied") : t(lang, "copy")}
      label={copied ? t(lang, "copied") : t(lang, "copy")}
      onClick={() => void copy()}
      className="size-11 text-muted-foreground hover:text-foreground sm:size-8"
    >
      {copied ? (
        <CheckIcon className="text-primary" aria-hidden="true" />
      ) : (
        <CopyIcon aria-hidden="true" />
      )}
    </MessageAction>
  );
}

function AssistantMessage({ message }: { message: ChatMessage }) {
  const { lang } = usePrefs();
  const evidence = useContext(EvidenceContext);
  const markdown = useMemo(
    () => linkCitations(message.content),
    [message.content],
  );
  const streaming = Boolean(message.streaming);

  return (
    <Message from="assistant" className="message-in max-w-none">
      <div className="mb-2.5 flex items-center gap-2">
        <span
          className="grid size-6 place-items-center rounded-full border border-primary/25 bg-primary/10 text-primary"
          aria-hidden="true"
        >
          <SparklesIcon className="size-3.5" />
        </span>
        <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
          {t(lang, "assistant")}
        </span>
        {streaming ? (
          <span className="text-[11px] text-muted-foreground/80">
            · {message.content ? t(lang, "composing") : t(lang, "thinking")}
          </span>
        ) : null}
      </div>

      <div className="border-s-2 border-primary/20 ps-4 sm:ps-5">
        <MessageResponse
          className="prose-reading"
          components={markdownComponents}
          caret="block"
          isAnimating={streaming}
          linkSafety={{ enabled: false }}
        >
          {markdown}
        </MessageResponse>
      </div>

      {message.sources.length > 0 || message.content ? (
        <MessageToolbar className="mt-3 border-t border-border/50 pt-2">
          <div className="flex min-w-0 items-center gap-1">
            {message.sources.length > 0 ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => evidence?.focus(message.sources[0].source_id)}
                className="h-11 gap-1.5 px-2 text-[11px] font-medium text-muted-foreground hover:text-foreground sm:h-8"
              >
                <QuoteIcon
                  className="size-3.5 text-primary"
                  aria-hidden="true"
                />
                {t(lang, "sourcesUsed").replace(
                  "{n}",
                  String(message.sources.length),
                )}
              </Button>
            ) : null}
          </div>
          <CopyAction text={message.content} />
        </MessageToolbar>
      ) : null}
    </Message>
  );
}

function UserMessage({ message }: { message: ChatMessage }) {
  return (
    <Message
      from="user"
      className="message-in max-w-[88%] sm:max-w-[75%]"
    >
      <MessageContent className="rounded-2xl rounded-ee-md border border-border/60 bg-secondary px-4 py-2.5 text-[0.95rem] leading-relaxed text-secondary-foreground shadow-[0_1px_0_oklch(0_0_0/0.03)]">
        <p className="whitespace-pre-wrap break-words">{message.content}</p>
      </MessageContent>
    </Message>
  );
}

function SourceList({
  sources,
  activeId,
  onSelect,
}: {
  sources: SourceOut[];
  activeId: string | null;
  onSelect: (id: string) => void;
}) {
  const { lang } = usePrefs();

  if (sources.length === 0) {
    return (
      <Empty className="border-0 px-4 py-12">
        <EmptyHeader>
          <EmptyMedia className="size-11 rounded-xl border border-primary/20 bg-primary/8 text-primary">
            <QuoteIcon className="size-5" aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle className="text-sm font-medium">
            {t(lang, "noEvidence")}
          </EmptyTitle>
          <EmptyDescription className="text-xs leading-relaxed">
            {t(lang, "noEvidenceHint")}
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  const topScore = Math.max(...sources.map((source) => source.score), 0);

  return (
    <ul className="space-y-2">
      {sources.map((source) => {
        const active = source.source_id === activeId;
        // Cross-encoder scores are raw logits, not probabilities. Rank each hit
        // relative to the best one so the bar stays meaningful.
        const relative =
          topScore > 0
            ? Math.max(4, Math.round((source.score / topScore) * 100))
            : 0;

        return (
          <li key={`${source.document_id}-${source.chunk_index}`}>
            <button
              id={`source-${source.source_id}`}
              type="button"
              onClick={() => onSelect(source.source_id)}
              className={cn(
                "group/source w-full rounded-xl border bg-card p-3.5 text-start transition-colors",
                active
                  ? "source-flash border-primary/45 bg-accent/40"
                  : "border-border/70 hover:border-primary/30 hover:bg-accent/20",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center rounded-md border border-primary/20 bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-primary">
                  {source.source_id}
                </span>
                <span className="text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
                  {source.page
                    ? `${t(lang, "page")} ${source.page}`
                    : `${t(lang, "chunk")} ${source.chunk_index + 1}`}
                </span>
              </div>
              <p className="mt-2 truncate text-xs font-medium text-foreground">
                {source.filename}
              </p>
              <p className="mt-1.5 line-clamp-4 text-xs leading-relaxed text-muted-foreground">
                {source.snippet}
              </p>
              <div className="mt-2.5 space-y-1.5">
                <Progress
                  value={relative}
                  aria-label={`${t(lang, "relevance")} ${relative}%`}
                  className="gap-0 [&_[data-slot=progress-track]]:h-[3px]"
                />
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] tabular-nums text-muted-foreground">
                    {t(lang, "relevance")} {relative}%
                  </span>
                  <ArrowUpRightIcon
                    className="size-3 text-primary opacity-0 transition-opacity group-hover/source:opacity-100 group-focus-visible/source:opacity-100"
                    aria-hidden="true"
                  />
                </div>
              </div>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function ChatError({
  error,
  onRetry,
}: {
  error: string;
  onRetry: () => void;
}) {
  const { lang } = usePrefs();

  return (
    <Alert variant="destructive" className="mb-3">
      <AlertTriangleIcon aria-hidden="true" />
      <AlertTitle>{t(lang, "failed")}</AlertTitle>
      <AlertDescription>
        <p className="break-words">{error}</p>
        <Button
          type="button"
          variant="link"
          size="sm"
          onClick={onRetry}
          className="h-auto px-0 text-destructive underline underline-offset-2"
        >
          {t(lang, "tryAgain")}
        </Button>
      </AlertDescription>
    </Alert>
  );
}

/* -------------------------------------------------------------------------- */
/* Page                                                                       */
/* -------------------------------------------------------------------------- */

export default function ChatPage() {
  const { lang } = usePrefs();
  const {
    messages,
    isStreaming,
    error,
    sources,
    conversationId,
    send,
    stop,
    loadConversation,
    clear,
  } = useChatStream();

  const [history, setHistory] = useState<ConversationSummary[]>([]);
  const [historyReady, setHistoryReady] = useState(false);
  const [startOfToday, setStartOfToday] = useState<number | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const [activeSource, setActiveSource] = useState<string | null>(null);
  const [loadingConversation, setLoadingConversation] = useState(false);

  const tr = useCallback(
    (key: Parameters<typeof t>[1]) => t(lang, key),
    [lang],
  );

  const sourcesById = useMemo(
    () => new Map(sources.map((source) => [source.source_id, source])),
    [sources],
  );

  const focusSource = useCallback((id: string) => {
    setActiveSource(id);
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(min-width: 1280px)").matches
    ) {
      requestAnimationFrame(() => {
        document
          .getElementById(`source-${id}`)
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    } else {
      setEvidenceOpen(true);
    }
  }, []);

  const evidenceApi = useMemo<EvidenceApi>(
    () => ({ byId: sourcesById, focus: focusSource, lang }),
    [sourcesById, focusSource, lang],
  );

  // Hydrate local history, then merge server-side conversations.
  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect */
    setHistory(listLocalConversations());
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    setStartOfToday(today.getTime());
    setHistoryReady(true);
    /* eslint-enable react-hooks/set-state-in-effect */

    let cancelled = false;
    listServerConversations()
      .then((rows) => {
        if (cancelled) return;
        setHistory((previous) => {
          const merged = new Map(
            previous.map((item) => [item.id, item] as const),
          );
          for (const row of rows) {
            if (merged.has(row.id)) continue;
            merged.set(row.id, {
              id: row.id,
              title: row.title ?? "Untitled",
              updatedAt: row.created_at,
            });
          }
          return [...merged.values()].sort((a, b) =>
            b.updatedAt.localeCompare(a.updatedAt),
          );
        });
      })
      .catch(() => {
        /* The backend may be offline; local history still works. */
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Keep the sidebar in sync when a stream finishes and stores its title.
  useEffect(() => {
    if (!historyReady) return;
    /* eslint-disable-next-line react-hooks/set-state-in-effect */
    setHistory((previous) => {
      const merged = new Map(previous.map((item) => [item.id, item] as const));
      for (const item of listLocalConversations()) merged.set(item.id, item);
      return [...merged.values()].sort((a, b) =>
        b.updatedAt.localeCompare(a.updatedAt),
      );
    });
  }, [historyReady, conversationId, isStreaming]);

  const startNew = useCallback(() => {
    clear();
    setHistoryOpen(false);
    setActiveSource(null);
  }, [clear]);

  const openConversation = useCallback(
    async (id: string) => {
      setHistoryOpen(false);
      if (id === conversationId) return;
      setLoadingConversation(true);
      try {
        await loadConversation(id);
      } finally {
        setLoadingConversation(false);
      }
    },
    [conversationId, loadConversation],
  );

  const remove = useCallback(
    async (id: string) => {
      try {
        await deleteServerConversation(id);
      } catch {
        /* Local-only conversations have no server record to delete. */
      }
      removeConversation(id);
      setHistory((previous) => previous.filter((item) => item.id !== id));
      if (id === conversationId) clear();
    },
    [clear, conversationId],
  );

  const retry = useCallback(() => {
    const lastUser = [...messages].reverse().find((m) => m.role === "user");
    if (lastUser) void send(lastUser.content);
  }, [messages, send]);

  const groups = useMemo(
    () => (startOfToday === null ? [] : groupHistory(history, startOfToday)),
    [history, startOfToday],
  );
  const activeConversation = history.find((item) => item.id === conversationId);
  const activeTitle =
    activeConversation?.title ??
    messages.find((message) => message.role === "user")?.content ??
    tr("appTitle");

  const sidebar = (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-3 px-4 pb-4 pt-4">
        <StudyMark />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold tracking-tight">
            Study Desk
          </p>
          <p className="truncate text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
            {tr("appTitle")}
          </p>
        </div>
      </div>

      <div className="px-3">
        <Button
          type="button"
          variant="outline"
          onClick={startNew}
          aria-label={tr("newChatAria")}
          className="h-11 w-full justify-start gap-2.5 rounded-xl border-border/70 bg-card/60 px-2.5 text-sm font-medium shadow-none hover:bg-card"
        >
          <span
            className="grid size-6 place-items-center rounded-md bg-primary/12 text-primary"
            aria-hidden="true"
          >
            <PlusIcon className="size-3.5" />
          </span>
          {tr("newChat")}
        </Button>
      </div>

      <div className="mt-5 flex min-h-0 flex-1 flex-col">
        <p className="px-4 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
          {tr("history")}
        </p>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          {!historyReady ? (
            <SidebarSkeleton />
          ) : groups.length === 0 ? (
            <div className="mx-1 rounded-xl border border-dashed border-border/80 px-3 py-5 text-center">
              <MessageSquareIcon
                className="mx-auto size-4 text-muted-foreground/60"
                aria-hidden="true"
              />
              <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
                {tr("noConversations")}
              </p>
            </div>
          ) : (
            groups.map((group) => (
              <div key={group.key} className="mb-3">
                <p className="px-2 pb-1 text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground/70">
                  {tr(group.key)}
                </p>
                <ul className="space-y-0.5">
                  {group.items.map((item) => {
                    const active = item.id === conversationId;
                    return (
                      <li
                        key={item.id}
                        className="group/conv flex items-stretch gap-0.5"
                      >
                        <button
                          type="button"
                          onClick={() => void openConversation(item.id)}
                          title={item.title}
                          className={cn(
                            "flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2.5 text-start text-[13px] transition-colors",
                            active
                              ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                              : "text-muted-foreground hover:bg-sidebar-accent/50 hover:text-foreground",
                          )}
                        >
                          <MessageSquareIcon
                            className={cn(
                              "size-4 shrink-0",
                              active ? "text-primary" : "opacity-55",
                            )}
                            aria-hidden="true"
                          />
                          <span className="truncate">{item.title}</span>
                        </button>

                        <AlertDialog>
                          <AlertDialogTrigger
                            render={
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                aria-label={tr("deleteConversation")}
                                className="size-11 shrink-0 text-muted-foreground/60 hover:text-destructive sm:size-8"
                              />
                            }
                          >
                            <Trash2Icon aria-hidden="true" />
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>
                                {tr("deleteConversation")}
                              </AlertDialogTitle>
                              <AlertDialogDescription>
                                {tr("deleteConversationBody")}
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>
                                {tr("cancel")}
                              </AlertDialogCancel>
                              <AlertDialogAction
                                variant="destructive"
                                onClick={() => void remove(item.id)}
                              >
                                {tr("delete")}
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))
          )}
        </div>
      </div>

      <nav className="border-t border-sidebar-border/70 px-2 py-2.5">
        <Link
          href="/documents"
          onClick={() => setHistoryOpen(false)}
          className="flex min-h-11 items-center gap-2.5 rounded-lg px-2.5 text-[13px] text-muted-foreground transition-colors hover:bg-sidebar-accent/50 hover:text-foreground"
        >
          <FileTextIcon className="size-4" aria-hidden="true" />
          {tr("documents")}
        </Link>
        <Link
          href="/settings"
          onClick={() => setHistoryOpen(false)}
          className="flex min-h-11 items-center gap-2.5 rounded-lg px-2.5 text-[13px] text-muted-foreground transition-colors hover:bg-sidebar-accent/50 hover:text-foreground"
        >
          <Settings2Icon className="size-4" aria-hidden="true" />
          {tr("settings")}
        </Link>
        <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-sidebar-border/70 px-1 pt-2">
          <span className="ps-1.5 text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
            {tr("local")}
          </span>
          <PreferencesControls />
        </div>
      </nav>
    </div>
  );

  return (
    <EvidenceContext.Provider value={evidenceApi}>
      <PromptInputProvider>
        <div className="reading-desk flex h-dvh overflow-hidden bg-background">
          {/* Desktop sidebar */}
          <aside className="hidden w-[17.5rem] shrink-0 flex-col border-e border-border/70 bg-sidebar/70 lg:flex">
            {sidebar}
          </aside>

          {/* Mobile history */}
          <Sheet open={historyOpen} onOpenChange={setHistoryOpen}>
            <SheetContent side="left" className="w-[88%] gap-0 p-0 sm:max-w-sm">
              <SheetHeader className="sr-only">
                <SheetTitle>{tr("history")}</SheetTitle>
                <SheetDescription>{tr("menu")}</SheetDescription>
              </SheetHeader>
              {sidebar}
            </SheetContent>
          </Sheet>

          {/* Main column */}
          <div className="flex min-w-0 flex-1 flex-col">
            <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border/70 bg-background/80 px-2 backdrop-blur sm:px-4">
              <Button
                type="button"
                variant="ghost"
                size="icon-lg"
                onClick={() => setHistoryOpen(true)}
                aria-label={tr("menu")}
                className="size-11 text-muted-foreground hover:text-foreground lg:hidden"
              >
                <PanelLeftIcon aria-hidden="true" />
              </Button>

              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-semibold tracking-tight">
                  {activeTitle}
                </p>
                <p className="flex items-center gap-1.5 truncate text-[11px] text-muted-foreground">
                  {isStreaming ? (
                    <>
                      <span
                        className="size-1.5 rounded-full bg-primary"
                        aria-hidden="true"
                      />
                      {tr("composing")}
                    </>
                  ) : (
                    tr("groundedDesc")
                  )}
                </p>
              </div>

              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setEvidenceOpen(true)}
                  aria-label={tr("evidence")}
                  className="h-11 gap-2 rounded-lg border-border/70 bg-card/60 px-2.5 text-[12px] font-medium text-muted-foreground shadow-none hover:text-foreground sm:h-10 xl:hidden"
                >
                  <QuoteIcon
                    className="size-3.5 text-primary"
                    aria-hidden="true"
                  />
                  <span className="hidden sm:inline">{tr("evidence")}</span>
                  {sources.length > 0 ? (
                    <Badge
                      variant="secondary"
                      className="h-5 min-w-5 justify-center rounded-md px-1 font-mono text-[10px] tabular-nums"
                    >
                      {sources.length}
                    </Badge>
                  ) : null}
                </Button>
                <div className="hidden sm:block lg:hidden">
                  <PreferencesControls />
                </div>
              </div>
            </header>

            {messages.length === 0 ? (
              <div className="reading-desk flex min-h-0 flex-1 justify-center overflow-y-auto px-4 py-10 sm:items-center">
                {loadingConversation ? (
                  <div className="w-full max-w-2xl space-y-3" aria-busy="true">
                    <Skeleton className="mx-auto h-10 w-3/4 rounded-lg" />
                    <Skeleton className="mx-auto h-5 w-1/2 rounded-md" />
                    <Skeleton className="h-28 w-full rounded-2xl" />
                  </div>
                ) : (
                  <div className="w-full max-w-2xl">
                    <div className="mb-8 text-center">
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/20 bg-primary/8 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-primary">
                        <ShieldCheckIcon
                          className="size-3"
                          aria-hidden="true"
                        />
                        {tr("grounded")}
                      </span>
                      <h1 className="mt-5 font-serif text-[2.45rem] leading-[1.04] tracking-tight text-balance sm:text-6xl">
                        {tr("heroTitle")}
                      </h1>
                      <p className="mx-auto mt-4 max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-[15px]">
                        {tr("heroBody")}
                      </p>
                    </div>

                    {error ? <ChatError error={error} onRetry={retry} /> : null}

                    <Composer
                      onSend={(text) => void send(text)}
                      isStreaming={isStreaming}
                      onStop={stop}
                    />

                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      <SuggestionButton
                        label={tr("explain")}
                        icon={SparklesIcon}
                      />
                      <SuggestionButton
                        label={tr("summarize")}
                        icon={ListChecksIcon}
                      />
                      <SuggestionButton
                        label={tr("practice")}
                        icon={HelpCircleIcon}
                      />
                      <SuggestionButton
                        label={tr("compare")}
                        icon={ScaleIcon}
                      />
                    </div>

                    <p className="mt-5 hidden text-center text-[11px] text-muted-foreground sm:block">
                      {tr("sendHint")}
                    </p>
                  </div>
                )}
              </div>
            ) : (
              <>
                <Conversation className="min-h-0 flex-1">
                  <ConversationContent className="mx-auto w-full max-w-3xl gap-9 px-4 pb-10 pt-8 sm:px-6">
                    {messages.map((message) =>
                      message.role === "user" ? (
                        <UserMessage key={message.id} message={message} />
                      ) : (
                        <AssistantMessage key={message.id} message={message} />
                      ),
                    )}
                  </ConversationContent>
                  <ConversationScrollButton />
                </Conversation>

                <div className="shrink-0 border-t border-border/60 bg-background/85 px-3 pb-3 pt-3 backdrop-blur sm:px-6">
                  <div className="mx-auto w-full max-w-3xl">
                    {error ? <ChatError error={error} onRetry={retry} /> : null}
                    <Composer
                      onSend={(text) => void send(text)}
                      isStreaming={isStreaming}
                      onStop={stop}
                    />
                    <p className="mt-2 hidden text-center text-[11px] text-muted-foreground sm:block">
                      {tr("sendHint")}
                    </p>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Desktop evidence rail */}
          <aside className="hidden w-[21rem] shrink-0 flex-col border-s border-border/70 bg-sidebar/40 xl:flex">
            <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border/70 px-5">
              <div className="min-w-0">
                <p className="text-[13px] font-semibold tracking-tight">
                  {tr("evidence")}
                </p>
                <p className="truncate text-[11px] text-muted-foreground">
                  {tr("evidenceHint")}
                </p>
              </div>
              <Badge
                variant="outline"
                className="h-6 min-w-6 justify-center rounded-md border-border/70 px-1.5 font-mono text-[10px] tabular-nums text-muted-foreground"
              >
                {sources.length}
              </Badge>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-3">
              <SourceList
                sources={sources}
                activeId={activeSource}
                onSelect={focusSource}
              />
            </div>
          </aside>

          {/* Mobile / tablet evidence */}
          <Sheet open={evidenceOpen} onOpenChange={setEvidenceOpen}>
            <SheetContent
              side="right"
              className="w-full gap-0 p-0 sm:max-w-md"
            >
              <SheetHeader className="border-b px-5 py-4">
                <SheetTitle className="text-sm font-semibold tracking-tight">
                  {tr("evidence")}
                </SheetTitle>
                <SheetDescription className="text-xs">
                  {tr("evidenceHint")}
                </SheetDescription>
              </SheetHeader>
              <div className="min-h-0 flex-1 overflow-y-auto p-3">
                <SourceList
                  sources={sources}
                  activeId={activeSource}
                  onSelect={setActiveSource}
                />
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </PromptInputProvider>
    </EvidenceContext.Provider>
  );
}
