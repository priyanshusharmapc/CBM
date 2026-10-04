import type {
  ForensicJsonObject,
  ForensicLoggerHealth,
  ForensicLossCounters,
} from "./forensic-logger.js";
import {
  PRIVACY_REDACTION_VERSION,
  pseudonymizeIdentifier,
  sanitizeStrictDiagnosticJson,
  sanitizeUrlCredentials,
} from "../security/privacy-redaction.js";

export const TROUBLESHOOTING_BUNDLE_VERSION = 1 as const;

export type DiagnosticCorrelationScope =
  | "account"
  | "workspace"
  | "conversation"
  | "project"
  | "run"
  | "other";

export interface DiagnosticCorrelationInput {
  readonly scope: DiagnosticCorrelationScope;
  readonly rawId: string;
}

export interface DiagnosticEndpointObservationInput {
  readonly method: string;
  readonly url: string;
  readonly statusClass?: string | null;
  readonly errorClass?: string | null;
}

export interface DiagnosticMetricInput {
  readonly category: string;
  readonly state: string;
  readonly count: number;
}

export interface TroubleshootingBundleInput {
  readonly generatedAt: string;
  readonly productVersion: string;
  readonly archiveContractVersion: string;
  readonly archiveSchemaVersion: string;
  readonly semanticSchemaVersion: string;
  readonly rawUserAgent: string;
  readonly userscriptManager: {
    readonly name: string;
    readonly version: string;
  };
  readonly capabilities: Readonly<Record<string, boolean>>;
  readonly endpointObservations:
    readonly DiagnosticEndpointObservationInput[];
  readonly diagnostics: readonly DiagnosticMetricInput[];
  readonly diagnosticPayloads?: readonly ForensicJsonObject[];
  readonly aggregateCounts: Readonly<Record<string, number>>;
  readonly logger: {
    readonly health: ForensicLoggerHealth;
    readonly loss: ForensicLossCounters;
  };
  readonly correlations:
    readonly DiagnosticCorrelationInput[];
  /**
   * Secret local key used only to derive pseudonyms. It is never emitted.
   */
  readonly pseudonymKey: string;
}

export interface SanitizedEndpointShape {
  readonly method: string;
  readonly host: string;
  readonly pathShape: string;
  readonly queryParameterNames: readonly string[];
  readonly statusClass: string | null;
  readonly errorClass: string | null;
}

export interface CompatibilityTroubleshootingBundle {
  readonly bundleVersion:
    typeof TROUBLESHOOTING_BUNDLE_VERSION;
  readonly privacyRedactionVersion:
    typeof PRIVACY_REDACTION_VERSION;
  readonly generatedAt: string;
  readonly product: {
    readonly version: string;
    readonly archiveContractVersion: string;
    readonly archiveSchemaVersion: string;
    readonly semanticSchemaVersion: string;
  };
  readonly environment: {
    readonly browserFamily:
      | "Chrome"
      | "Edge"
      | "Firefox"
      | "Safari"
      | "Other";
    readonly browserMajorVersion: number | null;
    readonly platformFamily:
      | "Windows"
      | "macOS"
      | "Linux"
      | "Android"
      | "iOS"
      | "Other";
    readonly userscriptManager:
      | "Tampermonkey"
      | "Violentmonkey"
      | "Greasemonkey"
      | "Other";
    readonly userscriptManagerMajorVersion: number | null;
  };
  readonly capabilities: Readonly<Record<string, boolean>>;
  readonly endpointShapes:
    readonly SanitizedEndpointShape[];
  readonly diagnostics: readonly {
    readonly category: string;
    readonly state: string;
    readonly count: number;
  }[];
  readonly aggregateCounts:
    Readonly<Record<string, number>>;
  readonly sanitizedDiagnosticPayloads:
    readonly ForensicJsonObject[];
  readonly logger: {
    readonly health: ForensicLoggerHealth;
    readonly loss: ForensicLossCounters;
  };
  readonly correlations: readonly {
    readonly scope: DiagnosticCorrelationScope;
    readonly pseudonym: string;
  }[];
  readonly privacy: {
    readonly contentFreeByDefault: true;
    readonly rawIdentifiersIncluded: false;
    readonly conversationBodiesIncluded: false;
    readonly titlesIncluded: false;
    readonly filenamesIncluded: false;
    readonly profileEmailIncluded: false;
    readonly credentialsIncluded: false;
    readonly rawPrivateResponseBodiesIncluded: false;
    readonly fullPathsIncluded: false;
    readonly fullUserAgentIncluded: false;
    readonly pseudonymousCorrelation: true;
  };
  readonly reviewRequiredBeforeSharing: true;
}

export class TroubleshootingBundleError extends Error {
  readonly code:
    | "INVALID_INPUT"
    | "UNSAFE_ENDPOINT"
    | "UNSAFE_METRIC";

  constructor(
    code: TroubleshootingBundleError["code"],
    message: string,
  ) {
    super(message);
    this.name = "TroubleshootingBundleError";
    this.code = code;
  }
}

const SAFE_STATIC_ENDPOINT_SEGMENTS = new Set([
  "api",
  "backend-api",
  "v1",
  "v2",
  "v3",
  "conversation",
  "conversations",
  "project",
  "projects",
  "file",
  "files",
  "asset",
  "assets",
  "attachment",
  "attachments",
  "history",
  "search",
  "share",
  "model",
  "models",
  "graphql",
  "auth",
  "me",
  "status",
  "health",
]);

function nonEmpty(
  value: string,
  label: string,
): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new TroubleshootingBundleError(
      "INVALID_INPUT",
      label + " must be non-empty",
    );
  }
  return trimmed;
}

function safeIsoTimestamp(
  value: string,
  label: string,
): string {
  const trimmed = nonEmpty(value, label);
  if (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(
      trimmed,
    ) ||
    Number.isNaN(Date.parse(trimmed))
  ) {
    throw new TroubleshootingBundleError(
      "INVALID_INPUT",
      label + " must be an ISO-8601 UTC timestamp",
    );
  }
  return trimmed;
}

function safeVersion(
  value: string,
  label: string,
): string {
  const trimmed = nonEmpty(value, label);
  if (
    trimmed.length > 128 ||
    !/^[A-Za-z0-9._+\-/:]+$/.test(trimmed)
  ) {
    throw new TroubleshootingBundleError(
      "INVALID_INPUT",
      label + " is not a safe version/identifier string",
    );
  }
  return trimmed;
}

function safeToken(
  value: string | null | undefined,
  label: string,
): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  const trimmed = nonEmpty(value, label);
  if (
    trimmed.length > 128 ||
    !/^[A-Za-z0-9._:+\-]+$/.test(trimmed)
  ) {
    throw new TroubleshootingBundleError(
      "UNSAFE_METRIC",
      label + " must be a short diagnostic class token",
    );
  }
  return trimmed;
}

function safeMetricName(
  value: string,
  label: string,
): string {
  const trimmed = nonEmpty(value, label);
  if (
    trimmed.length > 80 ||
    !/^[A-Za-z][A-Za-z0-9._-]*$/.test(trimmed)
  ) {
    throw new TroubleshootingBundleError(
      "UNSAFE_METRIC",
      label + " must be a safe metric identifier",
    );
  }
  return trimmed;
}

function safeCount(value: number, label: string): number {
  if (
    !Number.isSafeInteger(value) ||
    value < 0
  ) {
    throw new TroubleshootingBundleError(
      "INVALID_INPUT",
      label + " must be a non-negative safe integer",
    );
  }
  return value;
}

function browserEnvironment(raw: string): {
  readonly browserFamily:
    CompatibilityTroubleshootingBundle["environment"]["browserFamily"];
  readonly browserMajorVersion: number | null;
  readonly platformFamily:
    CompatibilityTroubleshootingBundle["environment"]["platformFamily"];
} {
  const ua = nonEmpty(raw, "rawUserAgent");
  let browserFamily:
    CompatibilityTroubleshootingBundle["environment"]["browserFamily"] =
      "Other";
  let browserMajorVersion: number | null = null;

  const browserPatterns: readonly [
    CompatibilityTroubleshootingBundle["environment"]["browserFamily"],
    RegExp,
  ][] = [
    ["Edge", /\bEdg\/([0-9]+)/i],
    ["Chrome", /\bChrome\/([0-9]+)/i],
    ["Firefox", /\bFirefox\/([0-9]+)/i],
    ["Safari", /\bVersion\/([0-9]+).*\bSafari\//i],
  ];
  for (const [family, pattern] of browserPatterns) {
    const match = ua.match(pattern);
    if (match !== null) {
      browserFamily = family;
      const parsed = Number(match[1]);
      browserMajorVersion =
        Number.isSafeInteger(parsed) ? parsed : null;
      break;
    }
  }

  let platformFamily:
    CompatibilityTroubleshootingBundle["environment"]["platformFamily"] =
      "Other";
  if (/Android/i.test(ua)) {
    platformFamily = "Android";
  } else if (/iPhone|iPad|iPod/i.test(ua)) {
    platformFamily = "iOS";
  } else if (/Windows/i.test(ua)) {
    platformFamily = "Windows";
  } else if (/Macintosh|Mac OS X/i.test(ua)) {
    platformFamily = "macOS";
  } else if (/Linux/i.test(ua)) {
    platformFamily = "Linux";
  }

  return Object.freeze({
    browserFamily,
    browserMajorVersion,
    platformFamily,
  });
}

function userscriptManager(
  name: string,
  version: string,
): {
  readonly manager:
    CompatibilityTroubleshootingBundle["environment"]["userscriptManager"];
  readonly majorVersion: number | null;
} {
  const normalizedName = nonEmpty(
    name,
    "userscript manager name",
  ).toLowerCase();
  let manager:
    CompatibilityTroubleshootingBundle["environment"]["userscriptManager"] =
      "Other";
  if (normalizedName.includes("tampermonkey")) {
    manager = "Tampermonkey";
  } else if (normalizedName.includes("violentmonkey")) {
    manager = "Violentmonkey";
  } else if (normalizedName.includes("greasemonkey")) {
    manager = "Greasemonkey";
  }

  const match = nonEmpty(
    version,
    "userscript manager version",
  ).match(/^([0-9]+)/);
  const parsed =
    match === null ? null : Number(match[1]);
  return Object.freeze({
    manager,
    majorVersion:
      parsed !== null && Number.isSafeInteger(parsed)
        ? parsed
        : null,
  });
}

function privateOrIdentifierSegment(segment: string): boolean {
  if (segment.length === 0) {
    return false;
  }
  if (/^[0-9]+$/.test(segment)) {
    return true;
  }
  if (
    /^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(segment)
  ) {
    return true;
  }
  if (/^[A-Za-z0-9_-]{18,}$/.test(segment)) {
    return true;
  }
  if (/@/.test(segment)) {
    return true;
  }
  return !SAFE_STATIC_ENDPOINT_SEGMENTS.has(
    segment.toLowerCase(),
  );
}

function sanitizedHost(
  hostname: string,
  pseudonymKey: string,
): string {
  const lower = hostname.toLowerCase();
  if (
    lower === "openai.com" ||
    lower.endsWith(".openai.com") ||
    lower === "chatgpt.com" ||
    lower.endsWith(".chatgpt.com")
  ) {
    return lower;
  }
  if (
    lower === "localhost" ||
    /^127\./.test(lower) ||
    /^10\./.test(lower) ||
    /^192\.168\./.test(lower) ||
    /^172\.(1[6-9]|2[0-9]|3[01])\./.test(lower)
  ) {
    return "private-host";
  }
  return pseudonymizeIdentifier(
    "host",
    lower,
    pseudonymKey,
  );
}

function endpointShape(
  input: DiagnosticEndpointObservationInput,
  pseudonymKey: string,
): SanitizedEndpointShape {
  const method = nonEmpty(
    input.method,
    "endpoint method",
  ).toUpperCase();
  if (!/^[A-Z]{3,12}$/.test(method)) {
    throw new TroubleshootingBundleError(
      "UNSAFE_ENDPOINT",
      "endpoint method is invalid",
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(nonEmpty(input.url, "endpoint url"));
  } catch {
    throw new TroubleshootingBundleError(
      "UNSAFE_ENDPOINT",
      "endpoint url is invalid",
    );
  }
  if (
    parsed.protocol !== "https:" &&
    parsed.protocol !== "http:"
  ) {
    throw new TroubleshootingBundleError(
      "UNSAFE_ENDPOINT",
      "endpoint protocol is unsupported",
    );
  }

  const credentialScan =
    sanitizeUrlCredentials(parsed.toString());
  parsed = new URL(credentialScan.value);

  const pathShape =
    "/" +
    parsed.pathname
      .split("/")
      .filter((segment) => segment.length > 0)
      .map((segment) => {
        let decoded: string;
        try {
          decoded = decodeURIComponent(segment);
        } catch {
          decoded = segment;
        }
        return privateOrIdentifierSegment(decoded)
          ? ":segment"
          : decoded.toLowerCase();
      })
      .join("/");

  return Object.freeze({
    method,
    host: sanitizedHost(
      parsed.hostname,
      pseudonymKey,
    ),
    pathShape: pathShape === "/" ? "/" : pathShape,
    queryParameterNames: Object.freeze(
      Array.from(parsed.searchParams.keys())
        .map((key) =>
          key
            .replace(/[^A-Za-z0-9_.-]/g, "_")
            .slice(0, 64),
        )
        .filter((key) => key.length > 0)
        .sort((left, right) =>
          left.localeCompare(right),
        ),
    ),
    statusClass: safeToken(
      input.statusClass,
      "statusClass",
    ),
    errorClass: safeToken(
      input.errorClass,
      "errorClass",
    ),
  });
}

function safeBooleanRecord(
  input: Readonly<Record<string, boolean>>,
): Readonly<Record<string, boolean>> {
  const output: Record<string, boolean> = {};
  for (const key of Object.keys(input).sort((left, right) =>
    left.localeCompare(right),
  )) {
    const safeKey = safeMetricName(
      key,
      "capability name",
    );
    const value = input[key];
    if (typeof value !== "boolean") {
      throw new TroubleshootingBundleError(
        "INVALID_INPUT",
        "capability values must be boolean",
      );
    }
    output[safeKey] = value;
  }
  return Object.freeze(output);
}

function safeCountRecord(
  input: Readonly<Record<string, number>>,
): Readonly<Record<string, number>> {
  const output: Record<string, number> = {};
  for (const key of Object.keys(input).sort((left, right) =>
    left.localeCompare(right),
  )) {
    const safeKey = safeMetricName(
      key,
      "aggregate count name",
    );
    const value = input[key];
    if (value === undefined) {
      throw new TroubleshootingBundleError(
        "INVALID_INPUT",
        "aggregate count cannot be undefined",
      );
    }
    output[safeKey] = safeCount(
      value,
      "aggregate count " + safeKey,
    );
  }
  return Object.freeze(output);
}

function safeLoss(
  loss: ForensicLossCounters,
): ForensicLossCounters {
  const values = [
    loss.preInit,
    loss.truncated,
    loss.persistence,
    loss.index,
    loss.flush,
    loss.total,
  ];
  if (
    values.some(
      (value) =>
        !Number.isSafeInteger(value) ||
        value < 0,
    ) ||
    loss.total !==
      loss.preInit +
        loss.truncated +
        loss.persistence +
        loss.index +
        loss.flush
  ) {
    throw new TroubleshootingBundleError(
      "INVALID_INPUT",
      "logger loss counters are invalid",
    );
  }
  return Object.freeze({
    preInit: loss.preInit,
    truncated: loss.truncated,
    persistence: loss.persistence,
    index: loss.index,
    flush: loss.flush,
    total: loss.total,
  });
}

export function buildCompatibilityTroubleshootingBundle(
  input: TroubleshootingBundleInput,
): CompatibilityTroubleshootingBundle {
  const environment = browserEnvironment(
    input.rawUserAgent,
  );
  const manager = userscriptManager(
    input.userscriptManager.name,
    input.userscriptManager.version,
  );

  const supportedCorrelationScopes =
    new Set<DiagnosticCorrelationScope>([
      "account",
      "workspace",
      "conversation",
      "project",
      "run",
      "other",
    ]);
  const correlations = input.correlations.map(
    (entry) => {
      if (!supportedCorrelationScopes.has(entry.scope)) {
        throw new TroubleshootingBundleError(
          "INVALID_INPUT",
          "correlation scope is invalid",
        );
      }
      const rawId = nonEmpty(
        entry.rawId,
        "correlation rawId",
      );
      return Object.freeze({
        scope: entry.scope,
        pseudonym: pseudonymizeIdentifier(
          entry.scope,
          rawId,
          input.pseudonymKey,
        ),
      });
    },
  );

  const diagnostics = input.diagnostics.map(
    (entry) =>
      Object.freeze({
        category: safeMetricName(
          entry.category,
          "diagnostic category",
        ),
        state:
          safeToken(
            entry.state,
            "diagnostic state",
          ) ?? "unknown",
        count: safeCount(
          entry.count,
          "diagnostic count",
        ),
      }),
  );

  if (
    !["HEALTHY", "DEGRADED", "FAILED"].includes(
      input.logger.health,
    )
  ) {
    throw new TroubleshootingBundleError(
      "INVALID_INPUT",
      "logger health is invalid",
    );
  }

  return Object.freeze({
    bundleVersion: TROUBLESHOOTING_BUNDLE_VERSION,
    privacyRedactionVersion: PRIVACY_REDACTION_VERSION,
    generatedAt: safeIsoTimestamp(
      input.generatedAt,
      "generatedAt",
    ),
    product: Object.freeze({
      version: safeVersion(
        input.productVersion,
        "productVersion",
      ),
      archiveContractVersion: safeVersion(
        input.archiveContractVersion,
        "archiveContractVersion",
      ),
      archiveSchemaVersion: safeVersion(
        input.archiveSchemaVersion,
        "archiveSchemaVersion",
      ),
      semanticSchemaVersion: safeVersion(
        input.semanticSchemaVersion,
        "semanticSchemaVersion",
      ),
    }),
    environment: Object.freeze({
      browserFamily: environment.browserFamily,
      browserMajorVersion:
        environment.browserMajorVersion,
      platformFamily: environment.platformFamily,
      userscriptManager: manager.manager,
      userscriptManagerMajorVersion:
        manager.majorVersion,
    }),
    capabilities: safeBooleanRecord(
      input.capabilities,
    ),
    endpointShapes: Object.freeze(
      input.endpointObservations.map((entry) =>
        endpointShape(entry, input.pseudonymKey),
      ),
    ),
    diagnostics: Object.freeze(diagnostics),
    aggregateCounts: safeCountRecord(
      input.aggregateCounts,
    ),
    sanitizedDiagnosticPayloads: Object.freeze(
      (input.diagnosticPayloads ?? []).map((payload) => {
        const result = sanitizeStrictDiagnosticJson(payload);
        return result.value as ForensicJsonObject;
      }),
    ),
    logger: Object.freeze({
      health: input.logger.health,
      loss: safeLoss(input.logger.loss),
    }),
    correlations: Object.freeze(correlations),
    privacy: Object.freeze({
      contentFreeByDefault: true,
      rawIdentifiersIncluded: false,
      conversationBodiesIncluded: false,
      titlesIncluded: false,
      filenamesIncluded: false,
      profileEmailIncluded: false,
      credentialsIncluded: false,
      rawPrivateResponseBodiesIncluded: false,
      fullPathsIncluded: false,
      fullUserAgentIncluded: false,
      pseudonymousCorrelation: true,
    }),
    reviewRequiredBeforeSharing: true,
  });
}

export function serializeTroubleshootingBundle(
  bundle: CompatibilityTroubleshootingBundle,
): string {
  return JSON.stringify(bundle, null, 2) + "\n";
}
