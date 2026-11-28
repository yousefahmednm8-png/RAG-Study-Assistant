import type {
  ChatRequest,
  ChatResponse,
  DocumentOut,
  MessageOut,
  TokenOut,
  UserOut,
} from "./types";
import { loadSettings, saveSettings } from "./storage";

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

function authHeaders(): HeadersInit {
  const { accessToken } = loadSettings();
  const headers: Record<string, string> = {};
  if (accessToken) headers["Authorization"] = `Bearer ${accessToken}`;
  return headers;
}

async function request<T>(path: string, init: RequestInit = {}, auth = true): Promise<T> {
  const headers = new Headers(init.headers);
  if (auth) {
    const authH = authHeaders() as Record<string, string>;
    for (const [k, v] of Object.entries(authH)) headers.set(k, v);
  }

  let response: Response;
  try {
    response = await fetch(`${apiUrl()}${path}`, { ...init, headers });
  } catch (cause) {
    throw new ApiError(0, cause instanceof Error ? cause.message : "Network error");
  }
  if (!response.ok) {
    const msg = await errorText(response);
    if (response.status === 401) {
      saveSettings({ apiUrl: loadSettings().apiUrl, accessToken: null, user: null });
    }
    throw new ApiError(response.status, msg);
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
  return request<{ status: string }>("/health", undefined, false);
}

export function register(email: string, password: string, inviteCode?: string): Promise<UserOut> {
  return request<UserOut>("/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, invite_code: inviteCode || null }),
  }, false);
}

export function login(email: string, password: string): Promise<TokenOut> {
  const body = new URLSearchParams({ username: email, password });
  return request<TokenOut>("/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  }, false);
}

export function me(): Promise<UserOut> {
  return request<UserOut>("/auth/me");
}

export function listDocuments(limit?: number, offset?: number): Promise<DocumentOut[]> {
  return request<DocumentOut[]>(query("/documents", { limit, offset }));
}

export async function uploadDocument(
  file: File,
  onProgress?: (percent: number) => void,
): Promise<DocumentOut> {
  const body = new FormData();
  body.append("file", file);
  onProgress?.(0);
  const document = await request<DocumentOut>("/documents", { method: "POST", body });
  onProgress?.(100);
  return document;
}

export function getDocument(id: string): Promise<DocumentOut> {
  return request<DocumentOut>(`/documents/${encodeURIComponent(id)}`);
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

export function listConversations(limit?: number): Promise<{ id: string; title: string | null; created_at: string }[]> {
  return request(`/chat/conversations${limit ? `?limit=${limit}` : ""}`);
}

export function deleteConversation(id: string): Promise<void> {
  return request<void>(`/chat/${encodeURIComponent(id)}`, { method: "DELETE" });
}