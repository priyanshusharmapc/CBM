import type {
  ForensicEventPayload,
  ForensicEventPayloadTransform,
  ForensicJsonObject,
  ForensicJsonValue,
} from "../logging/forensic-logger.js";
import { sha256Text } from "../shared/sha256.js";

export const PRIVACY_REDACTION_VERSION = 1 as const;

export type PrivacyRedactionClass =
  | "SECRET"
  | "SIGNED_URL_CREDENTIAL"
  | "BODY"
  | "PRIVATE_IDENTIFIER"
  | "PROFILE_EMAIL"
  | "FILENAME"
  | "FULL_PATH"
  | "USER_AGENT";

export interface PrivacyRedactionFinding {
  readonly path: string;
  readonly classification: PrivacyRedactionClass;
  readonly action:
    | "REDACTED"
    | "SUMMARIZED"
    | "OMITTED"
    | "PSEUDONYMIZED";
}

export interface PrivacySanitizationResult<T> {
  readonly value: T;
  readonly findings: readonly PrivacyRedactionFinding[];
}

export interface ContentSummary {
  readonly [key: string]: ForensicJsonValue;
  readonly redacted: true;
  readonly kind: "content-summary";
  readonly byteSize: number;
  readonly sha256: string;
}

export interface DerivedShareCopy {
  readonly schemaVersion: 1;
  readonly sourceSha256: string;
  readonly derivedSha256: string;
  readonly redactedText: string;
  readonly findings: readonly PrivacyRedactionFinding[];
  readonly reviewRequired: true;
  readonly automaticShareAllowed: false;
  readonly canonicalMutationAllowed: false;
}

const SECRET_KEY =
  /^(authorization|proxyauthorization|apikey|xapikey|token|accesstoken|refreshtoken|idtoken|session|sessionid|sessiontoken|jwt|cookie|setcookie|credential|credentials|secret|clientsecret|password|passwd|signature|sig)$/i;

const BODY_KEY =
  /^(body|content|conversationbody|messagebody|rawbody|rawresponse|rawresponsebody|requestbody|responsebody|privatebody|transcripttext|fulltext)$/i;

const STRICT_IDENTIFIER_KEY =
  /^(accountid|workspaceid|conversationid|projectid|userid|profileid|organizationid|orgid|rawid|sourceid)$/i;

const STRICT_TITLE_KEY =
  /^(title|conversationtitle|projecttitle|displaytitle|displayname)$/i;

const STRICT_FILENAME_KEY =
  /^(filename|file_name|originalfilename|originalname)$/i;

const STRICT_PATH_KEY =
  /^(path|filepath|fullpath|absolutepath|canonicalrelpath|rawrelpath|stagepath)$/i;

const STRICT_EMAIL_KEY =
  /^(email|profileemail|useremail)$/i;

const STRICT_USER_AGENT_KEY =
  /^(useragent|rawuseragent|fulluseragent)$/i;

const TOKEN_KEY_IN_URL =
  /^(token|access_token|refresh_token|id_token|auth|authorization|api[_-]?key|key|signature|sig|credential|credentials|secret|session|sessionid|jwt|code|id|conversation_id|gizmo_id|x-amz-.+|x-goog-(?:signature|credential)|x-ms-.+|se|sp|sv|sr)$/i;

const BEARER_PATTERN =
  /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi;
const JWT_PATTERN =
  /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\b/g;
const OPENAI_KEY_PATTERN =
  /\bsk-[A-Za-z0-9_-]{8,}\b/g;
const AWS_ACCESS_KEY_PATTERN =
  /\bAKIA[0-9A-Z]{16}\b/g;
const GOOGLE_KEY_PATTERN =
  /\bAIza[0-9A-Za-z_-]{20,}\b/g;
const GITHUB_TOKEN_PATTERN =
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{20,}\b/g;
const SLACK_TOKEN_PATTERN =
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g;
const SECRET_ASSIGNMENT_PATTERN =
  /(^|[\s,;#?&])(authorization|proxy-authorization|x-api-key|api[_ -]?key|access[_ -]?token|refresh[_ -]?token|id[_ -]?token|session(?:[_ -]?(?:id|token))?|jwt|client[_ -]?secret|password|passwd|signature)\s*[:=]\s*([^\s,;]+)/gi;
const COOKIE_LINE_PATTERN =
  /(^|[\s,;])(cookie|set-cookie)\s*[:=]\s*[^\r\n]+/gi;
const SECURE_COOKIE_ASSIGNMENT_PATTERN =
  /(^|[^\w-])(?:__Secure-|__Host-)[^\s=;,"']+=(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s;,"']*)/g;
const URL_PATTERN =
  /https?:\/\/[^\s"'<>]+/gi;
const NON_HTTP_QUERY_TOKEN =
  /(^|[\s"'<>])((?:[A-Za-z][A-Za-z0-9+.-]*:)?\/[^\s"'<>?]*\?[^\s"'<>]*)/g;
const EMAIL_PATTERN =
  /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const WINDOWS_PATH_PATTERN =
  /\b[A-Za-z]:\\(?:[^\\\r\n]+\\)*[^\\\r\n\s"'<>]+/g;
const POSIX_PRIVATE_PATH_PATTERN =
  /\/(?:Users|home|var|tmp)\/[^\s"'<>]+/g;

function normalizedKey(key: string): string {
  return key.replace(/[^A-Za-z0-9]/g, "").toLowerCase();
}

function finding(
  path: string,
  classification: PrivacyRedactionClass,
  action: PrivacyRedactionFinding["action"],
): PrivacyRedactionFinding {
  return Object.freeze({
    path,
    classification,
    action,
  });
}

function textBytes(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

function stableJson(value: ForensicJsonValue): string {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean" ||
    typeof value === "number"
  ) {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return (
      "[" +
      value.map((item) => stableJson(item)).join(",") +
      "]"
    );
  }
  const objectValue = value as Readonly<
    Record<string, ForensicJsonValue>
  >;
  return (
    "{" +
    Object.keys(objectValue)
      .sort((left, right) => left.localeCompare(right))
      .map((key) => {
        const item = objectValue[key];
        if (item === undefined) {
          throw new TypeError(
            "privacy sanitizer requires JSON-compatible values",
          );
        }
        return JSON.stringify(key) + ":" + stableJson(item);
      })
      .join(",") +
    "}"
  );
}

function summarizeContent(
  value: ForensicJsonValue,
): ContentSummary {
  const serialized =
    typeof value === "string" ? value : stableJson(value);
  return Object.freeze({
    redacted: true,
    kind: "content-summary",
    byteSize: textBytes(serialized),
    sha256: sha256Text(serialized),
  });
}

function decodeFragmentKey(rawKey: string): string {
  try {
    return decodeURIComponent(rawKey.replace(/\+/g, " "));
  } catch {
    return rawKey;
  }
}

function redactCredentialParameters(
  parameterBody: string,
  findings: PrivacyRedactionFinding[],
  findingPrefix: string,
): string {
  if (!parameterBody.includes("=")) {
    return parameterBody;
  }
  let changed = false;
  const rewritten = parameterBody.split("&").map((part) => {
    const separator = part.indexOf("=");
    if (separator <= 0) {
      return part;
    }
    const rawKey = part.slice(0, separator);
    const key = decodeFragmentKey(rawKey);
    if (!TOKEN_KEY_IN_URL.test(key)) {
      return part;
    }
    changed = true;
    findings.push(
      finding(
        findingPrefix + key,
        "SIGNED_URL_CREDENTIAL",
        "REDACTED",
      ),
    );
    return rawKey + "=[REDACTED]";
  });
  return changed ? rewritten.join("&") : parameterBody;
}

function trimUrlCandidate(
  candidate: string,
): {
  readonly core: string;
  readonly suffix: string;
} {
  let core = candidate;
  let suffix = "";
  while (
    core.length > 0 &&
    /[),.;!?]$/.test(core)
  ) {
    suffix = core.slice(-1) + suffix;
    core = core.slice(0, -1);
  }
  return Object.freeze({ core, suffix });
}

export function sanitizeUrlCredentials(
  input: string,
): PrivacySanitizationResult<string> {
  const findings: PrivacyRedactionFinding[] = [];
  const { core, suffix } = trimUrlCandidate(input);
  let parsed: URL;
  try {
    parsed = new URL(core);
  } catch {
    return Object.freeze({
      value: input,
      findings: Object.freeze([]),
    });
  }

  if (parsed.username.length > 0 || parsed.password.length > 0) {
    parsed.username = "redacted";
    parsed.password = "redacted";
    findings.push(
      finding(
        "$url.credentials",
        "SIGNED_URL_CREDENTIAL",
        "REDACTED",
      ),
    );
  }

  const entries = Array.from(parsed.searchParams.entries());
  for (const [key] of entries) {
    if (TOKEN_KEY_IN_URL.test(key)) {
      parsed.searchParams.set(key, "[REDACTED]");
      findings.push(
        finding(
          "$url.query." + key,
          "SIGNED_URL_CREDENTIAL",
          "REDACTED",
        ),
      );
    }
  }

  if (parsed.hash.length > 1) {
    const fragmentBody = parsed.hash.slice(1);
    const redactedFragment = redactCredentialParameters(
      fragmentBody,
      findings,
      "$url.fragment.",
    );
    if (redactedFragment !== fragmentBody) {
      parsed.hash = redactedFragment;
    }
  }

  return Object.freeze({
    value: parsed.toString() + suffix,
    findings: Object.freeze(findings),
  });
}

function redactNonHttpQueryCredentials(
  input: string,
  findings: PrivacyRedactionFinding[],
): string {
  return input.replace(NON_HTTP_QUERY_TOKEN, (_match, prefix: string, candidate: string) => {
    if (/^https?:\/\//i.test(candidate)) {
      return prefix + candidate;
    }
    const { core, suffix } = trimUrlCandidate(candidate);
    const queryStart = core.indexOf("?");
    if (queryStart < 0) {
      return prefix + candidate;
    }
    const fragmentStart = core.indexOf("#", queryStart);
    const queryBody = core.slice(queryStart + 1, fragmentStart >= 0 ? fragmentStart : undefined);
    const redacted = redactCredentialParameters(queryBody, findings, "$text.url.query.");
    if (redacted === queryBody) {
      return prefix + candidate;
    }
    return prefix + core.slice(0, queryStart + 1) + redacted +
      (fragmentStart >= 0 ? core.slice(fragmentStart) : "") + suffix;
  });
}

export function redactSecretsInText(
  input: string,
): PrivacySanitizationResult<string> {
  const findings: PrivacyRedactionFinding[] = [];
  let value = input;

  value = value.replace(URL_PATTERN, (candidate) => {
    const sanitized = sanitizeUrlCredentials(candidate);
    if (sanitized.findings.length > 0) {
      findings.push(
        ...sanitized.findings.map((entry) =>
          Object.freeze({
            ...entry,
            path: "$text" + entry.path.slice(1),
          }),
        ),
      );
    }
    return sanitized.value;
  });

  value = redactNonHttpQueryCredentials(value, findings);

  const replacePattern = (
    pattern: RegExp,
    label: string,
  ): void => {
    value = value.replace(pattern, () => {
      findings.push(
        finding(
          "$text." + label,
          "SECRET",
          "REDACTED",
        ),
      );
      return "[REDACTED_SECRET]";
    });
  };

  replacePattern(BEARER_PATTERN, "bearer");
  replacePattern(JWT_PATTERN, "jwt");
  replacePattern(OPENAI_KEY_PATTERN, "openai-key");
  replacePattern(AWS_ACCESS_KEY_PATTERN, "aws-access-key");
  replacePattern(GOOGLE_KEY_PATTERN, "google-api-key");
  replacePattern(GITHUB_TOKEN_PATTERN, "github-token");
  replacePattern(SLACK_TOKEN_PATTERN, "slack-token");

  value = value.replace(
    SECRET_ASSIGNMENT_PATTERN,
    (
      _match,
      prefix: string,
      key: string,
    ) => {
      findings.push(
        finding(
          "$text." + normalizedKey(key),
          "SECRET",
          "REDACTED",
        ),
      );
      return (
        prefix +
        key +
        ": [REDACTED_SECRET]"
      );
    },
  );
  value = value.replace(
    COOKIE_LINE_PATTERN,
    (
      _match,
      prefix: string,
      key: string,
    ) => {
      findings.push(
        finding(
          "$text." + normalizedKey(key),
          "SECRET",
          "REDACTED",
        ),
      );
      return (
        prefix +
        key +
        ": [REDACTED_SECRET]"
      );
    },
  );
  value = value.replace(
    SECURE_COOKIE_ASSIGNMENT_PATTERN,
    (_match, prefix: string) => {
      findings.push(
        finding(
          "$text.secure-cookie",
          "SECRET",
          "REDACTED",
        ),
      );
      return prefix + "[REDACTED_SECRET]";
    },
  );

  return Object.freeze({
    value,
    findings: Object.freeze(findings),
  });
}

interface SanitizeOptions {
  readonly strictPrivateFields: boolean;
}

function sanitizeValue(
  value: ForensicJsonValue,
  path: string,
  options: SanitizeOptions,
  findings: PrivacyRedactionFinding[],
): ForensicJsonValue {
  if (typeof value === "string") {
    const sanitized = redactSecretsInText(value);
    for (const item of sanitized.findings) {
      findings.push(
        Object.freeze({
          ...item,
          path: path + item.path.slice(5),
        }),
      );
    }
    let output = sanitized.value;
    if (options.strictPrivateFields) {
      output = output.replace(EMAIL_PATTERN, () => {
        findings.push(
          finding(
            path,
            "PROFILE_EMAIL",
            "REDACTED",
          ),
        );
        return "[REDACTED_EMAIL]";
      });
      output = output.replace(
        WINDOWS_PATH_PATTERN,
        () => {
          findings.push(
            finding(path, "FULL_PATH", "REDACTED"),
          );
          return "[REDACTED_PATH]";
        },
      );
      output = output.replace(
        POSIX_PRIVATE_PATH_PATTERN,
        () => {
          findings.push(
            finding(path, "FULL_PATH", "REDACTED"),
          );
          return "[REDACTED_PATH]";
        },
      );
    }
    return output;
  }
  if (
    value === null ||
    typeof value === "boolean" ||
    typeof value === "number"
  ) {
    return value;
  }
  if (Array.isArray(value)) {
    return Object.freeze(
      value.map((item, index) =>
        sanitizeValue(
          item,
          path + "[" + index + "]",
          options,
          findings,
        ),
      ),
    );
  }

  const source = value as Readonly<
    Record<string, ForensicJsonValue>
  >;
  const output = Object.create(
    null,
  ) as Record<string, ForensicJsonValue>;
  for (const key of Object.keys(source).sort((left, right) =>
    left.localeCompare(right),
  )) {
    const item = source[key];
    if (item === undefined) {
      continue;
    }
    const keyPath = path + "." + key;
    const normalized = normalizedKey(key);

    if (SECRET_KEY.test(normalized)) {
      output[key] = "[REDACTED_SECRET]";
      findings.push(
        finding(keyPath, "SECRET", "REDACTED"),
      );
      continue;
    }

    if (BODY_KEY.test(normalized)) {
      output[key] = summarizeContent(item);
      findings.push(
        finding(keyPath, "BODY", "SUMMARIZED"),
      );
      continue;
    }

    if (options.strictPrivateFields) {
      if (STRICT_IDENTIFIER_KEY.test(normalized)) {
        findings.push(
          finding(
            keyPath,
            "PRIVATE_IDENTIFIER",
            "OMITTED",
          ),
        );
        continue;
      }
      if (STRICT_TITLE_KEY.test(normalized)) {
        findings.push(
          finding(keyPath, "PRIVATE_IDENTIFIER", "OMITTED"),
        );
        continue;
      }
      if (STRICT_FILENAME_KEY.test(normalized)) {
        findings.push(
          finding(keyPath, "FILENAME", "OMITTED"),
        );
        continue;
      }
      if (STRICT_PATH_KEY.test(normalized)) {
        findings.push(
          finding(keyPath, "FULL_PATH", "OMITTED"),
        );
        continue;
      }
      if (STRICT_EMAIL_KEY.test(normalized)) {
        findings.push(
          finding(keyPath, "PROFILE_EMAIL", "OMITTED"),
        );
        continue;
      }
      if (STRICT_USER_AGENT_KEY.test(normalized)) {
        findings.push(
          finding(keyPath, "USER_AGENT", "OMITTED"),
        );
        continue;
      }
    }

    output[key] = sanitizeValue(
      item,
      keyPath,
      options,
      findings,
    );
  }
  return Object.freeze(output);
}

export function sanitizeForensicJson(
  value: ForensicJsonValue,
): PrivacySanitizationResult<ForensicJsonValue> {
  const findings: PrivacyRedactionFinding[] = [];
  const sanitized = sanitizeValue(
    value,
    "$",
    Object.freeze({ strictPrivateFields: false }),
    findings,
  );
  return Object.freeze({
    value: sanitized,
    findings: Object.freeze(findings),
  });
}

export function sanitizeStrictDiagnosticJson(
  value: ForensicJsonValue,
): PrivacySanitizationResult<ForensicJsonValue> {
  const findings: PrivacyRedactionFinding[] = [];
  const sanitized = sanitizeValue(
    value,
    "$",
    Object.freeze({ strictPrivateFields: true }),
    findings,
  );
  return Object.freeze({
    value: sanitized,
    findings: Object.freeze(findings),
  });
}

export function sanitizeForensicEventPayload(
  payload: ForensicEventPayload,
): PrivacySanitizationResult<ForensicEventPayload> {
  const messageResult =
    payload.message === null
      ? Object.freeze({
          value: null,
          findings: Object.freeze(
            [] as PrivacyRedactionFinding[],
          ),
        })
      : redactSecretsInText(payload.message);
  const dataResult = sanitizeForensicJson(payload.data);

  return Object.freeze({
    value: Object.freeze({
      message: messageResult.value,
      data: dataResult.value as ForensicJsonObject,
    }),
    findings: Object.freeze([
      ...messageResult.findings,
      ...dataResult.findings,
    ]),
  });
}

export function createForensicPrivacyTransform():
  ForensicEventPayloadTransform {
  return (payload) =>
    sanitizeForensicEventPayload(payload).value;
}

export function pseudonymizeIdentifier(
  scope: string,
  rawId: string,
  pseudonymKey: string,
): string {
  if (
    scope.trim().length === 0 ||
    rawId.trim().length === 0 ||
    pseudonymKey.length < 16
  ) {
    throw new TypeError(
      "scope/rawId must be non-empty and pseudonymKey must be at least 16 characters",
    );
  }
  const digest = sha256Text(
    "t029|" +
      pseudonymKey +
      "|" +
      scope +
      "|" +
      rawId,
  );
  return scope.replace(/[^A-Za-z0-9_-]/g, "_") +
    "-" +
    digest.slice(0, 20);
}

export function generateDiagnosticPseudonymKey(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(
    bytes,
    (value) => value.toString(16).padStart(2, "0"),
  ).join("");
}

function strictShareText(
  input: string,
): PrivacySanitizationResult<string> {
  const secret = redactSecretsInText(input);
  const findings = [...secret.findings];
  let value = secret.value;

  value = value.replace(EMAIL_PATTERN, () => {
    findings.push(
      finding(
        "$share.email",
        "PROFILE_EMAIL",
        "REDACTED",
      ),
    );
    return "[REDACTED_EMAIL]";
  });

  return Object.freeze({
    value,
    findings: Object.freeze(findings),
  });
}

export function createDerivedShareCopy(
  sourceText: string,
): DerivedShareCopy {
  const sanitized = strictShareText(sourceText);
  return Object.freeze({
    schemaVersion: 1,
    sourceSha256: sha256Text(sourceText),
    derivedSha256: sha256Text(sanitized.value),
    redactedText: sanitized.value,
    findings: sanitized.findings,
    reviewRequired: true,
    automaticShareAllowed: false,
    canonicalMutationAllowed: false,
  });
}
