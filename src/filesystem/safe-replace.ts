import type { ArchiveFileSystem } from "./file-system-access.js";
import { assertSafeArchiveRelativePath } from "./path-safety.js";

export interface SafeReplacePaths {
  readonly targetPath: string;
  readonly stagedPath: string;
  readonly previousPath: string;
}

export type SafeReplaceState =
  | "empty"
  | "stable-target"
  | "staged-new-target"
  | "staged-existing-target"
  | "recoverable-promotion"
  | "previous-only-recovery"
  | "ambiguous-residue";

export interface SafeReplaceInspection {
  readonly paths: SafeReplacePaths;
  readonly targetExists: boolean;
  readonly stagedExists: boolean;
  readonly previousExists: boolean;
  readonly state: SafeReplaceState;
}

export interface SafeReplacePromotionResult {
  readonly paths: SafeReplacePaths;
  readonly hadPreviousTarget: boolean;
  readonly recoveryEvidenceRetained: true;
  readonly callerMustVerifyBeforeCleanup: true;
}

export type SafeReplaceRecoveryAction =
  | "restore-previous"
  | "reapply-staged";

export class SafeReplaceError extends Error {
  readonly code:
    | "PATHS_NOT_DISTINCT"
    | "STAGE_ALREADY_EXISTS"
    | "STAGE_MISSING"
    | "RECOVERY_EVIDENCE_EXISTS"
    | "PREVIOUS_MISSING"
    | "RECOVERY_COPY_VERIFY_FAILED"
    | "PROMOTION_VERIFY_FAILED"
    | "RECOVERY_VERIFY_FAILED";

  constructor(code: SafeReplaceError["code"], message: string) {
    super(message);
    this.name = "SafeReplaceError";
    this.code = code;
  }
}

export function safeReplacePaths(
  targetPath: string,
  overrides: {
    readonly stagedPath?: string;
    readonly previousPath?: string;
  } = {},
): SafeReplacePaths {
  assertSafeArchiveRelativePath(targetPath);
  const stagedPath =
    overrides.stagedPath ?? targetPath + ".next";
  const previousPath =
    overrides.previousPath ?? targetPath + ".prev";

  assertSafeArchiveRelativePath(stagedPath);
  assertSafeArchiveRelativePath(previousPath);

  const unique = new Set([
    targetPath,
    stagedPath,
    previousPath,
  ]);
  if (unique.size !== 3) {
    throw new SafeReplaceError(
      "PATHS_NOT_DISTINCT",
      "target, staged, and previous paths must be distinct",
    );
  }

  return Object.freeze({
    targetPath,
    stagedPath,
    previousPath,
  });
}

export async function inspectSafeReplace(
  filesystem: ArchiveFileSystem,
  paths: SafeReplacePaths,
): Promise<SafeReplaceInspection> {
  const [targetExists, stagedExists, previousExists] =
    await Promise.all([
      filesystem.fileExists(paths.targetPath),
      filesystem.fileExists(paths.stagedPath),
      filesystem.fileExists(paths.previousPath),
    ]);

  let state: SafeReplaceState;
  if (!targetExists && !stagedExists && !previousExists) {
    state = "empty";
  } else if (
    targetExists &&
    !stagedExists &&
    !previousExists
  ) {
    state = "stable-target";
  } else if (
    !targetExists &&
    stagedExists &&
    !previousExists
  ) {
    state = "staged-new-target";
  } else if (
    targetExists &&
    stagedExists &&
    !previousExists
  ) {
    state = "staged-existing-target";
  } else if (
    targetExists &&
    stagedExists &&
    previousExists
  ) {
    state = "recoverable-promotion";
  } else if (
    !targetExists &&
    !stagedExists &&
    previousExists
  ) {
    state = "previous-only-recovery";
  } else {
    state = "ambiguous-residue";
  }

  return Object.freeze({
    paths,
    targetExists,
    stagedExists,
    previousExists,
    state,
  });
}

export async function stageReplacement(
  filesystem: ArchiveFileSystem,
  paths: SafeReplacePaths,
  chunks: AsyncIterable<Uint8Array> | Iterable<Uint8Array>,
): Promise<void> {
  const inspection = await inspectSafeReplace(
    filesystem,
    paths,
  );
  if (inspection.stagedExists) {
    throw new SafeReplaceError(
      "STAGE_ALREADY_EXISTS",
      "staged replacement evidence already exists",
    );
  }

  await filesystem.writeChunks(paths.stagedPath, chunks);
}

export async function promoteStagedReplacement(
  filesystem: ArchiveFileSystem,
  paths: SafeReplacePaths,
): Promise<SafeReplacePromotionResult> {
  const inspection = await inspectSafeReplace(
    filesystem,
    paths,
  );

  if (!inspection.stagedExists) {
    throw new SafeReplaceError(
      "STAGE_MISSING",
      "cannot promote without a staged replacement",
    );
  }

  if (inspection.previousExists) {
    throw new SafeReplaceError(
      "RECOVERY_EVIDENCE_EXISTS",
      "previous recovery evidence already exists; reconcile before promotion",
    );
  }

  if (inspection.targetExists) {
    await filesystem.copyFile(
      paths.targetPath,
      paths.previousPath,
      { overwrite: false },
    );
    if (
      !(await filesystem.filesEqual(
        paths.targetPath,
        paths.previousPath,
      ))
    ) {
      throw new SafeReplaceError(
        "RECOVERY_COPY_VERIFY_FAILED",
        "prior accepted target snapshot did not verify before replacement",
      );
    }
  }

  await filesystem.copyFile(
    paths.stagedPath,
    paths.targetPath,
    { overwrite: true },
  );
  if (
    !(await filesystem.filesEqual(
      paths.stagedPath,
      paths.targetPath,
    ))
  ) {
    throw new SafeReplaceError(
      "PROMOTION_VERIFY_FAILED",
      "promoted target did not verify against staged evidence",
    );
  }

  return Object.freeze({
    paths,
    hadPreviousTarget: inspection.targetExists,
    recoveryEvidenceRetained: true,
    callerMustVerifyBeforeCleanup: true,
  });
}

export async function recoverSafeReplace(
  filesystem: ArchiveFileSystem,
  paths: SafeReplacePaths,
  action: SafeReplaceRecoveryAction,
): Promise<void> {
  const inspection = await inspectSafeReplace(
    filesystem,
    paths,
  );

  if (action === "restore-previous") {
    if (!inspection.previousExists) {
      throw new SafeReplaceError(
        "PREVIOUS_MISSING",
        "previous recovery evidence is unavailable",
      );
    }
    await filesystem.copyFile(
      paths.previousPath,
      paths.targetPath,
      { overwrite: true },
    );
    if (
      !(await filesystem.filesEqual(
        paths.previousPath,
        paths.targetPath,
      ))
    ) {
      throw new SafeReplaceError(
        "RECOVERY_VERIFY_FAILED",
        "restored target did not verify against previous recovery evidence",
      );
    }
    return;
  }

  if (!inspection.stagedExists) {
    throw new SafeReplaceError(
      "STAGE_MISSING",
      "staged recovery evidence is unavailable",
    );
  }

  await filesystem.copyFile(
    paths.stagedPath,
    paths.targetPath,
    { overwrite: true },
  );
  if (
    !(await filesystem.filesEqual(
      paths.stagedPath,
      paths.targetPath,
    ))
  ) {
    throw new SafeReplaceError(
      "RECOVERY_VERIFY_FAILED",
      "reapplied target did not verify against staged recovery evidence",
    );
  }
}

export async function cleanupSafeReplaceEvidence(
  filesystem: ArchiveFileSystem,
  paths: SafeReplacePaths,
  options: {
    readonly removeStaged: boolean;
    readonly removePrevious: boolean;
  },
): Promise<void> {
  if (options.removeStaged) {
    await filesystem.removeFile(paths.stagedPath);
  }
  if (options.removePrevious) {
    await filesystem.removeFile(paths.previousPath);
  }
}
