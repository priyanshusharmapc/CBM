import { conversationIdentity } from "../domain/identity.js";
import { serializeCanonicalJson } from "../ingest/canonical-candidate.js";
import type { NormalizedJsonObject } from "../domain/normalized-content.js";
import {
  PRIVACY_REDACTION_VERSION,
  createDerivedShareCopy,
  type PrivacyRedactionClass,
} from "../security/privacy-redaction.js";
import { sha256Bytes, sha256Text } from "../shared/sha256.js";

export const REDACTED_SHARE_COPY_VERSION = "t036-1" as const;

export const REDACTED_SHARE_COPY_ROOT =
  "Derived/Redacted Share Copy" as const;

export const REDACTED_SHARE_STANDARD_FILENAME =
  "Redacted Share Copy.md" as const;

export const REDACTED_SHARE_FULL_FIDELITY_FILENAME =
  "Redacted Share Copy - Full Fidelity.md" as const;

export const REDACTED_SHARE_REPORT_FILENAME =
  "redaction-report.md" as const;

export const REDACTED_SHARE_MANIFEST_FILENAME =
  "redacted-share-copy-manifest.json" as const;

const HEURISTIC_WARNING =
  "Redaction is heuristic and incomplete. It may miss private information. Review this derived copy before sharing. It is not archive authority, it does not replace Raw, Normalized, Markdown, or DOCX, and it does not upgrade canonical completeness.";

export class RedactedShareCopyError extends Error {
  readonly code:
    | "INVALID_CONVERSATION_ID"
    | "MISSING_ACCEPTED_MARKDOWN"
    | "DUPLICATE_ACCEPTED_ROLE";

  constructor(
    code: RedactedShareCopyError["code"],
    message: string,
  ) {
    super(message);
    this.name = "RedactedShareCopyError";
    this.code = code;
  }
}

export interface DerivedFile {
  readonly relativePath: string;
  readonly mediaType: string;
  readonly bytes: Uint8Array;
}

export interface AcceptedMarkdownArtifact {
  readonly role: "standard-markdown" | "full-fidelity-markdown";
  readonly text: string;
}

export interface RedactedShareCopyInput {
  readonly conversationId: string;
  readonly acceptedMarkdown: readonly AcceptedMarkdownArtifact[];
}

export interface RedactedShareCopyResult {
  readonly files: readonly DerivedFile[];
  readonly manifest: NormalizedJsonObject;
  readonly canonicalMutationAllowed: false;
  readonly upgradesCanonicalCompleteness: false;
  readonly archiveAuthority: false;
}

const ROLE_FILENAME = {
  "standard-markdown": REDACTED_SHARE_STANDARD_FILENAME,
  "full-fidelity-markdown": REDACTED_SHARE_FULL_FIDELITY_FILENAME,
} as const;

const ROLE_SOURCE_FILENAME = {
  "standard-markdown": "Conversation.md",
  "full-fidelity-markdown": "Conversation - Full Fidelity.md",
} as const;

export function generateRedactedShareCopy(
  input: RedactedShareCopyInput,
): RedactedShareCopyResult {
  let canonicalId: string;
  try {
    canonicalId = conversationIdentity(input.conversationId).id;
  } catch (error) {
    throw new RedactedShareCopyError(
      "INVALID_CONVERSATION_ID",
      error instanceof Error
        ? error.message
        : "conversation id is not canonical",
    );
  }

  const byRole = new Map<
    AcceptedMarkdownArtifact["role"],
    string
  >();
  for (const artifact of input.acceptedMarkdown) {
    if (byRole.has(artifact.role)) {
      throw new RedactedShareCopyError(
        "DUPLICATE_ACCEPTED_ROLE",
        "each accepted Markdown role can be redacted only once",
      );
    }
    if (typeof artifact.text !== "string") {
      throw new RedactedShareCopyError(
        "MISSING_ACCEPTED_MARKDOWN",
        "accepted Markdown text is required",
      );
    }
    byRole.set(artifact.role, artifact.text);
  }
  if (
    !byRole.has("standard-markdown") ||
    !byRole.has("full-fidelity-markdown")
  ) {
    throw new RedactedShareCopyError(
      "MISSING_ACCEPTED_MARKDOWN",
      "share copy requires the accepted standard and full-fidelity Markdown artifacts",
    );
  }

  const directory =
    REDACTED_SHARE_COPY_ROOT +
    "/" +
    encodeURIComponent(canonicalId);
  const copies: NormalizedJsonObject[] = [];
  const files: DerivedFile[] = [];

  for (const role of [
    "standard-markdown",
    "full-fidelity-markdown",
  ] as const) {
    const sourceText = byRole.get(role);
    if (sourceText === undefined) {
      throw new RedactedShareCopyError(
        "MISSING_ACCEPTED_MARKDOWN",
        "accepted Markdown disappeared",
      );
    }
    const derived = createDerivedShareCopy(sourceText);
    const body =
      "> " +
      HEURISTIC_WARNING +
      "\n\n" +
      derived.redactedText;
    const text = body.endsWith("\n") ? body : body + "\n";
    const relativePath = directory + "/" + ROLE_FILENAME[role];
    files.push(
      textFile(relativePath, "text/markdown", text),
    );
    const counts = countFindings(derived.findings);
    copies.push({
      role,
      sourceFilename: ROLE_SOURCE_FILENAME[role],
      derivedFilename: ROLE_FILENAME[role],
      sourceSha256: derived.sourceSha256,
      derivedSha256: sha256Text(text),
      redactedBodySha256: derived.derivedSha256,
      findingCount: derived.findings.length,
      findingsByClass: counts,
      reviewRequired: true,
      automaticShareAllowed: false,
    });
  }

  const report = renderReport(canonicalId, copies);
  const reportPath =
    directory + "/" + REDACTED_SHARE_REPORT_FILENAME;
  files.push(
    textFile(reportPath, "text/markdown", report),
  );

  const listed = files.map((file) => fileRecord(file));
  const manifest: NormalizedJsonObject = {
    schemaVersion: REDACTED_SHARE_COPY_VERSION,
    task: "T036",
    kind: "redacted-share-copy",
    conversationId: canonicalId,
    redactionPolicy: "T029",
    redactionVersion: PRIVACY_REDACTION_VERSION,
    heuristicIncomplete: true,
    warning: HEURISTIC_WARNING,
    reviewRequired: true,
    automaticShareAllowed: false,
    canonicalMutationAllowed: false,
    replacesCanonicalArtifacts: false,
    upgradesCanonicalCompleteness: false,
    archiveAuthority: false,
    liveAcquisitionEnabled: false,
    derivedFrom: "accepted-markdown-artifacts",
    copies,
    report: fileRecord(
      files.find((file) => file.relativePath === reportPath) ??
        files[0]!,
    ),
    files: listed,
  };
  const manifestText = serializeCanonicalJson(manifest) + "\n";
  const manifestFile = textFile(
    directory + "/" + REDACTED_SHARE_MANIFEST_FILENAME,
    "application/json",
    manifestText,
  );
  files.push(manifestFile);
  files.sort((left, right) =>
    left.relativePath.localeCompare(right.relativePath),
  );

  return Object.freeze({
    files: Object.freeze(files),
    manifest,
    canonicalMutationAllowed: false,
    upgradesCanonicalCompleteness: false,
    archiveAuthority: false,
  });
}

export function isRedactedShareCopyPath(path: string): boolean {
  return (
    path === REDACTED_SHARE_COPY_ROOT ||
    path.startsWith(REDACTED_SHARE_COPY_ROOT + "/")
  );
}

function renderReport(
  conversationId: string,
  copies: readonly NormalizedJsonObject[],
): string {
  const lines = [
    "# Redaction report",
    "",
    HEURISTIC_WARNING,
    "",
    "- Policy: T029 privacy redaction",
    "- Redaction version: " + String(PRIVACY_REDACTION_VERSION),
    "- Conversation ID: `" + conversationId + "`",
    "- Canonical artifacts modified: no",
    "- Canonical completeness upgraded: no",
    "- Automatic sharing authorized: no",
    "",
  ];
  for (const copy of copies) {
    lines.push("## " + String(copy.role));
    lines.push("");
    lines.push(
      "- Source file: " + String(copy.sourceFilename),
    );
    lines.push(
      "- Derived file: " + String(copy.derivedFilename),
    );
    lines.push(
      "- Finding count: " + String(copy.findingCount),
    );
    lines.push(
      "- Source SHA-256: " + String(copy.sourceSha256),
    );
    lines.push(
      "- Derived SHA-256: " + String(copy.derivedSha256),
    );
    lines.push("");
  }
  return lines.join("\n");
}

function countFindings(
  findings: readonly {
    readonly classification: PrivacyRedactionClass;
  }[],
): NormalizedJsonObject {
  const counts: Record<string, number> = {};
  for (const finding of findings) {
    counts[finding.classification] =
      (counts[finding.classification] ?? 0) + 1;
  }
  const frozen: Record<string, NormalizedJsonObject[string]> = {};
  for (const key of Object.keys(counts).sort((left, right) =>
    left.localeCompare(right),
  )) {
    frozen[key] = counts[key] ?? 0;
  }
  return frozen;
}

function fileRecord(file: DerivedFile): NormalizedJsonObject {
  return {
    relativePath: file.relativePath,
    mediaType: file.mediaType,
    byteSize: file.bytes.byteLength,
    sha256: sha256Bytes(file.bytes),
  };
}

function textFile(
  relativePath: string,
  mediaType: string,
  text: string,
): DerivedFile {
  return Object.freeze({
    relativePath,
    mediaType,
    bytes: new TextEncoder().encode(text),
  });
}
