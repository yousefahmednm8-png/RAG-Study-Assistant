import type { ConversationSummary, Settings } from "./types";

export const SETTINGS_KEY = "rag-settings";
const CONVERSATIONS_KEY = "rag-conversations";

export const DEFAULT_SETTINGS: Settings = {
  apiUrl: process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000",
  accessToken: null,
  user: null,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function loadSettings(): Settings {
  if (typeof window === "undefined") return { ...DEFAULT_SETTINGS };
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "null");
    if (!isRecord(parsed)) return { ...DEFAULT_SETTINGS };
    return {
      apiUrl:
        typeof parsed.apiUrl === "string" && parsed.apiUrl.trim()
          ? parsed.apiUrl
          : DEFAULT_SETTINGS.apiUrl,
      accessToken: typeof parsed.accessToken === "string" ? parsed.accessToken : null,
      user: isRecord(parsed.user) ? (parsed.user as unknown as Settings["user"]) : null,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: Settings): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Storage may be unavailable (private mode, quota); settings stay in memory.
  }
}

function isConversation(value: unknown): value is ConversationSummary {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.title === "string" &&
    typeof value.updatedAt === "string"
  );
}

export function listConversations(): ConversationSummary[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(CONVERSATIONS_KEY) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isConversation).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch {
    return [];
  }
}

function writeConversations(conversations: ConversationSummary[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(CONVERSATIONS_KEY, JSON.stringify(conversations));
  } catch {
    // Keep the app usable if storage is disabled or full.
  }
}

export function upsertConversation(conversation: ConversationSummary): void {
  const all = listConversations().filter((item) => item.id !== conversation.id);
  all.push(conversation);
  all.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  writeConversations(all);
}

export function removeConversation(id: string): void {
  writeConversations(listConversations().filter((item) => item.id !== id));
}
