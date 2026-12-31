/**
 * Provider contracts. Every external capability (LLM, TTS, image generation, storage, archive
 * sources, video publishing) is consumed through one of these interfaces so a provider can be
 * replaced without touching feature code. Concrete adapters arrive with their milestones.
 *
 * Rules every adapter must follow:
 *  - Never fabricate a successful response. Missing credentials → throw ProviderUnavailableError.
 *  - Billable operations must return a cost estimate first and only run after explicit approval.
 *  - Provenance (source URL, license, retrieval time) travels with every piece of retrieved content.
 */

export class ProviderUnavailableError extends Error {
  constructor(
    public readonly integrationId: string,
    message: string,
  ) {
    super(message);
    this.name = "ProviderUnavailableError";
  }
}

export interface CostEstimate {
  currency: "USD";
  amount: number;
  /** How the estimate was derived, shown to the administrator before approval. */
  basis: string;
}

// ------------------------------------------------------------------------ language models
export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface GenerateTextRequest {
  messages: ChatMessage[];
  maxOutputTokens?: number;
  temperature?: number;
  /** Structured output: the adapter must return JSON matching this JSON Schema. */
  jsonSchema?: Record<string, unknown>;
  /** How much the model may think, where the provider supports it. Defaults to "high". */
  effort?: "low" | "medium" | "high";
}

export interface GenerateTextResult {
  text: string;
  model: string;
  usage?: { inputTokens: number; outputTokens: number };
}

export interface LanguageModelProvider {
  readonly id: string;
  estimateCost(request: GenerateTextRequest): CostEstimate;
  generate(request: GenerateTextRequest, signal?: AbortSignal): Promise<GenerateTextResult>;
}

export interface EmbeddingProvider {
  readonly id: string;
  readonly dimensions: number;
  embed(texts: string[], signal?: AbortSignal): Promise<number[][]>;
}

// ------------------------------------------------------------------------ speech
export interface Voice {
  id: string;
  name: string;
  language: string;
  /** Synthetic stock voice. Cloning a real person's voice requires documented authorization. */
  synthetic: true;
}

export interface SynthesizeSpeechRequest {
  text: string;
  voiceId: string;
  language: string;
  speed?: number;
  /** Pronunciation overrides, e.g. { "Kabaka": "kah-BAH-kah" }. */
  lexicon?: Record<string, string>;
}

export interface SpeechProvider {
  readonly id: string;
  listVoices(): Promise<Voice[]>;
  estimateCost(request: SynthesizeSpeechRequest): CostEstimate;
  synthesize(
    request: SynthesizeSpeechRequest,
    signal?: AbortSignal,
  ): Promise<{ audio: Uint8Array; mimeType: string; durationMs: number }>;
}

// ------------------------------------------------------------------------ images
export interface GenerateImageRequest {
  prompt: string;
  negativePrompt?: string;
  width: number;
  height: number;
  variations?: number;
}

export interface ImageGenerationProvider {
  readonly id: string;
  estimateCost(request: GenerateImageRequest): CostEstimate;
  /** Output is ALWAYS stored and displayed as an AI-generated historical reconstruction. */
  generate(
    request: GenerateImageRequest,
    signal?: AbortSignal,
  ): Promise<Array<{ image: Uint8Array; mimeType: string }>>;
}

// ------------------------------------------------------------------------ storage
export interface StoredObject {
  key: string;
  size: number;
  contentType: string;
}

export interface StorageProvider {
  readonly id: "local" | "s3";
  put(key: string, body: Uint8Array, contentType: string): Promise<StoredObject>;
  get(key: string): Promise<Uint8Array | null>;
  /** Size in bytes, or null when the object does not exist. */
  size(key: string): Promise<number | null>;
  /** Bytes start..end (inclusive), for streaming large files (video) without loading them whole. */
  getRange(key: string, start: number, end: number): Promise<Uint8Array | null>;
  delete(key: string): Promise<void>;
  /** URL a browser can load (public path or time-limited signed URL). */
  url(key: string, expiresInSeconds?: number): Promise<string>;
}

// ------------------------------------------------------------------------ archive sources
export type LicenseKind =
  "public-domain" | "cc0" | "cc-by" | "cc-by-sa" | "other-free" | "rights-reserved" | "unknown";

export interface ArchivalMediaCandidate {
  sourceId: string;
  source: string;
  title: string;
  description?: string;
  date?: string;
  creator?: string;
  sourceUrl: string;
  mediaUrl: string;
  license: { kind: LicenseKind; name: string; url?: string };
  attribution: string;
  retrievedAt: string;
}

export interface ArchiveSourceProvider {
  readonly id: string;
  searchMedia(
    query: string,
    options?: { limit?: number },
    signal?: AbortSignal,
  ): Promise<ArchivalMediaCandidate[]>;
}

// ------------------------------------------------------------------------ video publishing
/** Metadata sent with an upload. Uploads always start private; release is a separate approval. */
export interface VideoUploadMetadata {
  title: string;
  description: string;
  tags: string[];
  categoryId: string;
  language: string;
  privacyStatus: "private";
  containsSyntheticMedia: boolean;
}

export interface OAuthTokens {
  accessToken: string;
  /** Only returned on the first consent (access_type=offline). */
  refreshToken: string | null;
  expiresAt: Date;
  scopes: string[];
}

export type VideoPrivacy = "private" | "unlisted" | "public";

/** What YouTube reports about a video. Every field comes from the API, never assumed. */
export interface PublishedVideoState {
  id: string;
  channelId: string;
  privacyStatus: VideoPrivacy;
  publishAt: string | null;
  uploadStatus: string;
  processingStatus: string | null;
  containsSyntheticMedia: boolean | null;
  failureReason: string | null;
  rejectionReason: string | null;
}

export type UploadProgress =
  | { done: false; uploadedBytes: number }
  | { done: true; video: { id: string; privacyStatus: VideoPrivacy } };

export interface VideoPublishingProvider {
  readonly id: "youtube";
  readonly scopes: readonly string[];
  authorizationUrl(state: string): string;
  exchangeCode(code: string): Promise<OAuthTokens>;
  refresh(refreshToken: string): Promise<OAuthTokens>;
  revoke(token: string): Promise<void>;
  myChannel(accessToken: string): Promise<{ id: string; title: string }>;
  startUpload(
    accessToken: string,
    metadata: VideoUploadMetadata,
    size: number,
    mimeType: string,
  ): Promise<{ sessionUri: string }>;
  /** How far an interrupted upload got, or the finished video. Null if the session expired. */
  uploadStatus(
    accessToken: string,
    sessionUri: string,
    size: number,
  ): Promise<UploadProgress | null>;
  uploadChunk(
    accessToken: string,
    sessionUri: string,
    chunk: Uint8Array,
    offset: number,
    size: number,
  ): Promise<UploadProgress>;
  getVideo(accessToken: string, videoId: string): Promise<PublishedVideoState | null>;
  setPrivacy(
    accessToken: string,
    videoId: string,
    change: { privacyStatus: VideoPrivacy; publishAt: string | null },
  ): Promise<PublishedVideoState>;
  setThumbnail(accessToken: string, videoId: string, jpeg: Uint8Array): Promise<void>;
  insertCaptions(
    accessToken: string,
    videoId: string,
    track: { language: string; name: string; body: Uint8Array },
  ): Promise<"inserted" | "exists">;
  addToPlaylist(accessToken: string, playlistId: string, videoId: string): Promise<void>;
}
