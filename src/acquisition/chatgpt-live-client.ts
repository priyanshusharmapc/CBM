import {
  recordOperationalActivity,
} from "../logging/operational-activity.js";
import {
  assertCentralSchedulerAdmission,
  type CentralRequestScheduler,
  type LiveChatGptRemoteRequestPermission,
  type RemoteRequestExecutionContext,
  type RemoteRequestKind,
  type RemoteRequestResumeContext,
} from "../scheduler/request-scheduler.js";
import {
  normalizeProviderConversationRecord,
} from "../ingest/official-export.js";
import {
  assertAcceptableRawConversationBytes,
  RawNormalizedBaselineError,
} from "../render/raw-normalized-baseline.js";
import type {
  SupportedArchiveScanScope,
} from "../domain/archive-inventory.js";
import type {
  CanonicalIngestionCandidate,
} from "../ingest/canonical-candidate.js";
import {
  PaginationProgressTracker,
  type PaginationProof,
} from "../ingest/pagination-progress.js";
import type {
  LocalProcessingPool,
} from "../workers/local-processing-pool.js";
import {
  DEFAULT_RETRY_POLICY,
  RetryCoordinator,
  type RetryPolicy,
} from "../scheduler/retry-policy.js";
import {
  SYSTEM_REQUEST_TIMING_PORT,
  type RequestTimingPort,
} from "../scheduler/request-timing.js";
import { sha256Text } from "../shared/sha256.js";

export const CHATGPT_LIVE_CLIENT_VERSION =
  "chatgpt-live-client-1" as const;

const DEFAULT_PAGE_SIZE = 50;
const DEFAULT_MAX_PAGES = 10_000;
const DEFAULT_MAX_JSON_BYTES = 256 * 1024 * 1024;

function remoteWorkId(label: string, value: string): string {
  return label + ":" + sha256Text(value).slice(0, 16);
}

type JsonRecord = Record<string, unknown>;

export interface ChatGptLiveSession {
  readonly authenticated: true;
  readonly accountId: string | null;
}

export interface ChatGptLiveConversationSummary {
  readonly id: string;
  readonly title: string;
  readonly updateTime: number | null;
  readonly createTime: number | null;
  readonly isArchived: boolean;
  readonly isStarred: boolean;
  readonly projectId: string | null;
  readonly raw: JsonRecord;
}

export interface ChatGptLiveProjectFileSummary {
  readonly id: string;
  readonly name: string;
  readonly mimeType: string | null;
  readonly byteSize: number | null;
}

export interface ChatGptLiveProjectSummary {
  readonly id: string;
  readonly name: string;
  /** BUG-R9-01: the project's custom instructions, when the provider exposes them. */
  readonly instructions?: string | null;
  readonly files?:
    readonly ChatGptLiveProjectFileSummary[];
  readonly raw: JsonRecord;
}

export interface ChatGptLiveInventory {
  readonly general:
    readonly ChatGptLiveConversationSummary[];
  readonly archived:
    readonly ChatGptLiveConversationSummary[];
  readonly starred:
    readonly ChatGptLiveConversationSummary[];
  readonly projects:
    readonly ChatGptLiveProjectSummary[];
  readonly projectConversations:
    ReadonlyMap<string, readonly ChatGptLiveConversationSummary[]>;
  readonly paginationProofs:
    readonly PaginationProof[];
}

export interface ChatGptLiveClientOptions {
  readonly scheduler: CentralRequestScheduler;
  readonly permission: LiveChatGptRemoteRequestPermission;
  readonly fetchImpl?: typeof fetch;
  readonly maxPages?: number;
  readonly pageSize?: number;
  readonly maxJsonBytes?: number;
  readonly localProcessingPool?:
    LocalProcessingPool;
  readonly retryPolicy?: RetryPolicy;
  readonly retryTiming?:
    RequestTimingPort;
  readonly resume?:
    RemoteRequestResumeContext;
  readonly signal?: AbortSignal | undefined;
}

export class ChatGptLiveClientError extends Error {
  readonly code:
    | "AUTH_REQUIRED"
    | "HTTP_ERROR"
    | "INVALID_JSON"
    | "INVALID_RESPONSE"
    | "PAGINATION_LIMIT"
    | "PAGINATION_CYCLE"
    | "IDENTITY_MISMATCH";
  readonly status: number;
  readonly retryAfter: string | null;
  readonly path: string;
  readonly rejectedBytes: Uint8Array | null;
  readonly rejectionReason: string | null;

  constructor(
    code: ChatGptLiveClientError["code"],
    message: string,
    input: {
      readonly status?: number;
      readonly retryAfter?: string | null;
      readonly path: string;
      readonly cause?: unknown;
      readonly rejectedBytes?: Uint8Array | null;
      readonly rejectionReason?: string | null;
    },
  ) {
    super(message, input.cause === undefined
      ? undefined
      : { cause: input.cause });
    this.name = "ChatGptLiveClientError";
    this.code = code;
    this.status = input.status ?? 0;
    this.retryAfter = input.retryAfter ?? null;
    this.path = input.path;
    this.rejectedBytes =
      input.rejectedBytes ?? null;
    this.rejectionReason =
      input.rejectionReason ?? null;
  }
}

const exactResponseBodies =
  new WeakMap<Response, Uint8Array>();
const originalDetailBytes =
  new WeakMap<object, Uint8Array>();

function rejectionWithBytes(
  error: unknown,
  bytes: Uint8Array | undefined,
  path: string,
): ChatGptLiveClientError {
  if (
    error instanceof ChatGptLiveClientError &&
    (error.rejectedBytes !== null ||
      bytes === undefined)
  ) {
    return error;
  }
  const reason =
    "conversation detail was rejected";
  return new ChatGptLiveClientError(
    "INVALID_RESPONSE",
    reason,
    {
      path,
      rejectedBytes: bytes ?? null,
      rejectionReason: reason,
    },
  );
}

function attachOriginalRawBytes(
  candidate: CanonicalIngestionCandidate,
  bytes: Uint8Array | undefined,
): CanonicalIngestionCandidate {
  if (bytes === undefined) {
    return candidate;
  }
  return Object.freeze({
    ...candidate,
    originalRawBytes: bytes,
  });
}

export function liveRejectionOf(
  failure: unknown,
): {
  readonly bytes: Uint8Array;
  readonly reasonCode: string;
  readonly reason: string;
} | null {
  if (
    !(failure instanceof ChatGptLiveClientError) ||
    failure.rejectedBytes === null
  ) {
    return null;
  }
  return Object.freeze({
    bytes: failure.rejectedBytes,
    reasonCode: failure.code,
    reason:
      failure.rejectionReason ??
      failure.message,
  });
}

function isRecord(
  value: unknown,
): value is JsonRecord {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function optionalString(
  value: unknown,
): string | null {
  return typeof value === "string" &&
    value.trim().length > 0
    ? value
    : null;
}

function mediaTypeOf(
  contentType: string,
): string {
  const separator =
    contentType.indexOf(";");
  const raw =
    separator >= 0
      ? contentType.slice(0, separator)
      : contentType;
  return raw.trim().toLowerCase();
}

function isJsonEnvelopeMediaType(
  contentType: string,
): boolean {
  const mediaType =
    mediaTypeOf(contentType);
  return (
    mediaType === "application/json" ||
    mediaType.endsWith("+json")
  );
}

function dedicatedDownloadUrl(
  bytes: Uint8Array,
): string | null {
  let text: string;
  try {
    text = new TextDecoder(
      "utf-8",
      { fatal: true },
    ).decode(bytes);
  } catch {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) {
    return null;
  }
  const keys = Object.keys(parsed);
  if (keys.length === 1 && keys[0] === "download_url") {
    return optionalString(parsed.download_url);
  }
  const descriptorKeys = new Set([
    "status", "download_url", "metadata", "file_name", "creation_time",
    "no_auth_user_upload", "mime_type", "file_size_bytes",
  ]);
  // ChatGPT's control response is an envelope, not the user's file. Accept
  // only the observed descriptor fields and require its explicit success.
  if (parsed.status !== "success" || keys.some((key) => !descriptorKeys.has(key))) {
    return null;
  }
  return optionalString(
    parsed.download_url,
  );
}

function nestedGizmoId(
  value: unknown,
): string | null {
  if (typeof value === "string") {
    return optionalString(value);
  }
  if (!isRecord(value)) {
    return null;
  }
  const nested = isRecord(value.gizmo)
    ? nestedGizmoId(value.gizmo)
    : null;
  return (
    nested ??
    optionalString(value.project_id) ??
    optionalString(value.gizmo_id) ??
    optionalString(value.id)
  );
}

function embeddedProjectId(
  value: JsonRecord,
): string | null {
  const direct =
    optionalString(value.project_id) ??
    optionalString(value.gizmo_id);
  if (direct !== null) {
    return direct;
  }
  if (
    value.gizmo === undefined ||
    value.gizmo === null
  ) {
    return null;
  }
  return nestedGizmoId(value.gizmo);
}

function explicitProjectDisplayName(
  value: unknown,
): string | null {
  if (!isRecord(value)) {
    return null;
  }
  const wrapper = isRecord(value.gizmo)
    ? value.gizmo
    : value;
  const gizmo = isRecord(wrapper.gizmo)
    ? wrapper.gizmo
    : wrapper;
  const display = isRecord(gizmo.display)
    ? gizmo.display
    : {};
  return (
    optionalString(gizmo.name) ??
    optionalString(gizmo.title) ??
    optionalString(display.name) ??
    optionalString(wrapper.name) ??
    optionalString(value.name)
  );
}

function providerPageCursor(
  value: unknown,
):
  | { readonly kind: "terminal" }
  | {
      readonly kind: "next";
      readonly cursor: string;
    }
  | { readonly kind: "malformed" } {
  if (
    value === null ||
    value === undefined
  ) {
    return { kind: "terminal" };
  }
  if (
    typeof value === "string" &&
    value.length > 0
  ) {
    return {
      kind: "next",
      cursor: value,
    };
  }
  return { kind: "malformed" };
}

function optionalNumber(
  value: unknown,
): number | null {
  return typeof value === "number" &&
    Number.isFinite(value)
    ? value
    : null;
}

/**
 * Provider conversation list items carry create_time/update_time either as
 * epoch seconds (number), numeric strings, or ISO-8601 strings depending on
 * the endpoint. Normalize all of them to epoch seconds so downstream date
 * metadata is not silently dropped (DS-3 "date unavailable").
 */
export function optionalProviderTimestamp(
  value: unknown,
): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return null;
  }
  if (/^-?\d+(\.\d+)?$/u.test(trimmed)) {
    const numeric = Number(trimmed);
    return Number.isFinite(numeric) ? numeric : null;
  }
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? parsed / 1000 : null;
}

function optionalBoolean(
  value: unknown,
): boolean {
  return value === true;
}

function requireId(
  value: unknown,
  label: string,
  path: string,
): string {
  const id = optionalString(value);
  if (id === null) {
    throw new ChatGptLiveClientError(
      "INVALID_RESPONSE",
      label + " is missing",
      { path },
    );
  }
  return id;
}

function conversationSummary(
  value: unknown,
  projectId: string | null,
  path: string,
  endpointMembership: {
    readonly archived?: boolean;
    readonly starred?: boolean;
  } = {},
): ChatGptLiveConversationSummary {
  if (!isRecord(value)) {
    throw new ChatGptLiveClientError(
      "INVALID_RESPONSE",
      "conversation list item is not an object",
      { path },
    );
  }
  const id = requireId(
    value.id ?? value.conversation_id,
    "conversation id",
    path,
  );
  return Object.freeze({
    id,
    title:
      optionalString(value.title) ??
      "Untitled Conversation",
    updateTime:
      optionalProviderTimestamp(value.update_time),
    createTime:
      optionalProviderTimestamp(value.create_time),
    isArchived:
      endpointMembership.archived === true ||
      optionalBoolean(value.is_archived),
    isStarred:
      endpointMembership.starred === true ||
      optionalBoolean(value.is_starred),
    projectId:
      embeddedProjectId(value) ??
      projectId,
    raw: value,
  });
}

function projectFileSummary(
  value: unknown,
): ChatGptLiveProjectFileSummary | null {
  if (!isRecord(value)) {
    return null;
  }
  const id =
    optionalString(value.file_id) ??
    optionalString(value.id);
  if (id === null) {
    return null;
  }
  return Object.freeze({
    id,
    name:
      optionalString(value.name) ??
      optionalString(value.filename) ??
      id,
    mimeType:
      optionalString(value.mime_type) ??
      optionalString(value.type),
    byteSize:
      optionalNumber(value.size) ??
      optionalNumber(value.byte_size),
  });
}

function projectSummary(
  value: unknown,
  path: string,
): ChatGptLiveProjectSummary | null {
  if (!isRecord(value)) {
    return null;
  }
  const wrapper = isRecord(value.gizmo)
    ? value.gizmo
    : value;
  const gizmo = isRecord(wrapper.gizmo)
    ? wrapper.gizmo
    : wrapper;
  const id =
    optionalString(gizmo.id) ??
    optionalString(gizmo.gizmo_id) ??
    optionalString(wrapper.id) ??
    optionalString(value.id);
  if (id === null) {
    return null;
  }
  const display = isRecord(gizmo.display)
    ? gizmo.display
    : {};
  const name =
    optionalString(gizmo.name) ??
    optionalString(gizmo.title) ??
    optionalString(display.name) ??
    optionalString(wrapper.name) ??
    optionalString(value.name) ??
    id;
  const rawFiles =
    Array.isArray(wrapper.files)
      ? wrapper.files
      : Array.isArray(gizmo.files)
        ? gizmo.files
        : [];
  const files = Object.freeze(
    rawFiles
      .map(projectFileSummary)
      .filter(
        (
          file,
        ): file is ChatGptLiveProjectFileSummary =>
          file !== null,
      ),
  );
  const instructions =
    optionalString(gizmo.instructions) ??
    optionalString(wrapper.instructions);
  return Object.freeze({
    id,
    name,
    files,
    instructions:
      instructions === null ||
      instructions.trim().length === 0
        ? null
        : instructions,
    raw: value,
  });
}

function dedupeConversations(
  values:
    readonly ChatGptLiveConversationSummary[],
): readonly ChatGptLiveConversationSummary[] {
  const map =
    new Map<string, ChatGptLiveConversationSummary>();
  for (const value of values) {
    map.set(value.id, value);
  }
  return Object.freeze(
    Array.from(map.values()),
  );
}

function dedupeProjects(
  values: readonly ChatGptLiveProjectSummary[],
): readonly ChatGptLiveProjectSummary[] {
  const map =
    new Map<string, ChatGptLiveProjectSummary>();
  for (const value of values) {
    map.set(value.id, value);
  }
  return Object.freeze(
    Array.from(map.values()),
  );
}

function base64UrlDecode(
  value: string,
): string | null {
  try {
    const normalized =
      value.replaceAll("-", "+")
        .replaceAll("_", "/");
    const padded =
      normalized +
      "=".repeat(
        (4 - (normalized.length % 4)) % 4,
      );
    return globalThis.atob(padded);
  } catch {
    return null;
  }
}

function accountIdFromToken(
  token: string,
): string | null {
  const parts = token.split(".");
  if (parts.length < 2) {
    return null;
  }
  const decoded = base64UrlDecode(parts[1] ?? "");
  if (decoded === null) {
    return null;
  }
  try {
    const payload = JSON.parse(decoded) as unknown;
    if (!isRecord(payload)) {
      return null;
    }
    const auth = isRecord(payload["https://api.openai.com/auth"])
      ? payload["https://api.openai.com/auth"]
      : {};
    return (
      optionalString(auth.chatgpt_account_id) ??
      optionalString(auth.account_id) ??
      optionalString(payload.chatgpt_account_id) ??
      optionalString(payload.account_id)
    );
  } catch {
    return null;
  }
}

function safeEndpointShape(
  raw: string,
): string {
  let path = raw;
  let query = "";
  try {
    const url = raw.startsWith("/")
      ? new URL(raw, "https://chatgpt.com")
      : new URL(raw);
    const sameChatGpt =
      url.hostname === "chatgpt.com" ||
      url.hostname.endsWith(".chatgpt.com");
    path = sameChatGpt
      ? url.pathname
      : "/external-resource";
    query = url.search;
  } catch {
    const index = raw.indexOf("?");
    path =
      index >= 0
        ? raw.slice(0, index)
        : raw;
    query =
      index >= 0
        ? raw.slice(index)
        : "";
  }

  const shapedPath = path
    .replace(
      /[0-9a-f]{8}-[0-9a-f-]{27,}/gi,
      ":id",
    )
    .replace(
      /\/[A-Za-z0-9_-]{20,}(?=\/|$)/g,
      "/:id",
    );
  const keys = Array.from(
    new URLSearchParams(
      query.startsWith("?")
        ? query.slice(1)
        : query,
    ).keys(),
  ).sort();
  return keys.length === 0
    ? shapedPath
    : shapedPath +
        "?" +
        keys
          .map((key) =>
            encodeURIComponent(key),
          )
          .join("&");
}

function projectItems(
  response: JsonRecord,
): readonly unknown[] | null {
  const candidates = [
    response.items,
    response.gizmos,
    response.data,
  ];
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      return candidate;
    }
  }
  return null;
}

class ScheduledProviderResponseError extends Error {
  readonly response: Response;

  constructor(response: Response) {
    super(
      "provider response returned HTTP " +
        String(response.status),
    );
    this.name = "ScheduledProviderResponseError";
    this.response = response;
  }
}

async function readBoundedResponseBytes(
  response: Response,
  maxBytes: number,
  signal: AbortSignal,
): Promise<Uint8Array> {
  const declaredLength = Number(
    response.headers.get("content-length") ?? "0",
  );
  if (
    Number.isFinite(declaredLength) &&
    declaredLength > maxBytes
  ) {
    throw new ChatGptLiveClientError(
      "INVALID_RESPONSE",
      "response exceeds configured byte limit",
      {
        path: response.url || "/provider-response",
        status: response.status,
      },
    );
  }

  if (response.body === null) {
    return new Uint8Array();
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  const abortError = () =>
    signal.reason instanceof Error
      ? signal.reason
      : new DOMException("request aborted", "AbortError");

  try {
    while (true) {
      if (signal.aborted) {
        await reader.cancel(signal.reason).catch(() => undefined);
        throw abortError();
      }

      const read = reader.read();
      const result = await new Promise<ReadableStreamReadResult<Uint8Array>>(
        (resolve, reject) => {
          const onAbort = () => {
            reader.cancel(signal.reason).catch(() => undefined);
            reject(abortError());
          };
          signal.addEventListener("abort", onAbort, { once: true });
          read.then(resolve, reject).finally(() => {
            signal.removeEventListener("abort", onAbort);
          });
        },
      );

      if (result.done) {
        break;
      }
      const chunk = result.value;
      total += chunk.byteLength;
      if (total > maxBytes) {
        await reader.cancel("response byte limit exceeded").catch(
          () => undefined,
        );
        throw new ChatGptLiveClientError(
          "INVALID_RESPONSE",
          "response exceeds configured byte limit",
          {
            path: response.url || "/provider-response",
            status: response.status,
          },
        );
      }
      chunks.push(chunk);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

function bufferedResponse(
  response: Response,
  bytes: Uint8Array,
): Response {
  const body =
    bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset +
        bytes.byteLength,
    ) as ArrayBuffer;
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: new Headers(response.headers),
  });
}

export class ChatGptLiveClient {
  readonly version =
    CHATGPT_LIVE_CLIENT_VERSION;
  readonly #scheduler: CentralRequestScheduler;
  readonly #permission:
    LiveChatGptRemoteRequestPermission;
  readonly #fetch: typeof fetch;
  readonly #maxPages: number;
  /** BUG-R9-01: project display names seen by listProjects, by project id. */
  readonly #projectNames =
    new Map<string, string>();
  readonly #pageSize: number;
  readonly #maxJsonBytes: number;
  readonly #localProcessingPool:
    LocalProcessingPool | null;
  readonly #retryCoordinator:
    RetryCoordinator;
  readonly #resume:
    RemoteRequestResumeContext | null;
  readonly #signal:
    AbortSignal | undefined;
  #token: string | null = null;
  #accountId: string | null = null;
  #lastHttpStatus: number | null = null;
  #retryNotBeforeMs: number | null = null;
  #sessionPromise:
    Promise<ChatGptLiveSession> | null = null;
  #sequence = 0;

  constructor(
    options: ChatGptLiveClientOptions,
  ) {
    this.#scheduler = options.scheduler;
    this.#permission = options.permission;
    this.#fetch =
      options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.#maxPages =
      options.maxPages ?? DEFAULT_MAX_PAGES;
    this.#pageSize =
      options.pageSize ?? DEFAULT_PAGE_SIZE;
    this.#maxJsonBytes =
      options.maxJsonBytes ?? DEFAULT_MAX_JSON_BYTES;
    this.#localProcessingPool =
      options.localProcessingPool ??
      null;
    this.#retryCoordinator =
      new RetryCoordinator(
        options.retryPolicy ??
          DEFAULT_RETRY_POLICY,
        options.retryTiming ??
          SYSTEM_REQUEST_TIMING_PORT,
      );
    this.#resume =
      options.resume ??
      null;
    this.#signal =
      options.signal;

    if (
      !Number.isSafeInteger(this.#maxPages) ||
      this.#maxPages < 1 ||
      !Number.isSafeInteger(this.#pageSize) ||
      this.#pageSize < 1 ||
      !Number.isSafeInteger(this.#maxJsonBytes) ||
      this.#maxJsonBytes < 1
    ) {
      throw new TypeError(
        "live client limits must be positive safe integers",
      );
    }
  }

  #cancellationError(): Error {
    const reason =
      this.#signal?.reason;
    if (reason instanceof Error) {
      return reason;
    }
    const error = new Error(
      typeof reason === "string" &&
        reason.trim().length > 0
        ? reason
        : "live client cancelled",
    );
    error.name = "AbortError";
    return error;
  }

  #rejectIfCancelled(
    tracker: PaginationProgressTracker,
    proofSink?: PaginationProof[],
  ): void {
    if (this.#signal?.aborted !== true) {
      return;
    }
    proofSink?.push(
      tracker.abort(
        "client signal aborted before the page was accepted",
      ),
    );
    throw this.#cancellationError();
  }

  #paginationLimits(): {
    readonly maxPages: number;
    readonly maxBytes: number;
  } {
    const candidate =
      this.#maxPages *
      this.#maxJsonBytes;
    return Object.freeze({
      maxPages:
        this.#maxPages,
      maxBytes:
        Number.isSafeInteger(candidate)
          ? candidate
          : Number.MAX_SAFE_INTEGER,
    });
  }

  #requestId(
    kind: RemoteRequestKind,
  ): string {
    this.#sequence += 1;
    const attemptNamespace =
      this.#resume === null
        ? ""
        : ":resume:" +
          this.#resume.authorization
            .interactionId;
    return (
      this.#permission.runId +
      attemptNamespace +
      ":" +
      kind +
      ":" +
      String(this.#sequence)
    );
  }

  async #scheduledFetch(
    path: string,
    input: RequestInit,
    kind: RemoteRequestKind,
    maxResponseBytes = this.#maxJsonBytes,
  ): Promise<Response> {
    const requestId =
      this.#requestId(kind);
    const endpoint =
      safeEndpointShape(path);
    const method =
      (input.method ?? "GET").toUpperCase();
    recordOperationalActivity({
      category: "api",
      eventType: "api.request-created",
      message:
        "Provider request created.",
      data: Object.freeze({
        requestId,
        kind,
        method,
        endpoint,
      }),
    });
    const handle =
      this.#scheduler.submit({
        requestId,
        kind,
        permission:
          this.#permission,
        ...(this.#resume === null
          ? {}
          : {
              resume:
                this.#resume,
            }),
        execute: async (
          context:
            RemoteRequestExecutionContext,
        ) => {
          assertCentralSchedulerAdmission(
            context,
          );
          recordOperationalActivity({
            category: "api",
            eventType: "api.request-started",
            message:
              "Provider request admitted and started.",
            data: Object.freeze({
              requestId,
              kind,
              method,
              endpoint,
              admissionId:
                context.admissionId,
              admissionSequence:
                context.admissionSequence,
              phase: context.phase,
              timeoutMs:
                context.timeoutMs,
              pacingDelayMs:
                context.pacingDelayMs,
              jitterMs:
                context.jitterMs,
              adaptiveSlowdownMs:
                context.adaptiveSlowdownMs,
            }),
          });
          const headers =
            new Headers(input.headers);
          const startedAt =
            Date.now();
          try {
            const response =
              await this.#fetch(path, {
                ...input,
                headers,
                signal: context.signal,
              });
            this.#rememberTransport(response);
            recordOperationalActivity({
              category: "api",
              eventType: "api.response-received",
              severity:
                response.ok
                  ? "info"
                  : response.status >= 500
                    ? "error"
                    : "warn",
              message:
                "Provider response received.",
              data: Object.freeze({
                requestId,
                kind,
                method,
                endpoint,
                status:
                  response.status,
                ok: response.ok,
                durationMs:
                  Math.max(
                    0,
                    Date.now() -
                      startedAt,
                  ),
                retryAfter:
                  response.headers.get(
                    "retry-after",
                  ),
                contentType:
                  response.headers.get(
                    "content-type",
                  ),
                contentLength:
                  response.headers.get(
                    "content-length",
                  ),
              }),
            });
            const bytes =
              await readBoundedResponseBytes(
                response,
                maxResponseBytes,
                context.signal,
              );
            if (
              context.signal.aborted ||
              this.#signal?.aborted === true
            ) {
              throw this.#cancellationError();
            }
            const buffered =
              bufferedResponse(
                response,
                bytes,
              );
            if (!buffered.ok) {
              throw new ScheduledProviderResponseError(
                buffered,
              );
            }
            if (
              kind ===
              "conversation-detail"
            ) {
              exactResponseBodies.set(
                buffered,
                bytes,
              );
            }
            return buffered;
          } catch (error) {
            recordOperationalActivity({
              category: "api",
              eventType: "api.request-threw",
              severity: "error",
              message:
                "Provider request threw before a response was returned.",
              data: Object.freeze({
                requestId,
                kind,
                method,
                endpoint,
                durationMs:
                  Math.max(
                    0,
                    Date.now() -
                      startedAt,
                  ),
                errorName:
                  error instanceof Error
                    ? error.name
                    : "UnknownError",
                errorMessage:
                  error instanceof Error
                    ? error.message
                    : String(error),
              }),
            });
            throw error;
          }
        },
      },
      this.#signal === undefined
        ? {}
        : {
            signal: this.#signal,
          },
      );
    try {
      const response =
        await handle.result;
      if (this.#signal?.aborted === true) {
        throw this.#cancellationError();
      }
      return response;
    } catch (error) {
      if (
        error instanceof
          ScheduledProviderResponseError &&
        this.#signal?.aborted !== true
      ) {
        return error.response;
      }
      throw error;
    }
  }

  async #readJsonWithByteCount(
    response: Response,
    path: string,
  ): Promise<{
    readonly value: unknown;
    readonly byteCount: number;
  }> {
    const declaredLength =
      Number(
        response.headers.get(
          "content-length",
        ) ?? "0",
      );
    if (
      Number.isFinite(declaredLength) &&
      declaredLength >
        this.#maxJsonBytes
    ) {
      throw new ChatGptLiveClientError(
        "INVALID_RESPONSE",
        "response exceeds configured JSON byte limit",
        {
          path,
          status: response.status,
        },
      );
    }
    let text: string;
    try {
      text = await response.text();
    } catch (cause) {
      throw new ChatGptLiveClientError(
        "INVALID_JSON",
        "response body could not be read",
        {
          path,
          status: response.status,
          cause,
        },
      );
    }
    const byteCount =
      new TextEncoder()
        .encode(text).byteLength;
    recordOperationalActivity({
      category: "api",
      eventType: "api.response-body-read",
      message:
        "Provider response body was read.",
      data: Object.freeze({
        endpoint:
          safeEndpointShape(path),
        status:
          response.status,
        byteSize:
          byteCount,
      }),
    });
    if (
      byteCount >
      this.#maxJsonBytes
    ) {
      throw new ChatGptLiveClientError(
        "INVALID_RESPONSE",
        "response exceeds configured JSON byte limit",
        {
          path,
          status: response.status,
        },
      );
    }
    try {
      const parsed =
        JSON.parse(text);
      recordOperationalActivity({
        category: "api",
        eventType: "api.response-json-parsed",
        message:
          "Provider JSON response parsed.",
        data: Object.freeze({
          endpoint:
            safeEndpointShape(path),
          status:
            response.status,
          byteSize:
            byteCount,
        }),
      });
      return Object.freeze({
        value: parsed,
        byteCount,
      });
    } catch {
      throw new ChatGptLiveClientError(
        "INVALID_JSON",
        "response is not valid JSON",
        {
          path,
          status: response.status,
        },
      );
    }
  }

  async #readJson(
    response: Response,
    path: string,
  ): Promise<unknown> {
    return (
      await this.#readJsonWithByteCount(
        response,
        path,
      )
    ).value;
  }

  async #loadSession():
    Promise<ChatGptLiveSession> {
    const path = "/api/auth/session";
    const response =
      await this.#scheduledFetch(
        path,
        {
          method: "GET",
          credentials: "include",
          cache: "no-store",
          headers: {
            Accept:
              "application/json",
          },
        },
        "other-provider-read",
      );
    if (!response.ok) {
      throw new ChatGptLiveClientError(
        response.status === 401
          ? "AUTH_REQUIRED"
          : "HTTP_ERROR",
        "ChatGPT session request failed with HTTP " +
          String(response.status),
        {
          path,
          status: response.status,
          retryAfter:
            response.headers.get(
              "retry-after",
            ),
        },
      );
    }
    const parsed =
      await this.#readJson(
        response,
        path,
      );
    if (!isRecord(parsed)) {
      throw new ChatGptLiveClientError(
        "INVALID_RESPONSE",
        "ChatGPT session response is not an object",
        { path },
      );
    }
    const token =
      optionalString(parsed.accessToken);
    if (token === null) {
      throw new ChatGptLiveClientError(
        "AUTH_REQUIRED",
        "signed-in ChatGPT session did not expose an access token",
        { path },
      );
    }
    this.#token = token;
    this.#accountId =
      accountIdFromToken(token);
    return Object.freeze({
      authenticated: true as const,
      accountId:
        this.#accountId,
    });
  }

  async #session(
    force = false,
  ): Promise<ChatGptLiveSession> {
    if (
      !force &&
      this.#token !== null
    ) {
      return Object.freeze({
        authenticated: true as const,
        accountId:
          this.#accountId,
      });
    }

    if (
      !force &&
      this.#sessionPromise !== null
    ) {
      recordOperationalActivity({
        category: "api",
        eventType:
          "auth.session-inflight-reused",
        severity: "debug",
        message:
          "Concurrent provider work reused the in-flight signed-in session request.",
      });
      return this.#sessionPromise;
    }

    const pending =
      this.#loadSession();
    if (force) {
      return pending;
    }

    this.#sessionPromise = pending;
    try {
      return await pending;
    } finally {
      if (
        this.#sessionPromise === pending
      ) {
        this.#sessionPromise = null;
      }
    }
  }
  async session():
    Promise<ChatGptLiveSession> {
    return this.#session(false);
  }

  transportLane(): {
    readonly lastHttpStatus: number | null;
    readonly retryCountdownMs: number | null;
  } {
    const nowMs = Date.now();
    const cooldownUntil =
      this.#retryCoordinator.globalCooldownUntilMs;
    const cooldownMs =
      cooldownUntil === null
        ? null
        : Math.max(0, cooldownUntil - nowMs);
    const headerMs =
      this.#retryNotBeforeMs === null
        ? null
        : Math.max(
            0,
            this.#retryNotBeforeMs - nowMs,
          );
    const retryCountdownMs =
      cooldownMs === null
        ? headerMs
        : headerMs === null
          ? cooldownMs
          : Math.max(cooldownMs, headerMs);
    return Object.freeze({
      lastHttpStatus: this.#lastHttpStatus,
      retryCountdownMs:
        retryCountdownMs === null ||
        retryCountdownMs === 0
          ? null
          : retryCountdownMs,
    });
  }

  #rememberTransport(response: Response): void {
    this.#lastHttpStatus = response.status;
    const retryAfter =
      response.headers.get("retry-after");
    if (retryAfter === null) {
      return;
    }
    const trimmed = retryAfter.trim();
    if (trimmed.length === 0) {
      return;
    }
    const seconds = Number(trimmed);
    const nowMs = Date.now();
    if (
      Number.isFinite(seconds) &&
      seconds >= 0
    ) {
      this.#retryNotBeforeMs =
        nowMs + seconds * 1000;
      return;
    }
    const parsed = Date.parse(trimmed);
    if (Number.isFinite(parsed)) {
      this.#retryNotBeforeMs = parsed;
    }
  }

  async #request(
    path: string,
    input: RequestInit,
    kind: RemoteRequestKind,
    inputHeaders:
      Readonly<Record<string, string>> = {},
    retryAuth = true,
    maxResponseBytes = this.#maxJsonBytes,
  ): Promise<Response> {
    await this.#session(false);
    const headers =
      new Headers(input.headers);
    for (
      const [key, value] of
        Object.entries(inputHeaders)
    ) {
      headers.set(key, value);
    }
    headers.set(
      "Accept",
      headers.get("Accept") ??
        "application/json",
    );
    headers.set(
      "Authorization",
      "Bearer " + this.#token,
    );
    if (
      this.#accountId !== null
    ) {
      headers.set(
        "chatgpt-account-id",
        this.#accountId,
      );
    }

    let response =
      await this.#scheduledFetch(
        path,
        {
          ...input,
          credentials: "include",
          cache: "no-store",
          headers,
        },
        kind,
        maxResponseBytes,
      );

    if (
      retryAuth &&
      (response.status === 401 ||
        response.status === 403)
    ) {
      const previousToken =
        this.#token;
      this.#token = null;
      this.#accountId = null;
      await this.#session(true);
      if (
        response.status === 401 ||
        this.#token !== previousToken
      ) {
        response =
          await this.#request(
            path,
            input,
            kind,
            inputHeaders,
            false,
            maxResponseBytes,
          );
      }
    }

    if (!response.ok) {
      throw new ChatGptLiveClientError(
        response.status === 401
          ? "AUTH_REQUIRED"
          : "HTTP_ERROR",
        "ChatGPT request failed with HTTP " +
          String(response.status),
        {
          path,
          status: response.status,
          retryAfter:
            response.headers.get(
              "retry-after",
            ),
        },
      );
    }
    return response;
  }

  async #retryRemote<T>(
    id: string,
    execute: () => Promise<T>,
  ): Promise<T> {
    const batch =
      await this.#retryCoordinator
        .runBatch([
          Object.freeze({
            id,
            execute,
          }),
        ],
        this.#signal === undefined
          ? {}
          : {
              signal: this.#signal,
            },
      );
    const result =
      batch.results[0];
    if (
      result?.state === "SUCCEEDED" &&
      result.value !== null
    ) {
      return result.value;
    }
    if (result?.lastFailure instanceof Error) {
      throw result.lastFailure;
    }
    if (result?.lastFailure !== null &&
        result?.lastFailure !== undefined) {
      throw new ChatGptLiveClientError(
        "HTTP_ERROR",
        result.lastFailure.message,
        {
          path: id,
          status:
            result.lastFailure.status,
          retryAfter:
            result.lastFailure.retryAfter,
        },
      );
    }
    throw new ChatGptLiveClientError(
      "HTTP_ERROR",
      "provider operation did not complete after bounded retries",
      { path: id },
    );
  }

  async #jsonWithByteCount(
    path: string,
    kind: RemoteRequestKind,
    headers:
      Readonly<Record<string, string>> = {},
  ): Promise<{
    readonly data: JsonRecord;
    readonly byteCount: number;
  }> {
    const load = async () => {
      const response =
        await this.#request(
          path,
          { method: "GET" },
          kind,
          headers,
        );
      const parsed =
        await this.#readJsonWithByteCount(
          response,
          path,
        );
      if (!isRecord(parsed.value)) {
        throw new ChatGptLiveClientError(
          "INVALID_RESPONSE",
          "ChatGPT JSON response is not an object",
          { path },
        );
      }
      return Object.freeze({
        data: parsed.value,
        byteCount:
          parsed.byteCount,
      });
    };

    if (
      kind === "inventory" ||
      kind === "conversation-page"
    ) {
      // Session establishment is a separate provider operation. Do not
      // reclassify its failures as listing/page failures and amplify them
      // through endpoint retry rounds.
      await this.#session(false);
      return this.#retryRemote(
        remoteWorkId("listing", path),
        load,
      );
    }
    return load();
  }

  async #readConversationDetail(
    path: string,
    conversationId: string,
    headers:
      Readonly<Record<string, string>> = {},
  ): Promise<JsonRecord> {
    const response =
      await this.#request(
        path,
        { method: "GET" },
        "conversation-detail",
        headers,
      );
    const bytes =
      exactResponseBodies.get(
        response,
      ) ??
      new Uint8Array(
        await response.arrayBuffer(),
      );
    exactResponseBodies.delete(
      response,
    );
    recordOperationalActivity({
      category: "api",
      eventType:
        "api.response-body-read",
      message:
        "Provider response body was read.",
      data: Object.freeze({
        endpoint:
          safeEndpointShape(path),
        status:
          response.status,
        byteSize:
          bytes.byteLength,
      }),
    });
    if (
      bytes.byteLength >
      this.#maxJsonBytes
    ) {
      throw new ChatGptLiveClientError(
        "INVALID_RESPONSE",
        "response exceeds configured JSON byte limit",
        {
          path,
          status:
            response.status,
        },
      );
    }
    try {
      const data =
        assertAcceptableRawConversationBytes(
          bytes,
          conversationId,
        );
      recordOperationalActivity({
        category: "api",
        eventType:
          "api.response-json-parsed",
        message:
          "Provider JSON response parsed.",
        data: Object.freeze({
          endpoint:
            safeEndpointShape(path),
          status:
            response.status,
          byteSize:
            bytes.byteLength,
        }),
      });
      originalDetailBytes.set(
        data,
        bytes,
      );
      return data;
    } catch (error) {
      if (
        error instanceof
        ChatGptLiveClientError
      ) {
        throw error;
      }
      const baselineError =
        error instanceof
        RawNormalizedBaselineError
          ? error
          : null;
      const code =
        baselineError?.code ===
        "IDENTITY_MISMATCH"
          ? "IDENTITY_MISMATCH"
          : baselineError?.code ===
              "INVALID_RAW_JSON"
            ? "INVALID_JSON"
            : "INVALID_RESPONSE";
      const reason =
        baselineError === null
          ? "conversation detail was rejected"
          : baselineError.message;
      throw new ChatGptLiveClientError(
        code,
        reason,
        {
          path,
          status:
            response.status,
          rejectedBytes: bytes,
          rejectionReason: reason,
        },
      );
    }
  }

  async listGeneralConversations(
    input: {
      readonly archived?: boolean;
      readonly starred?: boolean;
    } = {},
    proofSink?: PaginationProof[],
  ): Promise<
    readonly ChatGptLiveConversationSummary[]
  > {
    const archived =
      input.archived === true;
    const starred =
      input.starred === true;
    const combined:
      ChatGptLiveConversationSummary[] =
      [];
    const tracker =
      new PaginationProgressTracker(
        this.#paginationLimits(),
      );
    let offset = 0;
    let expectedTotal: number | null =
      null;

    for (
      let page = 1;
      page <= this.#maxPages;
      page += 1
    ) {
      const requestCursor =
        page === 1
          ? null
          : String(offset);
      const params =
        new URLSearchParams({
          offset: String(offset),
          limit:
            String(this.#pageSize),
          order: "updated",
          is_archived:
            String(archived),
          is_starred:
            String(starred),
        });
      const path =
        "/backend-api/conversations?" +
        params.toString();
      this.#rejectIfCancelled(
        tracker,
        proofSink,
      );
      const pageResult =
        await this.#jsonWithByteCount(
          path,
          "inventory",
        );
      this.#rejectIfCancelled(
        tracker,
        proofSink,
      );
      const data =
        pageResult.data;
      if (!Array.isArray(data.items)) {
        const proof =
          tracker.upstreamEndedWithoutTerminal(
            "general conversation pagination returned a malformed items collection",
          );
        proofSink?.push(proof);
        throw new ChatGptLiveClientError(
          "INVALID_RESPONSE",
          "general conversation pagination returned a malformed items collection",
          { path },
        );
      }
      const total =
        optionalNumber(data.total);
      if (
        total !== null &&
        total >= 0
      ) {
        expectedTotal =
          Math.max(
            expectedTotal ?? 0,
            total,
          );
      }
      const items =
        data.items;
      const previousUniqueCount =
        dedupeConversations(
          combined,
        ).length;
      for (const item of items) {
        combined.push(
          conversationSummary(
            item,
            null,
            path,
            {
              archived,
              starred,
            },
          ),
        );
      }
      const unique =
        dedupeConversations(
          combined,
        );
      const nextOffset =
        offset + items.length;
      if (
        items.length === 0 &&
        expectedTotal !== null &&
        unique.length <
          expectedTotal
      ) {
        const proof =
          tracker
            .upstreamEndedWithoutTerminal(
              "general conversation pagination ended before the provider-reported total was discovered",
            );
        proofSink?.push(proof);
        throw new ChatGptLiveClientError(
          "INVALID_RESPONSE",
          "general conversation pagination ended before the provider-reported total was discovered",
          { path },
        );
      }
      const terminal =
        (expectedTotal !== null &&
          unique.length >=
            expectedTotal) ||
        (expectedTotal === null &&
          items.length <
            this.#pageSize);
      const proof =
        tracker.observePage({
          requestCursor,
          nextCursor:
            terminal
              ? null
              : String(
                  nextOffset,
                ),
          itemCount:
            items.length,
          newItemCount:
            unique.length -
            previousUniqueCount,
          byteCount:
            pageResult.byteCount,
        });
      if (
        proof.state ===
        "INCOMPLETE"
      ) {
        proofSink?.push(proof);
        throw new ChatGptLiveClientError(
          proof.terminationReason ===
            "REPEATED_CURSOR"
            ? "PAGINATION_CYCLE"
            : "PAGINATION_LIMIT",
          "general conversation pagination did not prove source exhaustion: " +
            String(
              proof.terminationReason,
            ),
          { path },
        );
      }
      if (
        proof.state ===
        "COMPLETE"
      ) {
        proofSink?.push(proof);
        return unique;
      }
      offset =
        nextOffset;
    }

    const proof =
      tracker.state === "ACTIVE"
        ? tracker
            .upstreamEndedWithoutTerminal(
              "general conversation pagination loop ended without explicit termination",
            )
        : tracker.proof();
    proofSink?.push(proof);
    throw new ChatGptLiveClientError(
      "PAGINATION_LIMIT",
      "general conversation pagination exceeded safety limit",
      {
        path:
          "/backend-api/conversations",
      },
    );
  }

  async listProjects(
    proofSink?: PaginationProof[],
  ): Promise<
    readonly ChatGptLiveProjectSummary[]
  > {
    const projects:
      ChatGptLiveProjectSummary[] =
      [];
    const tracker =
      new PaginationProgressTracker(
        this.#paginationLimits(),
      );
    let cursor: string | null =
      null;

    for (
      let page = 1;
      page <= this.#maxPages;
      page += 1
    ) {
      const params =
        new URLSearchParams({
          owned_only: "false",
          conversations_per_gizmo:
            "0",
        });
      if (cursor !== null) {
        params.set(
          "cursor",
          cursor,
        );
      }
      const path =
        "/backend-api/gizmos/snorlax/sidebar?" +
        params.toString();
      this.#rejectIfCancelled(
        tracker,
        proofSink,
      );
      const pageResult =
        await this.#jsonWithByteCount(
          path,
          "inventory",
        );
      this.#rejectIfCancelled(
        tracker,
        proofSink,
      );
      const data =
        pageResult.data;
      const items =
        projectItems(data);
      if (items === null) {
        const proof =
          tracker.upstreamEndedWithoutTerminal(
            "project pagination returned a malformed project collection",
          );
        proofSink?.push(proof);
        throw new ChatGptLiveClientError(
          "INVALID_RESPONSE",
          "project pagination returned a malformed project collection",
          { path },
        );
      }
      const previousUniqueCount =
        dedupeProjects(
          projects,
        ).length;
      for (const item of items) {
        const parsed =
          projectSummary(
            item,
            path,
          );
        if (parsed !== null) {
          projects.push(parsed);
          const displayName =
            explicitProjectDisplayName(
              item,
            );
          if (displayName !== null) {
            this.#projectNames.set(
              parsed.id,
              displayName,
            );
          }
        }
      }
      const unique =
        dedupeProjects(
          projects,
        );
      const cursorResult =
        providerPageCursor(
          data.cursor,
        );
      if (cursorResult.kind === "malformed") {
        const proof =
          tracker.malformedPage(
            "provider cursor is not null or a non-empty string",
          );
        proofSink?.push(proof);
        throw new ChatGptLiveClientError(
          "INVALID_RESPONSE",
          "provider cursor is not null or a non-empty string",
          { path },
        );
      }
      const next =
        cursorResult.kind === "terminal"
          ? null
          : cursorResult.cursor;
      const proof =
        tracker.observePage({
          requestCursor:
            cursor,
          nextCursor:
            next,
          itemCount:
            items.length,
          newItemCount:
            unique.length -
            previousUniqueCount,
          byteCount:
            pageResult.byteCount,
        });
      if (
        proof.state ===
        "INCOMPLETE"
      ) {
        proofSink?.push(proof);
        throw new ChatGptLiveClientError(
          proof.terminationReason ===
            "REPEATED_CURSOR"
            ? "PAGINATION_CYCLE"
            : "PAGINATION_LIMIT",
          "project pagination did not prove source exhaustion: " +
            String(
              proof.terminationReason,
            ),
          { path },
        );
      }
      if (
        proof.state ===
        "COMPLETE"
      ) {
        proofSink?.push(proof);
        return unique;
      }
      cursor =
        next;
    }

    const proof =
      tracker.state === "ACTIVE"
        ? tracker
            .upstreamEndedWithoutTerminal(
              "project pagination loop ended without explicit termination",
            )
        : tracker.proof();
    proofSink?.push(proof);
    throw new ChatGptLiveClientError(
      "PAGINATION_LIMIT",
      "project pagination exceeded safety limit",
      {
        path:
          "/backend-api/gizmos/snorlax/sidebar",
      },
    );
  }

  async listProjectConversations(
    projectId: string,
    proofSink?: PaginationProof[],
  ): Promise<
    readonly ChatGptLiveConversationSummary[]
  > {
    if (projectId.trim().length === 0) {
      throw new TypeError(
        "projectId must be non-empty",
      );
    }
    const conversations:
      ChatGptLiveConversationSummary[] =
      [];
    const tracker =
      new PaginationProgressTracker(
        this.#paginationLimits(),
        "0",
      );
    let cursor: string | null = "0";

    for (
      let page = 1;
      page <= this.#maxPages;
      page += 1
    ) {
      const params =
        new URLSearchParams({
          cursor:
            cursor ?? "0",
          limit:
            String(this.#pageSize),
          owned_only: "false",
        });
      const path =
        "/backend-api/gizmos/" +
        encodeURIComponent(
          projectId,
        ) +
        "/conversations?" +
        params.toString();
      this.#rejectIfCancelled(
        tracker,
        proofSink,
      );
      const pageResult =
        await this.#jsonWithByteCount(
          path,
          "conversation-page",
          {
            "chatgpt-project-id":
              projectId,
          },
        );
      this.#rejectIfCancelled(
        tracker,
        proofSink,
      );
      const data =
        pageResult.data;
      if (!Array.isArray(data.items)) {
        const proof =
          tracker.upstreamEndedWithoutTerminal(
            "project conversation pagination returned a malformed items collection",
          );
        proofSink?.push(proof);
        throw new ChatGptLiveClientError(
          "INVALID_RESPONSE",
          "project conversation pagination returned a malformed items collection",
          { path },
        );
      }
      const items =
        data.items;
      const previousUniqueCount =
        dedupeConversations(
          conversations,
        ).length;
      for (const item of items) {
        conversations.push(
          conversationSummary(
            item,
            projectId,
            path,
          ),
        );
      }
      const unique =
        dedupeConversations(
          conversations,
        );
      const cursorResult =
        providerPageCursor(
          data.cursor,
        );
      if (cursorResult.kind === "malformed") {
        const proof =
          tracker.malformedPage(
            "provider cursor is not null or a non-empty string",
          );
        proofSink?.push(proof);
        throw new ChatGptLiveClientError(
          "INVALID_RESPONSE",
          "provider cursor is not null or a non-empty string",
          { path },
        );
      }
      const next =
        cursorResult.kind === "terminal"
          ? null
          : cursorResult.cursor;
      const proof =
        tracker.observePage({
          requestCursor:
            cursor,
          nextCursor:
            next,
          itemCount:
            items.length,
          newItemCount:
            unique.length -
            previousUniqueCount,
          byteCount:
            pageResult.byteCount,
        });
      if (
        proof.state ===
        "INCOMPLETE"
      ) {
        proofSink?.push(proof);
        throw new ChatGptLiveClientError(
          proof.terminationReason ===
            "REPEATED_CURSOR"
            ? "PAGINATION_CYCLE"
            : "PAGINATION_LIMIT",
          "project conversation pagination did not prove source exhaustion: " +
            String(
              proof.terminationReason,
            ),
          { path },
        );
      }
      if (
        proof.state ===
        "COMPLETE"
      ) {
        proofSink?.push(proof);
        return unique;
      }
      cursor =
        next;
    }

    const proof =
      tracker.state === "ACTIVE"
        ? tracker
            .upstreamEndedWithoutTerminal(
              "project conversation pagination loop ended without explicit termination",
            )
        : tracker.proof();
    proofSink?.push(proof);
    throw new ChatGptLiveClientError(
      "PAGINATION_LIMIT",
      "project conversation pagination exceeded safety limit",
      {
        path:
          "/backend-api/gizmos/" +
          encodeURIComponent(
            projectId,
          ) +
          "/conversations",
      },
    );
  }

  async inventory(
    scopes: readonly SupportedArchiveScanScope[] = [
      "general",
      "projects",
      "starred",
      "archived",
    ],
    onPhase?: (
      phase: string,
      discovered: number,
    ) => void,
  ): Promise<ChatGptLiveInventory> {
    const selected =
      new Set<SupportedArchiveScanScope>(
        scopes,
      );
    if (selected.size === 0) {
      throw new TypeError(
        "inventory scopes must contain at least one supported scope",
      );
    }

    const generalProofs:
      PaginationProof[] = [];
    const archivedProofs:
      PaginationProof[] = [];
    const starredProofs:
      PaginationProof[] = [];
    const projectProofs:
      PaginationProof[] = [];
    const projectConversationProofs:
      PaginationProof[] = [];
    // The scheduler already enforces provider concurrency = 1. Running
    // independent inventory scopes sequentially avoids leaving sibling
    // provider work queued or active after one scope fails.
    onPhase?.("preparing", 0);
    onPhase?.("listing General", 0);
    const general =
      selected.has("general")
        ? await this.listGeneralConversations(
            {},
            generalProofs,
          )
        : Object.freeze([]);
    onPhase?.(
      "listing Starred",
      general.length,
    );
    const starred =
      selected.has("starred")
        ? await this.listGeneralConversations(
            {
              starred: true,
            },
            starredProofs,
          )
        : Object.freeze([]);
    onPhase?.(
      "listing Archived",
      general.length + starred.length,
    );
    const archived =
      selected.has("archived")
        ? await this.listGeneralConversations(
            {
              archived: true,
            },
            archivedProofs,
          )
        : Object.freeze([]);
    const discoveredBeforeProjects =
      general.length +
      archived.length +
      starred.length;
    onPhase?.(
      "listing Projects",
      discoveredBeforeProjects,
    );
    const projects =
      selected.has("projects")
        ? await this.listProjects(
            projectProofs,
          )
        : Object.freeze([]);
    onPhase?.(
      "listing Project conversations",
      discoveredBeforeProjects + projects.length,
    );
    const projectConversations =
      new Map<
        string,
        readonly ChatGptLiveConversationSummary[]
      >();
    if (selected.has("projects")) {
      for (const project of projects) {
        projectConversations.set(
          project.id,
          await this
            .listProjectConversations(
              project.id,
              projectConversationProofs,
            ),
        );
      }
    }
    onPhase?.(
      "reconciling inventory",
      discoveredBeforeProjects +
        projects.length +
        Array.from(projectConversations.values()).reduce(
          (sum, rows) => sum + rows.length,
          0,
        ),
    );
    onPhase?.(
      "complete",
      discoveredBeforeProjects +
        projects.length +
        Array.from(projectConversations.values()).reduce(
          (sum, rows) => sum + rows.length,
          0,
        ),
    );
    return Object.freeze({
      general,
      archived,
      starred,
      projects,
      projectConversations,
      paginationProofs:
        Object.freeze([
          ...generalProofs,
          ...archivedProofs,
          ...starredProofs,
          ...projectProofs,
          ...projectConversationProofs,
        ]),
    });
  }

  async fetchConversation(
    conversationId: string,
    projectId: string | null = null,
  ): Promise<JsonRecord> {
    if (
      conversationId.trim().length === 0
    ) {
      throw new TypeError(
        "conversationId must be non-empty",
      );
    }
    const path =
      "/backend-api/conversation/" +
      encodeURIComponent(
        conversationId,
      );
    return this.#readConversationDetail(
      path,
      conversationId,
      projectId === null
        ? {}
        : {
            "chatgpt-project-id":
              projectId,
          },
    );
  }

  async fetchCandidate(
    conversationId: string,
    projectId: string | null = null,
  ): Promise<CanonicalIngestionCandidate> {
    recordOperationalActivity({
      category: "acquisition",
      eventType:
        "acquisition.conversation-started",
      message:
        "Conversation acquisition started.",
      data: Object.freeze({
        conversationId,
        projectId,
      }),
    });
    const detail =
      await this.fetchConversation(
        conversationId,
        projectId,
      );
    const originalRawBytes =
      originalDetailBytes.get(
        detail,
      );
    const callerProjectId =
      optionalString(projectId);
    const resolvedProjectId =
      callerProjectId ??
      embeddedProjectId(detail);
    if (
      resolvedProjectId !== null &&
      optionalString(detail.project_id) ===
        null
    ) {
      detail.project_id =
        resolvedProjectId;
    }
    // BUG-R9-01: the engine names the project folder from project_name; the
    // conversation detail never carries it, so the folder was the id.
    const knownProjectName =
      typeof detail.project_id === "string"
        ? this.#projectNames.get(
            detail.project_id,
          )
        : undefined;
    if (
      knownProjectName !== undefined &&
      detail.project_name === undefined
    ) {
      detail.project_name =
        knownProjectName;
    }
    const normalizeInput = {
      sourcePath:
        "conversation/" +
        conversationId,
      sourceRef:
        "chatgpt-web",
      sourceFormat:
        "chatgpt-live-web",
      producerType:
        "chatgpt-live-web",
      producerId:
        CHATGPT_LIVE_CLIENT_VERSION,
      unresolvedAssetSource:
        "provider-id" as const,
    };
    if (
      this.#localProcessingPool !==
      null
    ) {
      const handle =
        await this.#localProcessingPool
          .submitWhenAvailable({
            operation:
              "normalize-provider-record",
            workClass: "normalization",
            conversation: detail,
            input: normalizeInput,
          });
      let result:
        Awaited<typeof handle.result>;
      try {
        result =
          await handle.result;
      } catch (error) {
        throw rejectionWithBytes(
          error,
          originalRawBytes,
          "conversation/" +
            conversationId,
        );
      }
      if (
        result.operation !==
        "normalize-provider-record"
      ) {
        throw new Error(
          "local processing returned an unexpected normalization result",
        );
      }
      recordOperationalActivity({
        category: "processing",
        eventType:
          "processing.normalization-complete",
        message:
          "Provider conversation normalization completed in the bounded local-processing pool.",
        data: Object.freeze({
          conversationId,
          projectId,
          candidateId:
            String(
              result.candidate.identity.id,
            ),
          rawSha256:
            result.candidate.rawSha256,
        }),
      });
      return attachOriginalRawBytes(
        result.candidate,
        originalRawBytes,
      );
    }
    let candidate: CanonicalIngestionCandidate;
    try {
      candidate =
        normalizeProviderConversationRecord(
          detail,
          normalizeInput,
        );
    } catch (error) {
      throw rejectionWithBytes(
        error,
        originalRawBytes,
        "conversation/" +
          conversationId,
      );
    }
    recordOperationalActivity({
      category: "processing",
      eventType:
        "processing.normalization-complete",
      message:
        "Provider conversation normalization completed.",
      data: Object.freeze({
        conversationId,
        projectId,
        candidateId:
          String(
            candidate.identity.id,
          ),
        rawSha256:
          candidate.rawSha256,
      }),
    });
    return attachOriginalRawBytes(
      candidate,
      originalRawBytes,
    );
  }

  async downloadFile(
    input: {
      readonly fileId: string;
      readonly conversationId?: string | null;
      readonly projectId?: string | null;
      readonly maxBytes?: number;
    },
  ): Promise<Uint8Array> {
    const fileId =
      input.fileId.trim();
    if (fileId.length === 0) {
      throw new TypeError(
        "fileId must be non-empty",
      );
    }
    const candidates: string[] = [];
    if (
      input.conversationId !== null &&
      input.conversationId !== undefined
    ) {
      candidates.push(
        "/backend-api/files/download/" +
          encodeURIComponent(
            fileId,
          ) +
          "?conversation_id=" +
          encodeURIComponent(
            input.conversationId,
          ) +
          "&inline=false",
      );
    }
    if (
      input.projectId !== null &&
      input.projectId !== undefined
    ) {
      candidates.push(
        "/backend-api/files/download/" +
          encodeURIComponent(
            fileId,
          ) +
          "?gizmo_id=" +
          encodeURIComponent(
            input.projectId,
          ) +
          "&inline=false",
      );
    }
    candidates.push(
      "/backend-api/files/" +
        encodeURIComponent(fileId) +
        "/download",
    );

    // Establish the signed-in session once before file-endpoint retry
    // accounting so a session outage is not multiplied as a file failure.
    await this.#session(false);

    let lastError:
      ChatGptLiveClientError | null =
      null;
    for (const path of candidates) {
      try {
        const response =
          await this.#retryRemote(
            remoteWorkId("file-download", path),
            () =>
              this.#request(
                path,
                { method: "GET" },
                "attachment-file",
                input.projectId == null
                  ? {}
                  : {
                      "chatgpt-project-id":
                        input.projectId,
                    },
                true,
                input.maxBytes ??
                  Number.MAX_SAFE_INTEGER,
              ),
          );
        const contentType =
          response.headers.get(
            "content-type",
          ) ?? "";
        const fileBytes =
          new Uint8Array(
            await response.arrayBuffer(),
          );
        const envelopeUrl =
          isJsonEnvelopeMediaType(
            contentType,
          )
            ? dedicatedDownloadUrl(
                fileBytes,
              )
            : null;
        if (envelopeUrl !== null) {
          const url = envelopeUrl;
            // BUG-R8-05: ChatGPT returns same-origin /backend-api/estuary/content
            // URLs for project sources and some attachments. They need the
            // signed-in session (bearer + cookies); fetching them anonymously
            // returns 404 and the run fell through to a 403 fallback.
            const sameOriginPath =
              sameOriginBackendPath(url);
            if (sameOriginPath !== null) {
              const sessionResponse =
                await this.#retryRemote(
                  remoteWorkId("signed-file-same-origin", sameOriginPath),
                  () =>
                    this.#request(
                      sameOriginPath,
                      { method: "GET" },
                      "attachment-file",
                      input.projectId == null
                        ? {}
                        : {
                            "chatgpt-project-id":
                              input.projectId,
                          },
                      true,
                      input.maxBytes ??
                        Number.MAX_SAFE_INTEGER,
                    ),
                );
              return new Uint8Array(
                await sessionResponse
                  .arrayBuffer(),
              );
            }
            const signed =
              await this.#retryRemote(
                remoteWorkId("signed-file-remote", url),
                async () => {
                  const response =
                    await this.#scheduledFetch(
                      url,
                      {
                        method: "GET",
                        credentials:
                          "omit",
                      },
                      "attachment-file",
                      input.maxBytes ??
                        Number.MAX_SAFE_INTEGER,
                    );
                  if (!response.ok) {
                    throw new ChatGptLiveClientError(
                      "HTTP_ERROR",
                      "signed file download failed with HTTP " +
                        String(
                          response.status,
                        ),
                      {
                        path: url,
                        status:
                          response.status,
                        retryAfter:
                          response.headers.get(
                            "retry-after",
                          ),
                      },
                    );
                  }
                  return response;
                },
              );
            return new Uint8Array(
              await signed
                .arrayBuffer(),
            );
        }
        return fileBytes;
      } catch (error) {
        const failure =
          error instanceof
          ChatGptLiveClientError
            ? error
            : new ChatGptLiveClientError(
                "HTTP_ERROR",
                String(error),
                {
                  path,
                  cause: error,
                },
              );
        lastError = failure;
        if (
          ![400, 403, 404, 405]
            .includes(
              failure.status,
            )
        ) {
          throw failure;
        }
      }
    }
    throw (
      lastError ??
      new ChatGptLiveClientError(
        "HTTP_ERROR",
        "file download failed",
        {
          path:
            candidates.join(" | "),
        },
      )
    );
  }

  async downloadSandboxArtifact(
    input: {
      readonly conversationId: string;
      readonly messageId: string;
      readonly sandboxPath: string;
      readonly projectId?: string | null;
      readonly maxBytes?: number;
    },
  ): Promise<Uint8Array> {
    const cleanPath =
      input.sandboxPath
        .replace(
          /^sandbox:/i,
          "",
        )
        .trim();
    if (
      input.conversationId.trim().length === 0 ||
      input.messageId.trim().length === 0 ||
      cleanPath.length === 0
    ) {
      throw new TypeError(
        "sandbox artifact metadata is incomplete",
      );
    }
    const params =
      new URLSearchParams({
        message_id:
          input.messageId,
        sandbox_path:
          cleanPath,
      });
    const path =
      "/backend-api/conversation/" +
      encodeURIComponent(
        input.conversationId,
      ) +
      "/interpreter/download?" +
      params.toString();
    const response =
      await this.#request(
        path,
        { method: "GET" },
        "attachment-file",
        input.projectId == null
          ? {}
          : {
              "chatgpt-project-id":
                input.projectId,
            },
        true,
        input.maxBytes ??
          Number.MAX_SAFE_INTEGER,
      );
    return new Uint8Array(
      await response.arrayBuffer(),
    );
  }
}

const SAME_ORIGIN_CHATGPT_HOSTS: ReadonlySet<string> = new Set([
  "chatgpt.com",
  "chat.openai.com",
]);

/** Returns the path+query for a ChatGPT same-origin /backend-api/ URL, else null. */
export function sameOriginBackendPath(
  url: string,
): string | null {
  if (url.startsWith("/") && !url.startsWith("//")) {
    return url.startsWith("/backend-api/") ? url : null;
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const pageHost =
    typeof globalThis.location === "object" &&
    globalThis.location !== null
      ? globalThis.location.host
      : null;
  if (
    parsed.protocol !== "https:" ||
    !(SAME_ORIGIN_CHATGPT_HOSTS.has(parsed.hostname) || parsed.host === pageHost) ||
    !parsed.pathname.startsWith("/backend-api/")
  ) {
    return null;
  }
  return parsed.pathname + parsed.search;
}
