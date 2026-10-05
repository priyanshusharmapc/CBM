import {
  evaluateCompletion,
  persistExecutionReport,
  type CompletionEvaluationInput,
  type ExecutionReport,
  type ObservedObjectState,
} from "./completion-evaluator.js";
import type {
  ArchiveWorkflowRunReport,
  WorkflowObjectExecution,
} from "./archive-workflows.js";
import type {
  ProductionArchiveRuntime,
} from "./production-archive-runtime.js";
import {
  buildArchiveSystemArtifacts,
} from "../interop/archive-system/index.js";
import {
  REQUIRED_TRANSACTION_ARTIFACT_ROLES,
  type RequiredTransactionArtifactRole,
  type TransactionCompletionState,
} from "../archive/conversation-transaction.js";
import type {
  SourceCompletenessState,
  SourceTrustClass,
} from "../ingest/source-trust.js";
import {
  reopenNormalizedBaseline,
} from "../render/raw-normalized-baseline.js";
import {
  forensicRunManifestPath,
  forensicRunSummaryPath,
  type ForensicRunManifest,
  type ForensicVerificationResult,
} from "../logging/forensic-logger.js";
import {
  sha256Bytes,
} from "../shared/sha256.js";
import {
  verifyCoreSourceOutput,
  type CoreVerificationResult,
} from "../verify/core-source-output-verifier.js";
import {
  verifyMarkdownFidelity,
  type MarkdownFidelityResult,
} from "../verify/markdown-fidelity-verifier.js";
import {
  verifyDocxPackage,
  type DocxPackageResult,
} from "../verify/docx-package-verifier.js";

export const PRODUCTION_COMPLETION_VERSION =
  "production-completion-1" as const;

const SOURCE_TRUST_CLASSES =
  new Set<SourceTrustClass>([
    "structured-complete",
    "structured-partial",
    "dom-fallback",
    "manual-recovery",
    "unknown",
  ]);
const COMPLETENESS_STATES =
  new Set<SourceCompletenessState>([
    "COMPLETE",
    "PARTIAL",
    "UNKNOWN",
  ]);

const REQUIRED_PATH_BY_ROLE:
  Readonly<
    Record<
      RequiredTransactionArtifactRole,
      string
    >
  > = Object.freeze({
    raw: "Raw Conversation.json",
    normalized:
      "Normalized Conversation.json",
    "standard-markdown":
      "Conversation.md",
    "standard-docx":
      "Conversation.docx",
    "full-fidelity-markdown":
      "Conversation - Full Fidelity.md",
    "full-fidelity-docx":
      "Conversation - Full Fidelity.docx",
  });

const VERIFIER_RECORD_PATH =
  "_record.json";

export interface ProductionCompletionInput {
  readonly runtime:
    ProductionArchiveRuntime;
  readonly workflow:
    ArchiveWorkflowRunReport;
  readonly startedAt: string;
  readonly endedAt: string;
  readonly sourceFallback:
    | {
        readonly trustClass:
          SourceTrustClass;
        readonly completenessState:
          SourceCompletenessState;
      }
    | null;
  readonly forensicManifest:
    ForensicRunManifest;
  readonly forensicVerification:
    ForensicVerificationResult;
}

export interface ProductionCompletionResult {
  readonly version:
    typeof PRODUCTION_COMPLETION_VERSION;
  readonly report:
    ExecutionReport;
  readonly artifact:
    Awaited<
      ReturnType<
        typeof persistExecutionReport
      >
    >;
}

interface VerifiedConversation {
  readonly core:
    CoreVerificationResult;
  readonly markdown:
    MarkdownFidelityResult;
  readonly docx:
    DocxPackageResult;
  readonly outputPresence:
    Readonly<
      Record<
        RequiredTransactionArtifactRole,
        boolean
      >
    >;
  readonly attachmentIds:
    readonly string[];
  readonly attachmentPresent:
    ReadonlyMap<string, boolean>;
  readonly filesystemIssueCount: number;
}

function rootPath(
  canonicalRelpath: string,
): string {
  return canonicalRelpath.replace(
    /\/+$/,
    "",
  );
}

function sourceState(input: {
  readonly sourceClass:
    string | null;
  readonly completenessState:
    string;
  readonly fallback:
    ProductionCompletionInput["sourceFallback"];
}): {
  readonly trustClass:
    SourceTrustClass;
  readonly completenessState:
    SourceCompletenessState;
} {
  const trust =
    SOURCE_TRUST_CLASSES.has(
      input.sourceClass as SourceTrustClass,
    )
      ? input.sourceClass as SourceTrustClass
      : input.fallback?.trustClass ??
        "unknown";
  const completeness =
    COMPLETENESS_STATES.has(
      input.completenessState as SourceCompletenessState,
    )
      ? input.completenessState as SourceCompletenessState
      : input.fallback?.completenessState ??
        "UNKNOWN";
  return Object.freeze({
    trustClass: trust,
    completenessState:
      completeness,
  });
}

async function readFile(
  runtime: ProductionArchiveRuntime,
  path: string,
  maxBytes =
    512 * 1024 * 1024,
): Promise<Uint8Array | null> {
  if (
    !(await runtime.filesystem.fileExists(
      path,
    ))
  ) {
    return null;
  }
  return runtime.filesystem.readAllBytes(
    path,
    { maxBytes },
  );
}

async function verifyConversation(
  runtime: ProductionArchiveRuntime,
  conversationId: string,
): Promise<VerifiedConversation | null> {
  const state =
    await runtime.worker.client
      .productionConversationState(
        conversationId,
      );
  if (state === null) {
    return null;
  }
  const root =
    rootPath(
      state.canonicalRelpath,
    );
  const pathMap = {
    "Raw Conversation.json":
      root +
      "/Raw Conversation.json",
    "Normalized Conversation.json":
      root +
      "/Normalized Conversation.json",
    "_record.json":
      root +
      "/_record.json",
    "Conversation.md":
      root +
      "/Conversation.md",
    "Conversation - Full Fidelity.md":
      root +
      "/Conversation - Full Fidelity.md",
    "Conversation.docx":
      root +
      "/Conversation.docx",
    "Conversation - Full Fidelity.docx":
      root +
      "/Conversation - Full Fidelity.docx",
  } as const;

  const entries =
    await Promise.all(
      Object.entries(pathMap).map(
        async ([relativePath, path]) =>
          [
            relativePath,
            await readFile(
              runtime,
              path,
            ),
          ] as const,
      ),
    );
  const artifactBytes =
    entries
      .filter(
        (
          entry,
        ): entry is readonly [
          string,
          Uint8Array,
        ] => entry[1] !== null,
      )
      .map(
        ([relativePath, bytes]) => ({
          relativePath,
          bytes,
        }),
      );

  const source =
    sourceState({
      sourceClass:
        state.sourceClass,
      completenessState:
        state.completenessState,
      fallback: null,
    });

  const core =
    await verifyCoreSourceOutput({
      artifacts:
        artifactBytes,
      sourceCompleteness: {
        completenessState:
          source.completenessState,
        trustClass:
          source.trustClass,
        paginationProof: null,
      },
    });

  const normalizedBytes =
    entries.find(
      ([path]) =>
        path ===
        "Normalized Conversation.json",
    )?.[1] ?? null;
  if (normalizedBytes === null) {
    return Object.freeze({
      core,
      markdown: Object.freeze({
        schemaVersion: 1,
        verifier: "T039",
        verifierVersion:
          "t039-1",
        independentOfProducer: true,
        producerSuccessIsVerifierSuccess:
          false,
        parser:
          "unified/remark-parse+remark-gfm",
        parserPackages:
          Object.freeze([]),
        docxPackageVerifierImplemented:
          false,
        completionAuthority: false,
        disposition: "fail",
        passCount: 0,
        warnCount: 0,
        failCount: 1,
        checks: Object.freeze([]),
        cleanFidelityAllowed: false,
      }) as MarkdownFidelityResult,
      docx: Object.freeze({
        schemaVersion: 1,
        verifier: "T040",
        verifierVersion:
          "t040-1",
        independentOfProducer: true,
        producerSuccessIsVerifierSuccess:
          false,
        usesCoreVisibleTextScan:
          false,
        semanticParser:
          "mammoth",
        reader:
          "docx-preview",
        packages:
          Object.freeze([]),
        hostReaders: {
          microsoftWordCompatible:
            "docx-preview",
          libreOffice:
            "not-executed",
          googleDocs:
            "not-executed",
        },
        completionAuthority: false,
        disposition: "fail",
        passCount: 0,
        warnCount: 0,
        failCount: 1,
        checks: Object.freeze([]),
        cleanFidelityAllowed: false,
      }) as DocxPackageResult,
      outputPresence:
        Object.freeze(
          Object.fromEntries(
            REQUIRED_TRANSACTION_ARTIFACT_ROLES.map(
              (role) => [
                role,
                entries.some(
                  ([path, bytes]) =>
                    path ===
                      REQUIRED_PATH_BY_ROLE[
                        role
                      ] &&
                    bytes !== null,
                ),
              ],
            ),
          ) as Record<
            RequiredTransactionArtifactRole,
            boolean
          >,
        ),
      attachmentIds:
        Object.freeze([]),
      attachmentPresent:
        new Map<string, boolean>(),
      filesystemIssueCount: 1,
    });
  }

  const normalized =
    reopenNormalizedBaseline(
      normalizedBytes,
    );
  const standardMarkdown =
    entries.find(
      ([path]) =>
        path ===
        "Conversation.md",
    )?.[1] ?? null;
  const fullMarkdown =
    entries.find(
      ([path]) =>
        path ===
        "Conversation - Full Fidelity.md",
    )?.[1] ?? null;
  const standardDocx =
    entries.find(
      ([path]) =>
        path ===
        "Conversation.docx",
    )?.[1] ?? null;
  const fullDocx =
    entries.find(
      ([path]) =>
        path ===
        "Conversation - Full Fidelity.docx",
    )?.[1] ?? null;

  const markdown =
    verifyMarkdownFidelity({
      conversation:
        normalized,
      title:
        state.displayTitle,
      documents:
        [
          ...(standardMarkdown === null
            ? []
            : [
                {
                  profile:
                    "standard" as const,
                  bytes:
                    standardMarkdown,
                },
              ]),
          ...(fullMarkdown === null
            ? []
            : [
                {
                  profile:
                    "full-fidelity" as const,
                  bytes:
                    fullMarkdown,
                },
              ]),
        ],
    });
  const docx =
    await verifyDocxPackage({
      conversation:
        normalized,
      title:
        state.displayTitle,
      documents:
        [
          ...(standardDocx === null
            ? []
            : [
                {
                  profile:
                    "standard" as const,
                  bytes:
                    standardDocx,
                },
              ]),
          ...(fullDocx === null
            ? []
            : [
                {
                  profile:
                    "full-fidelity" as const,
                  bytes:
                    fullDocx,
                },
              ]),
        ],
    });

  const attachments =
    await runtime.worker.client
      .productionConversationAttachments(
        conversationId,
      );
  const attachmentPresent =
    new Map<string, boolean>();
  let filesystemIssueCount = 0;
  for (const attachment of attachments) {
    const bytes =
      await readFile(
        runtime,
        attachment.relpath,
        Math.max(
          attachment.byteSize,
          1,
        ),
      );
    const present =
      bytes !== null &&
      bytes.byteLength ===
        attachment.byteSize &&
      sha256Bytes(bytes) ===
        attachment.sha256;
    attachmentPresent.set(
      attachment.assetId,
      present,
    );
    if (!present) {
      filesystemIssueCount += 1;
    }
  }

  const outputPresence =
    Object.freeze(
      Object.fromEntries(
        REQUIRED_TRANSACTION_ARTIFACT_ROLES.map(
          (role) => [
            role,
            entries.some(
              ([path, bytes]) =>
                path ===
                  REQUIRED_PATH_BY_ROLE[
                    role
                  ] &&
                bytes !== null,
            ),
          ],
        ),
      ) as Record<
        RequiredTransactionArtifactRole,
        boolean
      >,
    );
  filesystemIssueCount +=
    Object.values(
      outputPresence,
    ).filter(
      (present) => !present,
    ).length;

  return Object.freeze({
    core,
    markdown,
    docx,
    outputPresence,
    attachmentIds:
      Object.freeze(
        attachments.map(
          (attachment) =>
            attachment.assetId,
        ),
      ),
    attachmentPresent,
    filesystemIssueCount,
  });
}

function resultState(
  execution:
    WorkflowObjectExecution,
): ObservedObjectState {
  if (
    execution.kind ===
    "engine-failure"
  ) {
    return "failed";
  }
  switch (
    execution.result
      .terminalDisposition
  ) {
    case "COMMITTED":
    case "UNCHANGED":
      return "complete";
    case "REJECTED":
      return "partial";
    case "UNAVAILABLE":
      return "unavailable";
    case "FAILED":
      return "failed";
  }
}

function transactionState(
  execution:
    WorkflowObjectExecution,
  hasAcceptedState: boolean,
): TransactionCompletionState {
  if (
    execution.kind ===
    "engine-result" &&
    execution.result
      .transactionState !== null
  ) {
    return execution.result
      .transactionState;
  }
  return hasAcceptedState
    ? "COMMITTED"
    : "MISSING";
}

async function archiveSystemIntegrity(
  runtime: ProductionArchiveRuntime,
): Promise<{
  readonly reconciled: boolean;
  readonly integrityReconciled: boolean;
  readonly issueCount: number;
}> {
  let issueCount = 0;
  for (
    const artifact of
      buildArchiveSystemArtifacts()
  ) {
    const bytes =
      await readFile(
        runtime,
        artifact.path,
        8 * 1024 * 1024,
      );
    if (bytes === null) {
      issueCount += 1;
      continue;
    }
    const text =
      new TextDecoder().decode(bytes);
    if (
      text !==
      artifact.content
    ) {
      issueCount += 1;
    }
  }
  return Object.freeze({
    reconciled:
      issueCount === 0,
    integrityReconciled:
      issueCount === 0,
    issueCount,
  });
}

function accounting(
  workflow:
    ArchiveWorkflowRunReport,
): CompletionEvaluationInput["accounting"] {
  let newCount = 0;
  let changedCount = 0;
  let repairCount = 0;
  let acceptedIncrementCount = 0;
  for (
    const execution of
      workflow.objectExecutions
  ) {
    if (
      execution.kind !==
      "engine-result" ||
      execution.result
        .terminalDisposition !==
        "COMMITTED"
    ) {
      continue;
    }
    switch (
      execution.result
        .comparisonDisposition
    ) {
      case "NEW_OBJECT":
        newCount += 1;
        break;
      case "PROCEED_REPAIR":
        changedCount += 1;
        repairCount += 1;
        break;
      case "PROCEED_INCREMENT":
        changedCount += 1;
        acceptedIncrementCount += 1;
        break;
      default:
        changedCount += 1;
        break;
    }
  }
  return Object.freeze({
    newCount,
    changedCount,
    unchangedCount:
      workflow.summary.unchanged,
    repairCount,
    rejectedCount:
      workflow.summary.rejected,
    acceptedIncrementCount,
  });
}

export async function finalizeProductionCompletion(
  input: ProductionCompletionInput,
): Promise<ProductionCompletionResult> {
  const selectedObjects:
    CompletionEvaluationInput["selectedObjects"] =
    [];
  const sourceContent:
    CompletionEvaluationInput["sourceContent"] =
    [];
  const assets:
    CompletionEvaluationInput["assets"] =
    [];
  const outputs:
    CompletionEvaluationInput["outputs"] =
    [];
  const verifiers:
    CompletionEvaluationInput["verifiers"] =
    [];
  const markdownFidelityEvidence:
    NonNullable<
      CompletionEvaluationInput[
        "markdownFidelityEvidence"
      ]
    > = [];
  const docxPackageEvidence:
    NonNullable<
      CompletionEvaluationInput[
        "docxPackageEvidence"
      ]
    > = [];
  const transactions:
    CompletionEvaluationInput["transactions"] =
    [];
  const conversationIds:
    string[] = [];
  const attachmentIds =
    new Set<string>();
  let filesystemIssueCount = 0;

  for (
    const execution of
      input.workflow
        .objectExecutions
  ) {
    const conversationId =
      String(
        execution.selection
          .conversationId,
      );
    conversationIds.push(
      conversationId,
    );
    const verified =
      await verifyConversation(
        input.runtime,
        conversationId,
      );
    const state =
      await input.runtime.worker.client
        .productionConversationState(
          conversationId,
        );
    const observed =
      resultState(execution);
    selectedObjects.push({
      objectId:
        conversationId,
      kind: "conversation",
      observedState:
        observed,
    });

    const source =
      state === null
        ? input.sourceFallback ??
          {
            trustClass:
              "unknown" as const,
            completenessState:
              "UNKNOWN" as const,
          }
        : sourceState({
            sourceClass:
              state.sourceClass,
            completenessState:
              state.completenessState,
            fallback:
              input.sourceFallback,
          });
    sourceContent.push({
      objectId:
        conversationId,
      sourceCompleteness:
        source.completenessState,
      trustClass:
        source.trustClass,
      contentState:
        observed === "complete"
          ? verified?.core
              .completenessPassed ===
              true
            ? "complete"
            : "partial"
          : observed === "failed"
            ? "failed"
            : observed ===
                "unavailable"
              ? "missing"
              : "partial",
      rendererSucceeded:
        verified !== null,
    });

    for (
      const role of
        REQUIRED_TRANSACTION_ARTIFACT_ROLES
    ) {
      outputs.push({
        objectId:
          conversationId,
        role,
        presence:
          verified?.outputPresence[
            role
          ] === true
            ? "present"
            : "missing",
        producerSucceeded:
          verified !== null,
      });
    }

    verifiers.push({
      objectId:
        conversationId,
      core:
        verified?.core ??
        null,
      producerVerificationStatus:
        null,
    });
    if (verified !== null) {
      markdownFidelityEvidence.push({
        objectId:
          conversationId,
        evidence: {
          verifier: "T039",
          independentOfProducer:
            true,
          disposition:
            verified.markdown
              .disposition,
          failCount:
            verified.markdown
              .failCount,
          warnCount:
            verified.markdown
              .warnCount,
          cleanFidelityAllowed:
            verified.markdown
              .cleanFidelityAllowed,
        },
      });
      docxPackageEvidence.push({
        objectId:
          conversationId,
        evidence: {
          verifier: "T040",
          independentOfProducer:
            true,
          disposition:
            verified.docx
              .disposition,
          failCount:
            verified.docx
              .failCount,
          warnCount:
            verified.docx
              .warnCount,
          cleanFidelityAllowed:
            verified.docx
              .cleanFidelityAllowed,
        },
      });
      for (
        const assetId of
          verified.attachmentIds
      ) {
        if (
          attachmentIds.has(
            assetId,
          )
        ) {
          continue;
        }
        attachmentIds.add(
          assetId,
        );
        const present =
          verified.attachmentPresent
            .get(assetId) ===
          true;
        selectedObjects.push({
          objectId:
            assetId,
          kind: "attachment",
          observedState:
            present
              ? "complete"
              : "unavailable",
        });
        assets.push({
          objectId:
            assetId,
          state:
            present
              ? "present"
              : "missing",
        });
      }
      filesystemIssueCount +=
        verified
          .filesystemIssueCount;
    }

    transactions.push({
      objectId:
        conversationId,
      state:
        transactionState(
          execution,
          state !== null,
        ),
    });
  }

  const indexValidation =
    await input.runtime.worker.client
      .validate();
  const indexBytes =
    await input.runtime
      .currentIndexBytes();
  const inspected =
    await input.runtime.worker.client
      .inspect(indexBytes);
  const system =
    await archiveSystemIntegrity(
      input.runtime,
    );
  filesystemIssueCount +=
    system.issueCount;

  const collisionFailure =
    input.workflow.objectExecutions
      .some(
        (execution) =>
          execution.kind ===
            "engine-failure" &&
          /collision/i.test(
            execution.errorMessage,
          ),
      );

  const report =
    evaluateCompletion({
      runId:
        input.workflow.runId,
      mode:
        input.workflow.mode,
      scope: {
        description:
          "production local/manual " +
          input.workflow.mode,
        conversationIds:
          Object.freeze(
            [...conversationIds],
          ),
        attachmentIds:
          Object.freeze(
            [...attachmentIds],
          ),
        projectSourceIds:
          Object.freeze([]),
      },
      startedAt:
        input.startedAt,
      endedAt:
        input.endedAt,
      selectedObjects,
      sourceContent,
      assets,
      outputs,
      verifiers,
      markdownFidelityEvidence,
      docxPackageEvidence,
      transactions,
      logger: {
        health:
          input.forensicManifest
            .loggerHealth,
        state:
          input.forensicManifest
            .state,
        reconciled:
          input.forensicVerification
            .valid,
        lossTotal:
          input.forensicManifest
            .loss.total,
        summaryPath:
          forensicRunSummaryPath(
            input.workflow.runId,
          ),
        manifestPath:
          forensicRunManifestPath(
            input.workflow.runId,
          ),
      },
      problems:
        Object.freeze([]),
      indexValidation,
      indexState:
        inspected.state,
      filesystem: {
        healthy:
          filesystemIssueCount ===
          0,
        issueCount:
          filesystemIssueCount,
      },
      catalogManifest: {
        reconciled:
          system.reconciled,
        integrityReconciled:
          system.integrityReconciled,
      },
      accounting:
        accounting(
          input.workflow,
        ),
      collisions: {
        collisionCount:
          collisionFailure
            ? 1
            : 0,
        manuallyResolvedCount: 0,
        automaticallyVersionedCount:
          0,
        exactResultingPaths:
          Object.freeze([]),
        outcomes:
          Object.freeze([]),
      },
      unresolvedCollisionCount:
        collisionFailure
          ? 1
          : 0,
      workflowReport:
        input.workflow,
    });
  const artifact =
    await persistExecutionReport(
      input.runtime.filesystem,
      report,
    );
  return Object.freeze({
    version:
      PRODUCTION_COMPLETION_VERSION,
    report:
      artifact.report,
    artifact,
  });
}
