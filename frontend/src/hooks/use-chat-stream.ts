"use client";

import { useCallback, useRef, useState } from "react";
import { getMessages } from "@/lib/api";
import { streamChat } from "@/lib/sse";
import { listConversations, loadSettings, upsertConversation } from "@/lib/storage";
import type { ChatMessage, ConversationSummary, SourceOut } from "@/lib/types";

const TITLE_LENGTH = 60;

export function useChatStream() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sources, setSources] = useState<SourceOut[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);

  const controllerRef = useRef<AbortController | null>(null);
  const streamingRef = useRef(false);
  const conversationRef = useRef<string | null>(null);
  const loadTokenRef = useRef(0);

  const finish = useCallback((controller: AbortController) => {
    if (controllerRef.current !== controller) return;
    controllerRef.current = null;
    streamingRef.current = false;
    setIsStreaming(false);
  }, []);

  const send = useCallback(
    async (question: string, topK?: number) => {
      const text = question.trim();
      if (!text || streamingRef.current) return;

      const { apiUrl, accessToken } = loadSettings();
      const controller = new AbortController();
      controllerRef.current = controller;
      streamingRef.current = true;
      setIsStreaming(true);
      setError(null);
      setSources([]);

      const now = new Date().toISOString();
      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: "user",
          content: text,
          sources: [],
          createdAt: now,
        },
      ]);
      const assistantId = crypto.randomUUID();
      let answerSources: SourceOut[] = [];

      try {
        await streamChat({
          apiUrl,
          accessToken,
          signal: controller.signal,
          body: { question: text, conversation_id: conversationRef.current, top_k: topK },
          onMeta: ({ conversation_id, sources: metaSources }) => {
            conversationRef.current = conversation_id;
            setConversationId(conversation_id);
            answerSources = metaSources;
            setSources(metaSources);
            setMessages((prev) => [
              ...prev,
              {
                id: assistantId,
                role: "assistant",
                content: "",
                sources: metaSources,
                createdAt: new Date().toISOString(),
                streaming: true,
              },
            ]);
          },
          onToken: (token) => {
            setMessages((prev) =>
              prev.map((message) =>
                message.id === assistantId
                  ? { ...message, content: message.content + token }
                  : message,
              ),
            );
          },
          onDone: (id) => {
            conversationRef.current = id;
            setConversationId(id);
            setMessages((prev) =>
              prev.map((message) =>
                message.id === assistantId
                  ? { ...message, sources: answerSources, streaming: false }
                  : message,
              ),
            );
            const existing = listConversations().find((item) => item.id === id);
            const conversation: ConversationSummary = {
              id,
              title: existing?.title ?? (text.length > TITLE_LENGTH ? `${text.slice(0, TITLE_LENGTH)}…` : text),
              updatedAt: new Date().toISOString(),
            };
            upsertConversation(conversation);
          },
          onError: (message) => {
            setError(message);
            setMessages((prev) =>
              prev.map((item) =>
                item.id === assistantId
                  ? { ...item, sources: answerSources, streaming: false }
                  : item,
              ),
            );
          },
        });
      } finally {
        finish(controller);
      }
    },
    [finish],
  );

  const stop = useCallback(() => {
    controllerRef.current?.abort();
    setMessages((prev) =>
      prev.map((message) => (message.streaming ? { ...message, streaming: false } : message)),
    );
  }, []);

  const loadConversation = useCallback(async (id: string) => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    streamingRef.current = false;
    setIsStreaming(false);
    const token = ++loadTokenRef.current;
    setError(null);
    conversationRef.current = id;
    setConversationId(id);
    try {
      const history = await getMessages(id);
      if (token !== loadTokenRef.current) return;
      const loaded: ChatMessage[] = history.map((item) => ({
        id: String(item.id),
        role: item.role,
        content: item.content,
        sources: item.sources ?? [],
        createdAt: item.created_at,
      }));
      setMessages(loaded);
      const lastAssistant = [...loaded]
        .reverse()
        .find((message) => message.role === "assistant" && message.sources.length > 0);
      setSources(lastAssistant?.sources ?? []);
    } catch (cause) {
      if (token !== loadTokenRef.current) return;
      setError(cause instanceof Error ? cause.message : "Could not load conversation");
    }
  }, []);

  const clear = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    streamingRef.current = false;
    loadTokenRef.current += 1;
    setIsStreaming(false);
    setMessages([]);
    setSources([]);
    setConversationId(null);
    conversationRef.current = null;
    setError(null);
  }, []);

  return { messages, isStreaming, error, sources, conversationId, send, stop, loadConversation, clear };
}
