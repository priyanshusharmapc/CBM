import type {
  ArchiveIndexState,
  ArchiveIndexValidation,
} from "./archive-index.js";
import type {
  CandidateDerivativeIndexBinding,
} from "../application/downstream-regeneration.js";
import type {
  AcceptedAttachmentIndexBinding,
} from "../archive/attachment-store.js";
import type {
  RecordAcceptedRevisionLedgerInput,
  RecordInitialAcceptedRevisionInput,
  RecordRejectedCandidateInput,
  RecordUnchangedConversationCheckInput,
} from "./revision-ledger.js";
import type {
  ProductionArchiveRunFinish,
  ProductionArchiveRunScopeUpdate,
  ProductionArchiveRunStart,
  ProductionAttachmentIndexState,
  ProductionProjectSourceIndexInput,
  ProductionProjectSourceIndexState,
  ProductionRunHistoryEntry,
  ProductionRunItemAttemptSettlement,
  ProductionRunItemAttemptStart,
  ProductionRunItemAttemptState,
  ProductionConversationAttachmentEvidence,
  ProductionConversationIndexState,
  ProductionCompletionIndexEvidence,
  PersistProductionCollisionResolutionInput,
  IdenticalRawAttachmentCompletionInput,
  IdenticalRawAttachmentCompletionResult,
} from "./production-operations.js";
import type {
  ProblemOccurrenceInput,
  ProblemRecord,
  ProblemRecoveryInput,
} from "./problem-registry.js";
import type {
  SemanticWorkStatus,
} from "./semantic-work.js";
import type {
  RunForensicLogBinding,
} from "../logging/run-log-index.js";
import type {
  ResumableRunSnapshot,
} from "../application/manual-resume.js";
import type { ArchiveIndexProjectionBundle, ArchiveHierarchyRow } from "./projections.js";
import type { ArchiveIndexRebuildSnapshot } from "./rebuild.js";

export type ArchiveIndexWorkerRequest =
  | {
      readonly id: string;
      readonly type: "inspect";
      readonly databaseBytes: ArrayBuffer;
    }
  | {
      readonly id: string;
      readonly type: "initialize";
      readonly archiveUuid: string;
      readonly now: string;
      readonly databaseBytes?: ArrayBuffer;
    }
  | {
      readonly id: string;
      readonly type: "validate";
    }
  | {
      readonly id: string;
      readonly type: "rebuild";
      readonly snapshot: ArchiveIndexRebuildSnapshot;
    }
  | {
      readonly id: string;
      readonly type: "hierarchy";
    }
  | {
      readonly id: string;
      readonly type: "projections";
    }
  | {
      readonly id: string;
      readonly type: "export";
    }
  | {
      readonly id: string;
      readonly type: "production-start-run";
      readonly input: ProductionArchiveRunStart;
    }
  | {
      readonly id: string;
      readonly type: "production-update-run-scope";
      readonly input: ProductionArchiveRunScopeUpdate;
    }
  | {
      readonly id: string;
      readonly type: "production-finish-run";
      readonly input: ProductionArchiveRunFinish;
    }
  | {
      readonly id: string;
      readonly type: "production-start-run-item-attempt";
      readonly input: ProductionRunItemAttemptStart;
    }
  | {
      readonly id: string;
      readonly type: "production-settle-run-item-attempt";
      readonly input: ProductionRunItemAttemptSettlement;
    }
  | {
      readonly id: string;
      readonly type: "production-bind-forensic-log";
      readonly runId: string;
    }
  | {
      readonly id: string;
      readonly type: "production-recent-runs";
      readonly limit: number;
    }
  | {
      readonly id: string;
      readonly type: "production-run-failure-ids";
      readonly runId: string;
    }
  | {
      readonly id: string;
      readonly type: "production-resumable-runs";
    }
  | {
      readonly id: string;
      readonly type: "production-conversation-state";
      readonly conversationId: string;
    }
  | {
      readonly id: string;
      readonly type: "production-completion-evidence";
      readonly runId: string;
      readonly conversationId: string;
    }
  | {
      readonly id: string;
      readonly type: "production-attachment-state";
      readonly assetId: string;
    }
  | {
      readonly id: string;
      readonly type: "production-upsert-project-source";
      readonly input:
        ProductionProjectSourceIndexInput;
    }
  | {
      readonly id: string;
      readonly type: "production-project-source-state";
      readonly sourceId: string;
    }
  | {
      readonly id: string;
      readonly type: "production-conversation-attachments";
      readonly conversationId: string;
    }
  | {
      readonly id: string;
      readonly type: "production-problems";
      readonly runId: string;
      readonly conversationIds:
        readonly string[];
    }
  | {
      readonly id: string;
      readonly type: "production-record-problem";
      readonly input:
        ProblemOccurrenceInput;
    }
  | {
      readonly id: string;
      readonly type: "production-recover-problem";
      readonly input:
        ProblemRecoveryInput;
    }
  | {
      readonly id: string;
      readonly type: "production-set-problem-state";
      readonly problemId: string;
      readonly state: "DEFERRED" | "USER_REVIEWED";
    }
  | {
      readonly id: string;
      readonly type: "production-semantic-statuses";
      readonly conversationIds:
        readonly string[];
    }
  | {
      readonly id: string;
      readonly type: "production-record-collision";
      readonly input:
        PersistProductionCollisionResolutionInput;
    }
  | {
      readonly id: string;
      readonly type: "production-collisions";
      readonly runId: string;
    }
  | {
      readonly id: string;
      readonly type: "production-initial-acceptance";
      readonly input: RecordInitialAcceptedRevisionInput;
      readonly derivatives: CandidateDerivativeIndexBinding;
      readonly attachments:
        readonly AcceptedAttachmentIndexBinding[];
    }
  | {
      readonly id: string;
      readonly type: "production-changed-acceptance";
      readonly input: RecordAcceptedRevisionLedgerInput;
      readonly derivatives: CandidateDerivativeIndexBinding;
      readonly attachments:
        readonly AcceptedAttachmentIndexBinding[];
    }
  | {
      readonly id: string;
      readonly type: "production-unchanged";
      readonly input: RecordUnchangedConversationCheckInput;
    }
  | {
      readonly id: string;
      readonly type: "production-bind-current-derivatives";
      readonly derivatives: CandidateDerivativeIndexBinding;
    }
  | {
      readonly id: string;
      readonly type: "production-identical-raw-attachment-completion";
      readonly input: IdenticalRawAttachmentCompletionInput;
      readonly attachments:
        readonly AcceptedAttachmentIndexBinding[];
    }
  | {
      readonly id: string;
      readonly type: "production-rejected";
      readonly input: RecordRejectedCandidateInput;
    }
  | {
      readonly id: string;
      readonly type: "close";
    };

export interface ArchiveIndexWorkerError {
  readonly name: string;
  readonly message: string;
  readonly code?: string;
}

export type ArchiveIndexWorkerSuccess =
  | {
      readonly id: string;
      readonly ok: true;
      readonly type: "inspect";
      readonly result: {
        readonly state: ArchiveIndexState | null;
        readonly validation: ArchiveIndexValidation;
      };
    }
  | {
      readonly id: string;
      readonly ok: true;
      readonly type: "initialize";
      readonly result: ArchiveIndexValidation;
    }
  | {
      readonly id: string;
      readonly ok: true;
      readonly type: "validate";
      readonly result: ArchiveIndexValidation;
    }
  | {
      readonly id: string;
      readonly ok: true;
      readonly type: "rebuild";
      readonly result: ArchiveIndexValidation;
    }
  | {
      readonly id: string;
      readonly ok: true;
      readonly type: "hierarchy";
      readonly result: readonly ArchiveHierarchyRow[];
    }
  | {
      readonly id: string;
      readonly ok: true;
      readonly type: "projections";
      readonly result: ArchiveIndexProjectionBundle;
    }
  | {
      readonly id: string;
      readonly ok: true;
      readonly type: "export";
      readonly result: {
        readonly databaseBytes: ArrayBuffer;
      };
    }
  | {
      readonly id: string;
      readonly ok: true;
      readonly type: "production-start-run";
      readonly result: ArchiveIndexState;
    }
  | {
      readonly id: string;
      readonly ok: true;
      readonly type: "production-update-run-scope";
      readonly result: ArchiveIndexState;
    }
  | {
      readonly id: string;
      readonly ok: true;
      readonly type: "production-finish-run";
      readonly result: ArchiveIndexState;
    }
  | {
      readonly id: string;
      readonly ok: true;
      readonly type: "production-start-run-item-attempt";
      readonly result: ProductionRunItemAttemptState;
    }
  | {
      readonly id: string;
      readonly ok: true;
      readonly type: "production-settle-run-item-attempt";
      readonly result: ProductionRunItemAttemptState;
    }
  | {
      readonly id: string;
      readonly ok: true;
      readonly type: "production-bind-forensic-log";
      readonly result:
        RunForensicLogBinding;
    }
  | {
      readonly id: string;
      readonly ok: true;
      readonly type: "production-recent-runs";
      readonly result:
        readonly ProductionRunHistoryEntry[];
    }
  | {
      readonly id: string;
      readonly ok: true;
      readonly type: "production-run-failure-ids";
      readonly result: readonly string[];
    }
  | {
      readonly id: string;
      readonly ok: true;
      readonly type: "production-resumable-runs";
      readonly result:
        readonly ResumableRunSnapshot[];
    }
  | {
      readonly id: string;
      readonly ok: true;
      readonly type: "production-conversation-state";
      readonly result:
        ProductionConversationIndexState | null;
    }
  | {
      readonly id: string;
      readonly ok: true;
      readonly type: "production-completion-evidence";
      readonly result:
        ProductionCompletionIndexEvidence;
    }
  | {
      readonly id: string;
      readonly ok: true;
      readonly type: "production-attachment-state";
      readonly result:
        ProductionAttachmentIndexState | null;
    }
  | {
      readonly id: string;
      readonly ok: true;
      readonly type: "production-upsert-project-source";
      readonly result:
        ProductionProjectSourceIndexState;
    }
  | {
      readonly id: string;
      readonly ok: true;
      readonly type: "production-project-source-state";
      readonly result:
        ProductionProjectSourceIndexState | null;
    }
  | {
      readonly id: string;
      readonly ok: true;
      readonly type: "production-conversation-attachments";
      readonly result:
        readonly ProductionConversationAttachmentEvidence[];
    }
  | {
      readonly id: string;
      readonly ok: true;
      readonly type: "production-problems";
      readonly result:
        readonly ProblemRecord[];
    }
  | {
      readonly id: string;
      readonly ok: true;
      readonly type: "production-record-problem";
      readonly result:
        ProblemRecord;
    }
  | {
      readonly id: string;
      readonly ok: true;
      readonly type: "production-recover-problem";
      readonly result:
        ProblemRecord;
    }
  | {
      readonly id: string;
      readonly ok: true;
      readonly type: "production-set-problem-state";
      readonly result:
        ProblemRecord;
    }
  | {
      readonly id: string;
      readonly ok: true;
      readonly type: "production-semantic-statuses";
      readonly result:
        readonly SemanticWorkStatus[];
    }
  | {
      readonly id: string;
      readonly ok: true;
      readonly type: "production-record-collision";
      readonly result: {
        readonly persisted: true;
      };
    }
  | {
      readonly id: string;
      readonly ok: true;
      readonly type: "production-collisions";
      readonly result:
        readonly import("../archive/collision-resolver.js").CollisionResolutionRecord[];
    }
  | {
      readonly id: string;
      readonly ok: true;
      readonly type: "production-initial-acceptance";
      readonly result: {
        readonly revisionNumber: 1;
        readonly transactionState: "COMMITTED";
      };
    }
  | {
      readonly id: string;
      readonly ok: true;
      readonly type: "production-changed-acceptance";
      readonly result: {
        readonly revisionNumber: number;
        readonly transactionState: "COMMITTED";
      };
    }
  | {
      readonly id: string;
      readonly ok: true;
      readonly type: "production-unchanged";
      readonly result: {
        readonly acceptedRevisionNumber: number;
        readonly syncCheckCount: number;
      };
    }
  | {
      readonly id: string;
      readonly ok: true;
      readonly type: "production-bind-current-derivatives";
      readonly result: {
        readonly revisionNumber: number;
        readonly outputFormatVersion: number;
      };
    }
  | {
      readonly id: string;
      readonly ok: true;
      readonly type: "production-identical-raw-attachment-completion";
      readonly result: IdenticalRawAttachmentCompletionResult;
    }
  | {
      readonly id: string;
      readonly ok: true;
      readonly type: "production-rejected";
      readonly result: {
        readonly acceptedRevisionNumber: number;
        readonly rejectedCandidateCount: number;
      };
    }
  | {
      readonly id: string;
      readonly ok: true;
      readonly type: "close";
      readonly result: {
        readonly closed: true;
      };
    };

export interface ArchiveIndexWorkerFailure {
  readonly id: string;
  readonly ok: false;
  readonly type: ArchiveIndexWorkerRequest["type"];
  readonly error: ArchiveIndexWorkerError;
}

export type ArchiveIndexWorkerResponse =
  | ArchiveIndexWorkerSuccess
  | ArchiveIndexWorkerFailure;
