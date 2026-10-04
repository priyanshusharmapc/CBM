import { createHash } from "node:crypto";

const DISPOSITIONS = new Set([
  "concept-evidence",
  "candidate",
  "rejected",
  "promoted",
]);
const SPEC_IMPACTS = new Set([
  "none",
  "proposal",
  "approved-change",
]);
const SOURCE_CLASSES = new Set([
  "official-docs",
  "upstream-code",
  "ecosystem-code",
  "navigator",
  "article",
  "issue",
  "other",
]);

function fail(message) {
  const error = new Error(message);
  error.name = "ResearchIntakeError";
  throw error;
}

function record(value, label) {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value)
  ) {
    fail(label + " must be an object");
  }
  return value;
}

function string(value, label, options = {}) {
  if (typeof value !== "string") {
    fail(label + " must be a string");
  }
  const trimmed = value.trim();
  const min = options.allowEmpty === true ? 0 : 1;
  if (
    trimmed.length < min ||
    trimmed.length > (options.max ?? 20_000)
  ) {
    fail(label + " has invalid length");
  }
  return trimmed;
}

function optionalString(value, label, max = 20_000) {
  if (value === undefined || value === null) {
    return null;
  }
  return string(value, label, { max });
}

function timestamp(value, label) {
  const text = string(value, label, { max: 128 });
  if (!Number.isFinite(Date.parse(text))) {
    fail(label + " must be an ISO-compatible timestamp");
  }
  return text;
}

function stringArray(value, label) {
  if (!Array.isArray(value)) {
    fail(label + " must be an array");
  }
  const items = value.map((item, index) =>
    string(item, label + "[" + String(index) + "]", {
      max: 256,
    }),
  );
  return Array.from(new Set(items)).sort();
}

function canonicalize(value) {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean"
  ) {
    return value;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      fail("non-finite numbers are not allowed");
    }
    return Object.is(value, -0) ? 0 : value;
  }
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [
          key,
          canonicalize(value[key]),
        ]),
    );
  }
  fail("unsupported value in canonical JSON");
}

export function canonicalJson(value) {
  return JSON.stringify(canonicalize(value));
}

function isCopyleftCodeLicense(license) {
  const normalized = license.toUpperCase();
  return (
    normalized.includes("AGPL") ||
    /(^|[^A-Z])GPL(?:-|\s|V|$)/.test(normalized)
  );
}

function normalizeEvidence(value) {
  if (!Array.isArray(value) || value.length === 0) {
    fail("evidence must be a non-empty array");
  }
  return value.map((item, index) => {
    const entry = record(
      item,
      "evidence[" + String(index) + "]",
    );
    return {
      kind: string(
        entry.kind,
        "evidence.kind",
        { max: 128 },
      ),
      locator: string(
        entry.locator,
        "evidence.locator",
        { max: 4_096 },
      ),
      summary: string(
        entry.summary,
        "evidence.summary",
        { max: 20_000 },
      ),
    };
  });
}

function normalizePromotion(value) {
  if (value === undefined || value === null) {
    return null;
  }
  const promotion = record(value, "promotion");
  const reuse =
    promotion.reuseAuthorization === undefined ||
    promotion.reuseAuthorization === null
      ? null
      : record(
          promotion.reuseAuthorization,
          "promotion.reuseAuthorization",
        );
  return {
    decisionId: string(
      promotion.decisionId,
      "promotion.decisionId",
      { max: 256 },
    ),
    approvedBy: string(
      promotion.approvedBy,
      "promotion.approvedBy",
      { max: 512 },
    ),
    approvedAt: timestamp(
      promotion.approvedAt,
      "promotion.approvedAt",
    ),
    reuseAuthorization:
      reuse === null
        ? null
        : {
            scope: string(
              reuse.scope,
              "promotion.reuseAuthorization.scope",
              { max: 4_096 },
            ),
            approvedBy: string(
              reuse.approvedBy,
              "promotion.reuseAuthorization.approvedBy",
              { max: 512 },
            ),
            approvedAt: timestamp(
              reuse.approvedAt,
              "promotion.reuseAuthorization.approvedAt",
            ),
          },
  };
}

export function normalizeResearchRecord(input) {
  const root = record(input, "research record");
  if (root.schemaVersion !== 1) {
    fail("schemaVersion must be 1");
  }

  const source = record(root.source, "source");
  const sourceClass = string(
    source.sourceClass,
    "source.sourceClass",
    { max: 64 },
  );
  if (!SOURCE_CLASSES.has(sourceClass)) {
    fail("unsupported source.sourceClass: " + sourceClass);
  }
  const normalizedSource = {
    name: string(source.name, "source.name", {
      max: 1_024,
    }),
    url: optionalString(
      source.url,
      "source.url",
      4_096,
    ),
    version: optionalString(
      source.version,
      "source.version",
      512,
    ),
    commit: optionalString(
      source.commit,
      "source.commit",
      512,
    ),
    license: string(
      source.license,
      "source.license",
      { max: 512 },
    ),
    sourceClass,
  };

  const disposition = string(
    root.disposition,
    "disposition",
    { max: 64 },
  );
  if (!DISPOSITIONS.has(disposition)) {
    fail("unsupported disposition: " + disposition);
  }

  const specImpact = record(
    root.specImpact,
    "specImpact",
  );
  const impactKind = string(
    specImpact.kind,
    "specImpact.kind",
    { max: 64 },
  );
  if (!SPEC_IMPACTS.has(impactKind)) {
    fail("unsupported specImpact.kind: " + impactKind);
  }
  const stableRequirementIds = stringArray(
    specImpact.stableRequirementIds ?? [],
    "specImpact.stableRequirementIds",
  );
  const promotion = normalizePromotion(root.promotion);

  if (
    impactKind === "none" &&
    stableRequirementIds.length !== 0
  ) {
    fail(
      "specImpact.none cannot list stable requirement changes",
    );
  }
  if (
    impactKind === "approved-change" &&
    (
      disposition !== "promoted" ||
      promotion === null ||
      stableRequirementIds.length === 0
    )
  ) {
    fail(
      "approved stable-requirement impact requires explicit promoted disposition, promotion decision, and requirement IDs",
    );
  }
  if (
    disposition === "promoted" &&
    promotion === null
  ) {
    fail(
      "promoted research requires an explicit promotion decision",
    );
  }
  if (
    normalizedSource.sourceClass === "navigator" &&
    disposition === "promoted" &&
    promotion === null
  ) {
    fail(
      "Navigator concepts cannot be promoted implicitly",
    );
  }
  if (
    isCopyleftCodeLicense(
      normalizedSource.license,
    ) &&
    ![
      "concept-evidence",
      "rejected",
    ].includes(disposition) &&
    (promotion === null ||
      promotion.reuseAuthorization === null)
  ) {
    fail(
      "GPL/AGPL code remains concept evidence unless explicit reuse authorization is recorded",
    );
  }

  const normalized = {
    schemaVersion: 1,
    recordId: string(
      root.recordId,
      "recordId",
      { max: 256 },
    ),
    capturedAt: timestamp(
      root.capturedAt,
      "capturedAt",
    ),
    source: normalizedSource,
    evidence: normalizeEvidence(root.evidence),
    relevance: string(
      root.relevance,
      "relevance",
      { max: 20_000 },
    ),
    disposition,
    reason: string(
      root.reason,
      "reason",
      { max: 20_000 },
    ),
    specImpact: {
      kind: impactKind,
      stableRequirementIds,
    },
    promotion,
  };

  const recordHash = createHash("sha256")
    .update(canonicalJson(normalized))
    .digest("hex");

  return {
    ...normalized,
    recordHash,
  };
}

export function serializeResearchRecord(input) {
  const normalized = normalizeResearchRecord(input);
  return canonicalJson(normalized) + "\n";
}

export function validateStoredResearchRecord(input) {
  const stored = record(input, "stored research record");
  const claimedHash = string(
    stored.recordHash,
    "recordHash",
    { max: 64 },
  );
  const withoutHash = { ...stored };
  delete withoutHash.recordHash;
  const normalized =
    normalizeResearchRecord(withoutHash);
  if (normalized.recordHash !== claimedHash) {
    fail(
      "recordHash does not match canonical research record contents",
    );
  }
  return normalized;
}
