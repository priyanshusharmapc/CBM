/**
 * Round 4 (T029 / SF-4): operator-triggered export of the content-free
 * Compatibility/Troubleshooting Bundle. The bundle builder already enforces
 * the privacy contract; this module only gathers coarse runtime facts and
 * applies a final secret-pattern scrub as defense in depth before the JSON
 * leaves memory.
 */
import {
  ARCHIVE_CONTRACT_VERSION,
  ARCHIVE_SCHEMA_CATALOG_VERSION,
  SEMANTIC_SCHEMA_VERSION,
} from "../interop/archive-system/model.js";
import {
  buildCompatibilityTroubleshootingBundle,
  serializeTroubleshootingBundle,
  type DiagnosticCorrelationInput,
  type DiagnosticMetricInput,
} from "./troubleshooting-bundle.js";

export const TROUBLESHOOTING_EXPORT_DIRECTORY =
  "_logs/troubleshooting";

export interface RuntimeTroubleshootingInput {
  readonly generatedAt: string;
  readonly productVersion: string;
  readonly rawUserAgent: string;
  readonly userscriptManagerName: string;
  readonly userscriptManagerVersion: string;
  readonly capabilities: Readonly<Record<string, boolean>>;
  readonly diagnostics: readonly DiagnosticMetricInput[];
  readonly aggregateCounts: Readonly<Record<string, number>>;
  readonly loggerPersistenceFailures: number;
  readonly correlations: readonly DiagnosticCorrelationInput[];
  readonly pseudonymKey: string;
}

/** Patterns that must never appear in an exported bundle. */
export const TROUBLESHOOTING_SECRET_PATTERNS: readonly RegExp[] =
  Object.freeze([
    /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/giu,
    /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/gu,
    /\b(?:sk|pk|rk)-[A-Za-z0-9_-]{16,}/gu,
    /(?:__Secure-|__Host-)[A-Za-z0-9._-]+=[^\s";]+/gu,
    /(?:X-Amz-(?:Credential|Signature|Security-Token)|sig|signature|token|access_token|refresh_token|session|cookie|authorization)=([^\s"&]+)/giu,
    /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/gu,
  ]);

export function scrubTroubleshootingText(
  text: string,
): string {
  let output = text;
  for (const pattern of TROUBLESHOOTING_SECRET_PATTERNS) {
    output = output.replace(
      pattern,
      "[REDACTED]",
    );
  }
  return output;
}

export function buildRuntimeTroubleshootingExport(
  input: RuntimeTroubleshootingInput,
): { readonly fileName: string; readonly text: string } {
  const bundle =
    buildCompatibilityTroubleshootingBundle({
      generatedAt: input.generatedAt,
      productVersion: input.productVersion,
      archiveContractVersion:
        ARCHIVE_CONTRACT_VERSION,
      archiveSchemaVersion:
        ARCHIVE_SCHEMA_CATALOG_VERSION,
      semanticSchemaVersion:
        SEMANTIC_SCHEMA_VERSION,
      rawUserAgent: input.rawUserAgent,
      userscriptManager: {
        name: input.userscriptManagerName,
        version: input.userscriptManagerVersion,
      },
      capabilities: input.capabilities,
      endpointObservations: [],
      diagnostics: input.diagnostics,
      aggregateCounts: input.aggregateCounts,
      logger: {
        health:
          input.loggerPersistenceFailures > 0
            ? "DEGRADED"
            : "HEALTHY",
        loss: {
          preInit: 0,
          truncated: 0,
          persistence:
            input.loggerPersistenceFailures,
          index: 0,
          flush: 0,
          total:
            input.loggerPersistenceFailures,
        },
      },
      correlations: input.correlations,
      pseudonymKey: input.pseudonymKey,
    });
  const text = scrubTroubleshootingText(
    serializeTroubleshootingBundle(bundle),
  );
  return Object.freeze({
    fileName:
      "troubleshooting-bundle-" +
      input.generatedAt.replaceAll(/[:.]/gu, "-") +
      ".json",
    text,
  });
}
