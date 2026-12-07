import type {
  ExecutionReport,
} from "../application/completion-evaluator.js";
import {
  queryRows,
  readArchiveIndexState,
  validateArchiveIndex,
  type ArchiveIndexState,
  type ArchiveIndexValidation,
  type SqliteDatabasePort,
} from "../index/archive-index.js";
import {
  readSemanticWorkStatus,
  type SemanticWorkStatus,
} from "../index/semantic-work.js";
import type {
  ProductionConversationIndexState,
} from "../index/production-operations.js";
import {
  rebuildOfflineReaderCache,
  withoutOfflineReaderCache,
  type OfflineReaderResult,
} from "../render/offline-reader.js";
import type {
  RedactedShareCopyResult,
} from "../render/redacted-share-copy.js";
import { sha256Bytes } from "../shared/sha256.js";
import type {
  OperationalManagerController,
} from "./operational-manager.js";

export const ARCHIVE_VISIBILITY_UI_VERSION = "ps-workflow-1" as const;

export interface RevisionVisibilityRow {
  readonly conversationId: string;
  readonly title: string;
  readonly currentRevision: number;
  readonly syncChecks: number;
  readonly increments: number;
  readonly repairs: number;
  readonly rejectedCandidates: number;
  readonly completenessState: string;
  readonly status: string;
}

export interface ReaderVisibility {
  readonly enabled: boolean;
  readonly readOnly: boolean;
  readonly archiveAuthority: boolean;
  readonly upgradesCanonicalCompleteness: boolean;
  readonly localFullTextSearch: boolean;
  readonly projectGrouping: boolean;
  readonly promptOutlineJumpNavigation: boolean;
  readonly attachmentIndicators: boolean;
  readonly branchVisibility: boolean;
  readonly standardAndFullFidelityViews: boolean;
  readonly cacheRebuildableFromDerivedReaderData: boolean;
}

export interface ShareCopyVisibility {
  readonly enabled: boolean;
  readonly copyCount: number;
  readonly visiblyDerived: true;
  readonly archiveAuthority: false;
  readonly upgradesCanonicalCompleteness: false;
  readonly reviewRequired: true;
}

export interface SemanticVisibilitySummary {
  readonly statuses: readonly SemanticWorkStatus[];
  readonly current: number;
  readonly pending: number;
  readonly claimed: number;
  readonly blocked: number;
  readonly failed: number;
  readonly lagging: number;
  readonly missingOrStale: number;
  readonly lagIncrements: number;
}

export interface DurableReportVisibility {
  readonly runId: string;
  readonly mode: string;
  readonly scope: string;
  readonly headline: string;
  readonly cleanComplete: boolean;
  readonly persisted: boolean;
  readonly path: string;
  readonly summaryPath: string | null;
  readonly manifestPath: string | null;
  readonly accounting: ExecutionReport["accounting"];
}

export interface ArchiveVisibilityProjection {
  readonly schemaVersion: 1;
  readonly archiveUuid?: string | null;
  readonly version: typeof ARCHIVE_VISIBILITY_UI_VERSION;
  readonly outputMeaning: {
    readonly standard:
      "human-readable selected-path transcript";
    readonly fullFidelity:
      "human-readable selected-path transcript plus supported auxiliary/full-fidelity evidence";
    readonly rawAuthority:
      "Raw remains source authority; rendered outputs are derivatives";
  };
  readonly reader: ReaderVisibility;
  readonly shareCopy: ShareCopyVisibility;
  readonly index: {
    readonly state: ArchiveIndexState | null;
    readonly validation: ArchiveIndexValidation;
  };
  readonly revisions: readonly RevisionVisibilityRow[];
  readonly semantics: SemanticVisibilitySummary;
  readonly durableReports: readonly DurableReportVisibility[];
}

interface RevisionRow {
  readonly conversation_id: string;
  readonly display_title: string | null;
  readonly current_revision: number | bigint;
  readonly sync_check_count: number | bigint;
  readonly increment_count: number | bigint;
  readonly repair_count: number | bigint;
  readonly rejected_candidate_count: number | bigint;
  readonly completeness_state: string;
  readonly status: string;
  readonly is_starred: number | bigint | null;
  readonly is_archived: number | bigint | null;
  readonly is_pinned: number | bigint | null;
}

function numberValue(value: number | bigint): number {
  return typeof value === "bigint" ? Number(value) : value;
}

function cacheFileHash(
  files: readonly { readonly relativePath: string; readonly bytes: Uint8Array }[],
): string | null {
  const file = files.find((item) =>
    item.relativePath.endsWith(
      "/reader-cache/search-index.json",
    ),
  );
  return file === undefined ? null : sha256Bytes(file.bytes);
}

function readerVisibility(
  reader: OfflineReaderResult | null,
): ReaderVisibility {
  if (reader === null) {
    return Object.freeze({
      enabled: false,
      readOnly: true,
      archiveAuthority: false,
      upgradesCanonicalCompleteness: false,
      localFullTextSearch: false,
      projectGrouping: false,
      promptOutlineJumpNavigation: false,
      attachmentIndicators: false,
      branchVisibility: false,
      standardAndFullFidelityViews: false,
      cacheRebuildableFromDerivedReaderData: false,
    });
  }

  const dataPresent = reader.files.some((file) =>
    file.relativePath.endsWith("/reader-data.json"),
  );
  const scriptPresent = reader.files.some((file) =>
    file.relativePath.endsWith("/reader.js"),
  );
  const originalCache = cacheFileHash(reader.files);
  let cacheRebuildable = false;
  if (dataPresent && originalCache !== null) {
    const rebuilt = rebuildOfflineReaderCache(
      withoutOfflineReaderCache(reader.files),
    );
    cacheRebuildable =
      cacheFileHash(rebuilt) === originalCache;
  }

  return Object.freeze({
    enabled: true,
    readOnly: reader.readOnly,
    archiveAuthority: reader.archiveAuthority,
    upgradesCanonicalCompleteness:
      reader.upgradesCanonicalCompleteness,
    localFullTextSearch:
      dataPresent && scriptPresent,
    projectGrouping: dataPresent && scriptPresent,
    promptOutlineJumpNavigation:
      dataPresent && scriptPresent,
    attachmentIndicators:
      dataPresent && scriptPresent,
    branchVisibility: dataPresent && scriptPresent,
    standardAndFullFidelityViews:
      dataPresent && scriptPresent,
    cacheRebuildableFromDerivedReaderData:
      cacheRebuildable,
  });
}

function shareVisibility(
  copies: readonly RedactedShareCopyResult[],
): ShareCopyVisibility {
  return Object.freeze({
    enabled: copies.length > 0,
    copyCount: copies.length,
    visiblyDerived: true as const,
    archiveAuthority: false as const,
    upgradesCanonicalCompleteness: false as const,
    reviewRequired: true as const,
  });
}

function semanticSummary(
  statuses: readonly SemanticWorkStatus[],
): SemanticVisibilitySummary {
  const count = (state: string): number =>
    statuses.filter((item) => item.workState === state).length;
  return Object.freeze({
    statuses: Object.freeze([...statuses]),
    current: count("CURRENT"),
    pending: count("PENDING"),
    claimed: count("CLAIMED"),
    blocked: count("BLOCKED"),
    failed: count("FAILED"),
    lagging: count("LAGGING"),
    missingOrStale:
      count("MISSING") + count("STALE"),
    lagIncrements: statuses.reduce(
      (sum, item) =>
        sum + item.semanticLagIncrements,
      0,
    ),
  });
}

function durableReport(
  report: ExecutionReport,
): DurableReportVisibility {
  return Object.freeze({
    runId: report.runId,
    mode: report.mode,
    scope: report.scope.description,
    headline: report.headline,
    cleanComplete: report.cleanComplete,
    persisted: report.persisted,
    path: report.relativePath,
    summaryPath:
      report.forensicLogLocator.summaryPath,
    manifestPath:
      report.forensicLogLocator.manifestPath,
    accounting: report.accounting,
  });
}

export function projectArchiveVisibilityFromProductionState(input: {
  readonly archiveUuid?: string | null;
  readonly index: {
    readonly state: ArchiveIndexState | null;
    readonly validation: ArchiveIndexValidation;
  };
  readonly conversations:
    readonly ProductionConversationIndexState[];
  readonly semanticStatuses:
    readonly SemanticWorkStatus[];
  readonly reader: OfflineReaderResult | null;
  readonly shareCopies:
    readonly RedactedShareCopyResult[];
  readonly executionReports:
    readonly ExecutionReport[];
}): ArchiveVisibilityProjection {
  const revisions =
    [...input.conversations]
      .sort((left, right) =>
        left.displayTitle.localeCompare(
          right.displayTitle,
        ) ||
        left.conversationId.localeCompare(
          right.conversationId,
        ),
      )
      .map((conversation) =>
        Object.freeze({
          conversationId:
            conversation.conversationId,
          title:
            conversation.displayTitle.trim()
              .length > 0
              ? conversation.displayTitle
              : conversation.conversationId,
          currentRevision:
            conversation.currentRevision,
          syncChecks:
            conversation.metrics
              .syncCheckCount,
          increments:
            conversation.metrics
              .incrementCount,
          repairs:
            conversation.metrics
              .repairCount,
          rejectedCandidates:
            conversation.metrics
              .rejectedCandidateCount,
          completenessState:
            conversation
              .completenessState,
          status:
            conversation.status,
        }),
      );

  return Object.freeze({
    schemaVersion: 1 as const,
    archiveUuid: input.archiveUuid ?? null,
    version: ARCHIVE_VISIBILITY_UI_VERSION,
    outputMeaning: Object.freeze({
      standard:
        "human-readable selected-path transcript" as const,
      fullFidelity:
        "human-readable selected-path transcript plus supported auxiliary/full-fidelity evidence" as const,
      rawAuthority:
        "Raw remains source authority; rendered outputs are derivatives" as const,
    }),
    reader: readerVisibility(input.reader),
    shareCopy:
      shareVisibility(input.shareCopies),
    index: Object.freeze({
      state: input.index.state,
      validation:
        input.index.validation,
    }),
    revisions:
      Object.freeze(revisions),
    semantics:
      semanticSummary(
        input.semanticStatuses,
      ),
    durableReports: Object.freeze(
      [...input.executionReports]
        .sort((left, right) =>
          right.endedAt.localeCompare(
            left.endedAt,
          ),
        )
        .map(durableReport),
    ),
  });
}

export function projectArchiveVisibility(input: {
  readonly database: SqliteDatabasePort;
  readonly reader: OfflineReaderResult | null;
  readonly shareCopies:
    readonly RedactedShareCopyResult[];
  readonly executionReports:
    readonly ExecutionReport[];
}): ArchiveVisibilityProjection {
  const rows = queryRows<RevisionRow>(
    input.database,
    `SELECT
       conversation_id,
       display_title,
       current_revision,
       sync_check_count,
       increment_count,
       repair_count,
       rejected_candidate_count,
       completeness_state,
       status,
       is_starred,
       is_archived,
       is_pinned
     FROM conversations
     ORDER BY display_title, conversation_id`,
  );

  const conversations:
    ProductionConversationIndexState[] =
    rows.map((row) =>
      Object.freeze({
        conversationId:
          row.conversation_id,
        projectId: null,
        displayTitle:
          row.display_title?.trim().length
            ? row.display_title
            : row.conversation_id,
        canonicalRelpath: "",
        sourceScope: "",
        currentRevision:
          numberValue(
            row.current_revision,
          ),
        currentRawSha256: null,
        currentNormalizedSha256: null,
        completenessState:
          row.completeness_state,
        status: row.status,
        isStarred:
          row.is_starred === null
            ? null
            : numberValue(row.is_starred) !== 0,
        isArchived:
          row.is_archived === null
            ? null
            : numberValue(row.is_archived) !== 0,
        isPinned:
          row.is_pinned === null
            ? null
            : numberValue(row.is_pinned) !== 0,
        sourceFingerprint: null,
        sourceClass: null,
        sourceObservedAt: null,
        rawRelpath: null,
        messageCount: 0,
        exchangeCount: 0,
        assetCount: 0,
        metrics: Object.freeze({
          syncCheckCount:
            numberValue(
              row.sync_check_count,
            ),
          acceptedRevisionNumber:
            numberValue(
              row.current_revision,
            ),
          incrementCount:
            numberValue(
              row.increment_count,
            ),
          repairCount:
            numberValue(
              row.repair_count,
            ),
          rejectedCandidateCount:
            numberValue(
              row.rejected_candidate_count,
            ),
        }),
      }),
    );

  const semanticStatuses = rows
    .filter(
      (row) =>
        numberValue(
          row.current_revision,
        ) > 0,
    )
    .map((row) =>
      readSemanticWorkStatus(
        input.database,
        row.conversation_id,
      ),
    );

  return projectArchiveVisibilityFromProductionState({
    index: Object.freeze({
      state:
        readArchiveIndexState(
          input.database,
        ) ?? null,
      validation:
        validateArchiveIndex(
          input.database,
        ),
    }),
    conversations,
    semanticStatuses,
    reader: input.reader,
    shareCopies:
      input.shareCopies,
    executionReports:
      input.executionReports,
  });
}

function disclosure(
  documentValue: Document,
  title: string,
  rows: readonly Node[],
  open = false,
): HTMLDetailsElement {
  const details =
    documentValue.createElement("details");
  details.className = "disclosure";
  details.open = open;
  const summary =
    documentValue.createElement("summary");
  summary.textContent = title;
  const body =
    documentValue.createElement("div");
  body.className = "disclosure-body";
  body.append(...rows);
  details.append(summary, body);
  return details;
}

function textRow(
  documentValue: Document,
  label: string,
  value: string,
): HTMLDivElement {
  const row = documentValue.createElement("div");
  row.className = "visibility-row";
  const term = documentValue.createElement("strong");
  term.textContent = label;
  const detail = documentValue.createElement("span");
  detail.textContent = value;
  row.append(term, detail);
  return row;
}

export function renderArchiveRefreshFailure(
  manager: OperationalManagerController,
  message: string,
  indexBlocked = false,
  options: {
    readonly heading?: string;
    readonly warning?: string;
  } = {},
): void {
  const shadow = manager.host.shadowRoot;
  if (shadow === null) {
    throw new Error(
      "T045 requires the T042 manager ShadowRoot",
    );
  }
  const section =
    shadow.querySelector<HTMLElement>(
      '[data-cbm-section="archive-visibility"]',
    );
  if (section === null) {
    throw new Error(
      "T045 archive visibility slot is missing",
    );
  }

  const documentValue =
    manager.host.ownerDocument;
  section.dataset.cbmArchiveStatus =
    "refresh-failed";
  section.replaceChildren();

  const heading =
    documentValue.createElement("h2");
  heading.textContent =
    options.heading ?? "Archive refresh failed";
  const warning =
    documentValue.createElement("p");
  warning.className =
    "projection-note";
  warning.textContent =
    options.warning ??
    (indexBlocked
      ? "The attached archive could not be revalidated. Ordinary workflows stay blocked. Use Attach to rebuild the archive index, or reattach the archive."
      : "The attached archive could not be revalidated. Ordinary workflows stay blocked. Use Recovery on the Problems tab, or Refresh health in Settings to check again.");
  const detail =
    documentValue.createElement("p");
  detail.className =
    "problem-meta";
  detail.textContent =
    message.trim().length > 0
      ? message
      : "Archive refresh failed without a detailed error message.";

  section.append(
    heading,
    warning,
    detail,
  );
}

export function renderNoArchiveSelected(
  manager: OperationalManagerController,
): void {
  const shadow = manager.host.shadowRoot;
  if (shadow === null) {
    throw new Error(
      "T045 requires the T042 manager ShadowRoot",
    );
  }
  const section =
    shadow.querySelector<HTMLElement>(
      '[data-cbm-section="archive-visibility"]',
    );
  if (section === null) {
    throw new Error(
      "T045 archive visibility slot is missing",
    );
  }

  const documentValue = manager.host.ownerDocument;
  section.dataset.cbmArchiveStatus =
    "no-archive-selected";
  section.replaceChildren();

  const heading =
    documentValue.createElement("h2");
  heading.textContent = "Archive visibility";
  const message =
    documentValue.createElement("p");
  message.className = "projection-note";
  message.textContent =
    "No archive selected. SQLite/index health, revision state, semantic work, reader/share state, and durable run reports remain unclaimed until a canonical local archive is attached.";

  section.append(
    heading,
    message,
    textRow(
      documentValue,
      "Standard",
      "human-readable selected-path transcript",
    ),
    textRow(
      documentValue,
      "Full Fidelity",
      "human-readable selected-path transcript plus supported auxiliary/full-fidelity evidence",
    ),
    textRow(
      documentValue,
      "Authority",
      "Raw remains source authority; rendered outputs are derivatives",
    ),
  );
}

export function renderSelectedArchiveRuntime(
  manager: OperationalManagerController,
  input: {
    readonly archiveUuid: string;
    readonly validation: ArchiveIndexValidation;
    readonly generation: number;
    readonly conversationCount: number;
  },
): void {
  const shadow = manager.host.shadowRoot;
  if (shadow === null) {
    throw new Error(
      "T045 requires the T042 manager ShadowRoot",
    );
  }
  const section =
    shadow.querySelector<HTMLElement>(
      '[data-cbm-section="archive-visibility"]',
    );
  if (section === null) {
    throw new Error(
      "T045 archive visibility slot is missing",
    );
  }
  const documentValue =
    manager.host.ownerDocument;
  section.dataset.cbmArchiveStatus =
    input.validation.valid
      ? "selected-valid"
      : "selected-invalid";
  section.replaceChildren();

  const heading =
    documentValue.createElement("h2");
  heading.textContent =
    "Archive visibility";
  section.append(
    heading,
    textRow(
      documentValue,
      "Archive",
      input.archiveUuid,
    ),
    textRow(
      documentValue,
      "Index health",
      [
        input.validation.valid
          ? "valid"
          : "invalid",
        `quick_check ${input.validation.quickCheck}`,
        `foreign-key issues ${String(input.validation.foreignKeyIssueCount)}`,
        `generation ${String(input.generation)}`,
      ].join(" · "),
    ),
    textRow(
      documentValue,
      "Indexed conversations",
      String(input.conversationCount),
    ),
    textRow(
      documentValue,
      "Authority",
      "Canonical files and Index/Archive Index.sqlite remain authority. This card is only a live projection.",
    ),
  );
}

export function renderArchiveVisibility(
  manager: OperationalManagerController,
  projection: ArchiveVisibilityProjection,
): void {
  const shadow = manager.host.shadowRoot;
  if (shadow === null) {
    throw new Error(
      "T045 requires the T042 manager ShadowRoot",
    );
  }
  const queriedSection =
    shadow.querySelector<HTMLElement>(
      '[data-cbm-section="archive-visibility"]',
    );
  if (queriedSection === null) {
    throw new Error(
      "T045 archive visibility slot is missing",
    );
  }
  const section = queriedSection;
  const documentValue =
    manager.host.ownerDocument;
  section.dataset.cbmArchiveStatus =
    "projected";
  section.replaceChildren();

  const heading =
    documentValue.createElement("h2");
  heading.textContent = "Archive";
  const health =
    documentValue.createElement("p");
  health.className = "projection-note";
  const archiveIdentity =
    projection.archiveUuid === undefined ||
    projection.archiveUuid === null
      ? ""
      : ` · ${projection.archiveUuid}`;
  health.textContent =
    projection.index.validation.valid
      ? `Archive healthy${archiveIdentity} · generation ${String(projection.index.state?.currentIndexGeneration ?? 0)} · ${String(projection.revisions.length)} indexed conversation(s)`
      : `Archive attention required${archiveIdentity} · quick_check ${projection.index.validation.quickCheck} · foreign-key issues ${String(projection.index.validation.foreignKeyIssueCount)}`;

  const kpis =
    documentValue.createElement("div");
  kpis.className = "selection-kpis";
  const metrics: readonly [
    string,
    string,
  ][] = [
    [
      "Index",
      projection.index.validation.valid
        ? "Healthy"
        : "Attention",
    ],
    [
      "Conversations",
      String(projection.revisions.length),
    ],
    [
      "Semantic current",
      String(projection.semantics.current),
    ],
    [
      "Reports",
      String(projection.durableReports.length),
    ],
  ];
  for (const [label, value] of metrics) {
    const card =
      documentValue.createElement("div");
    card.className = "kpi";
    if (label === "Index") {
      card.dataset.cbmKpi = "index";
    }
    const strong =
      documentValue.createElement("strong");
    strong.textContent = value;
    const span =
      documentValue.createElement("span");
    span.textContent = label;
    card.append(strong, span);
    kpis.append(card);
  }

  section.append(
    heading,
    health,
    kpis,
  );

  section.append(
    disclosure(
      documentValue,
      "Archive authority and output meaning",
      [
        textRow(
          documentValue,
          "Standard",
          projection.outputMeaning.standard,
        ),
        textRow(
          documentValue,
          "Full Fidelity",
          projection.outputMeaning.fullFidelity,
        ),
        textRow(
          documentValue,
          "Authority",
          projection.outputMeaning.rawAuthority,
        ),
      ],
      true,
    ),
  );

  section.append(
    disclosure(
      documentValue,
      "Archive Index",
      [
        textRow(
          documentValue,
          "Index health",
          [
            projection.index.validation.valid
              ? "valid"
              : "invalid",
            `quick_check ${projection.index.validation.quickCheck}`,
            `foreign-key issues ${String(projection.index.validation.foreignKeyIssueCount)}`,
            projection.index.state === null
              ? "state missing"
              : `generation ${String(projection.index.state.currentIndexGeneration)}`,
          ].join(" · "),
        ),
      ],
      !projection.index.validation.valid,
    ),
  );

  const revisionPageSize = 100;
  const storedRevisionPage = Number(
    section.dataset.cbmRevisionPage ?? "0",
  );
  const revisionPage = Number.isFinite(storedRevisionPage)
    ? Math.max(0, storedRevisionPage)
    : 0;
  const revisionPageCount = Math.max(
    1,
    Math.ceil(projection.revisions.length / revisionPageSize),
  );
  const boundedRevisionPage = Math.min(
    revisionPage,
    revisionPageCount - 1,
  );
  section.dataset.cbmRevisionPage = String(
    boundedRevisionPage,
  );
  const visibleRevisions = projection.revisions.slice(
    boundedRevisionPage * revisionPageSize,
    boundedRevisionPage * revisionPageSize +
      revisionPageSize,
  );
  const revisionRows: Node[] = [];
  if (projection.revisions.length === 0) {
    revisionRows.push(
      textRow(
        documentValue,
        "Revisions",
        "no indexed conversations",
      ),
    );
  } else {
    for (const row of visibleRevisions) {
      revisionRows.push(
        textRow(
          documentValue,
          row.title,
          `revision ${String(row.currentRevision)} · checks ${String(row.syncChecks)} · increments ${String(row.increments)} · repairs ${String(row.repairs)} · rejected ${String(row.rejectedCandidates)} · ${row.completenessState}/${row.status}`,
        ),
      );
    }
  }
  section.append(
    disclosure(
      documentValue,
      `Revision / increment state (${String(projection.revisions.length)})`,
      revisionRows,
    ),
  );
  if (revisionPageCount > 1) {
    const pager = documentValue.createElement("div");
    pager.className = "selection-toolbar";
    const previous = documentValue.createElement("button");
    previous.type = "button";
    previous.className = "control";
    previous.textContent = "Previous revisions";
    previous.disabled = boundedRevisionPage === 0;
    previous.addEventListener("click", () => {
      section.dataset.cbmRevisionPage = String(
        boundedRevisionPage - 1,
      );
      renderArchiveVisibility(manager, projection);
    });
    const next = documentValue.createElement("button");
    next.type = "button";
    next.className = "control";
    next.textContent = "Next revisions";
    next.disabled =
      boundedRevisionPage >= revisionPageCount - 1;
    next.addEventListener("click", () => {
      section.dataset.cbmRevisionPage = String(
        boundedRevisionPage + 1,
      );
      renderArchiveVisibility(manager, projection);
    });
    pager.append(previous, next);
    section.append(pager);
  }

  section.append(
    disclosure(
      documentValue,
      "Semantic work",
      [
        textRow(
          documentValue,
          "Semantic status",
          `current ${String(projection.semantics.current)} · pending ${String(projection.semantics.pending)} · claimed ${String(projection.semantics.claimed)} · lagging ${String(projection.semantics.lagging)} · blocked ${String(projection.semantics.blocked)} · failed ${String(projection.semantics.failed)} · missing/stale ${String(projection.semantics.missingOrStale)} · lag increments ${String(projection.semantics.lagIncrements)}`,
        ),
      ],
      projection.semantics.failed > 0 ||
        projection.semantics.blocked > 0,
    ),
  );

  section.append(
    disclosure(
      documentValue,
      "Offline Reader",
      [
        textRow(
          documentValue,
          "Reader status",
          projection.reader.enabled
            ? "enabled · read-only · derived"
            : "not generated",
        ),
        textRow(
          documentValue,
          "Reader capabilities",
          projection.reader.enabled
            ? [
                "local search",
                "Project grouping",
                "Prompt outline/jump",
                "attachments/content types",
                "branch view",
                "Standard/Full Fidelity",
              ].join(" · ")
            : "not applicable",
        ),
        textRow(
          documentValue,
          "Reader cache",
          projection.reader
            .cacheRebuildableFromDerivedReaderData
            ? "derived cache rebuild verified"
            : "no verified rebuildable cache attached",
        ),
      ],
    ),
  );

  section.append(
    disclosure(
      documentValue,
      "Derived Redacted Share Copy",
      [
        textRow(
          documentValue,
          "Share copy",
          projection.shareCopy.enabled
            ? `${String(projection.shareCopy.copyCount)} derived copy set(s) · review required · never canonical`
            : "not generated · canonical outputs remain separate",
        ),
      ],
    ),
  );

  const reportRows: Node[] = [];
  if (projection.durableReports.length === 0) {
    reportRows.push(
      textRow(
        documentValue,
        "Reports",
        "no T030 execution reports attached",
      ),
    );
  } else {
    for (const report of projection.durableReports) {
      reportRows.push(
        textRow(
          documentValue,
          report.runId,
          `${report.mode} · ${report.headline} · ${report.scope} · ${report.path}`,
        ),
      );
    }
  }
  section.append(
    disclosure(
      documentValue,
      `Durable run reports (${String(projection.durableReports.length)})`,
      reportRows,
    ),
  );
}
