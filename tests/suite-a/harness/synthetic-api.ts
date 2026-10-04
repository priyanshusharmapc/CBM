export type SyntheticApiFault =
  | "connection-failure"
  | "slow-headers"
  | "slow-stream"
  | "stalled-body"
  | "malformed-json"
  | "truncated-json"
  | "wrong-conversation-id"
  | "repeated-cursor"
  | "inconsistent-total";

export type SyntheticApiResource =
  | "general-conversations"
  | "starred-conversations"
  | "archived-conversations"
  | "projects"
  | "project-conversations"
  | "conversation-detail"
  | "project-source"
  | "attachment";

export interface SyntheticApiRequest {
  readonly resource: SyntheticApiResource;
  readonly id?: string;
  readonly cursor?: string | null;
}

export interface SyntheticApiFixture {
  readonly status:
    | 200
    | 401
    | 403
    | 404
    | 408
    | 425
    | 429
    | 500
    | 502
    | 503
    | 504;
  readonly retryAfterSeconds?: number | null;
  readonly body?: unknown;
  readonly fault?: SyntheticApiFault | null;
  readonly logicalHeaderDelayMs?: number;
  readonly logicalBodyDelayMs?: number;
}

export interface SyntheticApiResponse {
  readonly requestNumber: number;
  readonly request: SyntheticApiRequest;
  readonly status: SyntheticApiFixture["status"];
  readonly headers: Readonly<Record<string, string>>;
  readonly bodyText: string;
  readonly fault: SyntheticApiFault | null;
  readonly logicalHeaderDelayMs: number;
  readonly logicalBodyDelayMs: number;
}

export class SyntheticApiConnectionError extends Error {
  constructor(message = "synthetic connection failure") {
    super(message);
    this.name = "SyntheticApiConnectionError";
  }
}

function stableJson(value: unknown): string {
  if (
    value === null ||
    typeof value === "boolean" ||
    typeof value === "number" ||
    typeof value === "string"
  ) {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableJson).join(",")}]`;
  }
  if (typeof value === "object") {
    const record = value as Readonly<Record<string, unknown>>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(String(value));
}

function responseBody(
  request: SyntheticApiRequest,
  fixture: SyntheticApiFixture,
): string {
  const base =
    fixture.body ??
    {
      resource: request.resource,
      id: request.id ?? null,
      cursor: request.cursor ?? null,
      items: [],
      nextCursor: null,
      total: 0,
    };
  let text = stableJson(base);

  switch (fixture.fault ?? null) {
    case "malformed-json":
      return "{ definitely-not-json";
    case "truncated-json":
      return text.length <= 2
        ? "{"
        : text.slice(0, Math.max(1, text.length - 2));
    case "wrong-conversation-id": {
      if (
        typeof base === "object" &&
        base !== null &&
        !Array.isArray(base)
      ) {
        return stableJson({
          ...(base as Readonly<Record<string, unknown>>),
          conversation_id: "wrong-conversation-id",
        });
      }
      return text;
    }
    case "repeated-cursor": {
      if (
        typeof base === "object" &&
        base !== null &&
        !Array.isArray(base)
      ) {
        return stableJson({
          ...(base as Readonly<Record<string, unknown>>),
          nextCursor: request.cursor ?? "repeat-cursor",
        });
      }
      return text;
    }
    case "inconsistent-total": {
      if (
        typeof base === "object" &&
        base !== null &&
        !Array.isArray(base)
      ) {
        return stableJson({
          ...(base as Readonly<Record<string, unknown>>),
          total: 1_000_000,
        });
      }
      return text;
    }
    case "connection-failure":
    case "slow-headers":
    case "slow-stream":
    case "stalled-body":
    case null:
      return text;
  }
}

export class SyntheticChatGptApi {
  readonly #fixtures: readonly SyntheticApiFixture[];
  #requestNumber = 0;
  readonly requests: SyntheticApiRequest[] = [];

  constructor(fixtures: readonly SyntheticApiFixture[]) {
    if (fixtures.length === 0) {
      throw new TypeError("synthetic API requires at least one fixture");
    }
    this.#fixtures = Object.freeze([...fixtures]);
  }

  reset(): void {
    this.#requestNumber = 0;
    this.requests.length = 0;
  }

  request(input: SyntheticApiRequest): SyntheticApiResponse {
    const fixture =
      this.#fixtures[
        Math.min(this.#requestNumber, this.#fixtures.length - 1)
      ]!;
    this.#requestNumber += 1;
    this.requests.push(Object.freeze({ ...input }));

    if (fixture.fault === "connection-failure") {
      throw new SyntheticApiConnectionError();
    }

    const headers: Record<string, string> = {
      "content-type": "application/json",
    };
    if (
      fixture.status === 429 &&
      fixture.retryAfterSeconds !== undefined &&
      fixture.retryAfterSeconds !== null
    ) {
      headers["retry-after"] =
        String(fixture.retryAfterSeconds);
    }

    return Object.freeze({
      requestNumber: this.#requestNumber,
      request: Object.freeze({ ...input }),
      status: fixture.status,
      headers: Object.freeze(headers),
      bodyText: responseBody(input, fixture),
      fault: fixture.fault ?? null,
      logicalHeaderDelayMs:
        fixture.logicalHeaderDelayMs ??
        (fixture.fault === "slow-headers" ? 15_000 : 0),
      logicalBodyDelayMs:
        fixture.logicalBodyDelayMs ??
        (fixture.fault === "slow-stream" ||
        fixture.fault === "stalled-body"
          ? 30_000
          : 0),
    });
  }
}

export const SUITE_A_HTTP_FAULT_FIXTURES =
  Object.freeze([
    { status: 401 as const },
    { status: 403 as const },
    { status: 404 as const },
    { status: 408 as const },
    { status: 425 as const },
    {
      status: 429 as const,
      retryAfterSeconds: 17,
    },
    {
      status: 429 as const,
      retryAfterSeconds: null,
    },
    { status: 500 as const },
    { status: 502 as const },
    { status: 503 as const },
    { status: 504 as const },
  ]);

export const SUITE_A_NON_HTTP_FAULTS =
  Object.freeze([
    "connection-failure",
    "slow-headers",
    "slow-stream",
    "stalled-body",
    "malformed-json",
    "truncated-json",
    "wrong-conversation-id",
    "repeated-cursor",
    "inconsistent-total",
  ] satisfies readonly SyntheticApiFault[]);
