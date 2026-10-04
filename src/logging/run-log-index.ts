
import {
  execute,
  queryRows,
  type SqliteDatabasePort,
} from "../index/archive-index.js";
import {
  forensicRunManifestPath,
  forensicRunSummaryPath,
} from "./forensic-logger.js";

export interface RunForensicLogBinding {
  readonly runId: string;
  readonly summaryPath: string;
  readonly manifestPath: string;
}

export class RunForensicLogIndexError extends Error {
  readonly code:
    | "INVALID_RUN_ID"
    | "RUN_NOT_FOUND"
    | "POST_WRITE_VALIDATION_FAILED";

  constructor(
    code: RunForensicLogIndexError["code"],
    message: string,
  ) {
    super(message);
    this.name = "RunForensicLogIndexError";
    this.code = code;
  }
}

function assertRunId(runId: string): void {
  if (!/^[A-Za-z0-9._-]{1,128}$/.test(runId)) {
    throw new RunForensicLogIndexError(
      "INVALID_RUN_ID",
      "runId must match [A-Za-z0-9._-]{1,128}",
    );
  }
}

export function bindRunForensicLogArtifacts(
  database: SqliteDatabasePort,
  runId: string,
): RunForensicLogBinding {
  assertRunId(runId);
  const exists = queryRows<{ run_id: string }>(
    database,
    "SELECT run_id FROM runs WHERE run_id = ?1",
    [runId],
  )[0];
  if (exists === undefined) {
    throw new RunForensicLogIndexError(
      "RUN_NOT_FOUND",
      "run must exist before forensic log artifacts are bound",
    );
  }

  const summaryPath = forensicRunSummaryPath(runId);
  const manifestPath = forensicRunManifestPath(runId);

  execute(
    database,
    "UPDATE runs SET summary_relpath = ?1, forensic_manifest_relpath = ?2 WHERE run_id = ?3",
    [summaryPath, manifestPath, runId],
  );

  const row = queryRows<{
    summary_relpath: string | null;
    forensic_manifest_relpath: string | null;
  }>(
    database,
    "SELECT summary_relpath, forensic_manifest_relpath FROM runs WHERE run_id = ?1",
    [runId],
  )[0];

  if (
    row?.summary_relpath !== summaryPath ||
    row.forensic_manifest_relpath !== manifestPath
  ) {
    throw new RunForensicLogIndexError(
      "POST_WRITE_VALIDATION_FAILED",
      "run forensic log artifact binding did not read back exactly",
    );
  }

  return Object.freeze({
    runId,
    summaryPath,
    manifestPath,
  });
}

export function readRunForensicLogBinding(
  database: SqliteDatabasePort,
  runId: string,
): RunForensicLogBinding | null {
  assertRunId(runId);
  const row = queryRows<{
    summary_relpath: string | null;
    forensic_manifest_relpath: string | null;
  }>(
    database,
    "SELECT summary_relpath, forensic_manifest_relpath FROM runs WHERE run_id = ?1",
    [runId],
  )[0];

  if (
    row === undefined ||
    row.summary_relpath === null ||
    row.forensic_manifest_relpath === null
  ) {
    return null;
  }

  return Object.freeze({
    runId,
    summaryPath: row.summary_relpath,
    manifestPath: row.forensic_manifest_relpath,
  });
}
