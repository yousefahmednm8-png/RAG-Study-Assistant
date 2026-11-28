import type { ChatRequest, SourceOut } from "./types";

export interface SSEEvent {
  event: string;
  data: unknown;
}

export interface ChatStreamMeta {
  conversation_id: string;
  sources: SourceOut[];
}

export interface StreamChatOptions {
  apiUrl: string;
  accessToken: string | null;
  body: ChatRequest;
  signal?: AbortSignal;
  onMeta?: (meta: ChatStreamMeta) => void;
  onToken?: (text: string) => void;
  onDone?: (conversationId: string) => void;
  onError?: (message: string) => void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Parse complete SSE blocks; malformed JSON stays a raw string instead of throwing. */
export function parseSSE(text: string): SSEEvent[] {
  const events: SSEEvent[] = [];
  for (const block of text.replace(/\r\n/g, "\n").split(/\n\n+/)) {
    let event = "message";
    const dataLines: string[] = [];
    for (const line of block.split("\n")) {
      if (line.startsWith(":")) continue;
      const separator = line.indexOf(":");
      const field = separator === -1 ? line : line.slice(0, separator);
      let value = separator === -1 ? "" : line.slice(separator + 1);
      if (value.startsWith(" ")) value = value.slice(1);
      if (field === "event" && value) event = value;
      else if (field === "data") dataLines.push(value);
    }
    if (dataLines.length === 0) continue;
    const raw = dataLines.join("\n");
    let data: unknown = raw;
    try {
      data = JSON.parse(raw) as unknown;
    } catch {
      // Keep the raw payload; callers can ignore events they don't understand.
    }
    events.push({ event, data });
  }
  return events;
}

function errorMessage(cause: unknown, fallback: string): string {
  return cause instanceof Error && cause.message ? cause.message : fallback;
}

export async function streamChat(options: StreamChatOptions): Promise<void> {
  const { apiUrl, accessToken, body, signal, onMeta, onToken, onDone, onError } = options;

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "text/event-stream",
  };
  if (accessToken) headers["Authorization"] = `Bearer ${accessToken}`;

  let response: Response;
  try {
    response = await fetch(`${apiUrl.replace(/\/+$/, "")}/chat/stream`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal,
    });
  } catch (cause) {
    if (!signal?.aborted) onError?.(errorMessage(cause, "Chat request failed"));
    return;
  }
  if (!response.ok) {
    onError?.(`Chat request failed (${response.status} ${response.statusText}).`);
    return;
  }
  if (!response.body) {
    onError?.("Streaming is not supported by this browser.");
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  // Returns true when a terminal event (done/error) was handled.
  const handleBlock = (block: string): boolean => {
    for (const { event, data } of parseSSE(block)) {
      if (!isRecord(data)) continue;
      if (event === "meta" && typeof data.conversation_id === "string") {
        onMeta?.({
          conversation_id: data.conversation_id,
          sources: Array.isArray(data.sources) ? (data.sources as SourceOut[]) : [],
        });
      } else if (event === "token" && typeof data.text === "string") {
        onToken?.(data.text);
      } else if (event === "error") {
        onError?.(typeof data.message === "string" ? data.message : "Stream error");
        return true;
      } else if (event === "done" && typeof data.conversation_id === "string") {
        onDone?.(data.conversation_id);
        return true;
      }
    }
    return false;
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (value) buffer += decoder.decode(value, { stream: true });
      buffer = buffer.replace(/\r\n/g, "\n");

      let boundary = buffer.indexOf("\n\n");
      while (boundary >= 0) {
        const stop = handleBlock(buffer.slice(0, boundary + 2));
        buffer = buffer.slice(boundary + 2);
        if (stop) return;
        boundary = buffer.indexOf("\n\n");
      }
      if (done) {
        buffer += decoder.decode();
        if (buffer.trim()) handleBlock(buffer);
        return;
      }
    }
  } catch (cause) {
    if (!signal?.aborted) onError?.(errorMessage(cause, "Stream failed"));
  } finally {
    void reader.cancel().catch(() => undefined);
  }
}
