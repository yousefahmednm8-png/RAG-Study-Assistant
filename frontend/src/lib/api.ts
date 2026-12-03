import type { ChatRequest, ChatResponse, DocumentOut, MessageOut } from "./types";
import { loadSettings } from "./storage";

export { DEFAULT_SETTINGS } from "./storage";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

async function errorText(response: Response): Promise<string> {
  const body = await response.text().catch(() => "");
  try {
    const parsed: unknown = JSON.parse(body);
    if (typeof parsed === "string") return parsed;
    if (isRecord(parsed) && "detail" in parsed) {
      const detail = parsed.detail;
      if (typeof detail === "string") return detail;
      if (detail !== undefined) return JSON.stringify(detail);
    }
  } catch {
    // Plain-text error body.
  }
  return body || response.statusText || `Request failed (${response.status})`;
}

function apiUrl(): string {
  return loadSettings().apiUrl.replace(/\/+$/, "");
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${apiUrl()}${path}`, init);
  } catch {
    throw new ApiError(
      0,
      `Can't reach the backend at ${apiUrl()} — is the API running?`,
    );
  }
  if (!response.ok) {
    throw new ApiError(response.status, await errorText(response));
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

function query(path: string, params: Record<string, number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) search.set(key, String(value));
  }
  const encoded = search.toString();
  return encoded ? `${path}?${encoded}` : path;
}

export function health(): Promise<{ status: string }> {
  return request<{ status: string }>("/health");
}

export function listDocuments(limit?: number, offset?: number): Promise<DocumentOut[]> {
  return request<DocumentOut[]>(query("/documents", { limit, offset }));
}

export async function uploadDocument(file: File): Promise<DocumentOut> {
  const body = new FormData();
  body.append("file", file);
  return request<DocumentOut>("/documents", { method: "POST", body });
}

export function deleteDocument(id: string): Promise<void> {
  return request<void>(`/documents/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export function sendChat(body: ChatRequest): Promise<ChatResponse> {
  return request<ChatResponse>("/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function getMessages(id: string, limit?: number, offset?: number): Promise<MessageOut[]> {
  return request<MessageOut[]>(
    query(`/chat/${encodeURIComponent(id)}/messages`, { limit, offset }),
  );
}

export function listConversations(): Promise<{ id: string; title: string | null; created_at: string }[]> {
  return request("/chat/conversations");
}

export function deleteConversation(id: string): Promise<void> {
  return request<void>(`/chat/${encodeURIComponent(id)}`, { method: "DELETE" });
}
