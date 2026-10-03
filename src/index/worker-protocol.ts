import type { ArchiveIndexValidation } from "./archive-index.js";
import type { ArchiveIndexProjectionBundle, ArchiveHierarchyRow } from "./projections.js";
import type { ArchiveIndexRebuildSnapshot } from "./rebuild.js";

export type ArchiveIndexWorkerRequest =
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
