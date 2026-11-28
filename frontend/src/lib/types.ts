export type DocumentStatus = "processing" | "ready" | "error";

export interface DocumentOut {
  id: string;
  filename: string;
  status: DocumentStatus;
  error: string | null;
  page_count: number | null;
  created_at: string;
}

export interface SourceOut {
  source_id: string;
  document_id: string;
  filename: string;
  page: number | null;
  chunk_index: number;
  score: number;
  snippet: string;
}

export interface ChatRequest {
  question: string;
  conversation_id?: string | null;
  top_k?: number | null;
}

export interface ChatResponse {
  conversation_id: string;
  answer: string;
  sources: SourceOut[];
}

export interface MessageOut {
  id: number;
  role: "user" | "assistant";
  content: string;
  sources: SourceOut[] | null;
  created_at: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources: SourceOut[];
  createdAt: string;
  streaming?: boolean;
}

export interface ConversationSummary {
  id: string;
  title: string;
  updatedAt: string;
}

export interface UserOut {
  id: string;
  email: string;
  created_at: string;
}

export interface TokenOut {
  access_token: string;
  token_type: string;
}

export interface Settings {
  apiUrl: string;
  accessToken: string | null;
  user: UserOut | null;
}
