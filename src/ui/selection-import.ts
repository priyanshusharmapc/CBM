import type {
  ReconciledArchiveInventory,
  SupportedArchiveScanScope,
} from "../domain/archive-inventory.js";
import {
  createOfficialExportFileMapSource,
  createOfficialExportZipSource,
  DEFAULT_MAX_CONVERSATION_JSON_BYTES,
  ingestOfficialOpenAiExport,
  type OfficialExportIngestionResult,
} from "../ingest/official-export.js";
import {
  assessOfficialExportIngestion,
  type SourceTrustAssessment,
} from "../ingest/source-trust.js";
import type {
  PaginationProof,
} from "../ingest/pagination-progress.js";
import type {
  OperationalManagerController,
} from "./operational-manager.js";

export const SELECTION_IMPORT_UI_VERSION = "t044-1" as const;

export type SelectionLocationScope =
  | "general"
  | "projects";

export type SelectionStatusFilter =
  | "active"
  | "starred"
  | "archived";

export interface ConversationSelectionMetadata {
  readonly conversationId: string;
  readonly observedAt: string | null;
}

export interface ConversationSelectionGroup {
  readonly groupId: string;
  readonly label: string;
  readonly conversationIds: readonly string[];
}

export interface SelectionUiState {
  readonly locationScopes:
    readonly SelectionLocationScope[];
  readonly statuses:
    readonly SelectionStatusFilter[];
  readonly projectIds: readonly string[];
  readonly selectedConversationIds:
    readonly string[];
  readonly selectedProjectSourceIds:
    readonly string[];
  readonly selectedAttachmentIds:
    readonly string[];
  readonly selectedGroupIds: readonly string[];
  readonly search: string;
  readonly dateFrom: string | null;
  readonly dateTo: string | null;
  readonly showProjectSources: boolean;
  readonly showAttachments: boolean;
}

export interface SelectionConversationRow {
  readonly conversationId: string;
  readonly title: string;
  readonly projectIds: readonly string[];
  readonly scopes: readonly SupportedArchiveScanScope[];
  readonly active: boolean;
  readonly starred: boolean;
  readonly archived: boolean;
  readonly observedAt: string | null;
  readonly selected: boolean;
}

export interface SelectionProjectRow {
  readonly projectId: string;
  readonly label: string;
  readonly selected: boolean;
}

export interface SelectionSourceRow {
  readonly sourceId: string;
  readonly projectIds: readonly string[];
  readonly label: string;
  readonly mimeTypes: readonly string[];
  readonly selected: boolean;
}

export interface SelectionAttachmentRow {
  readonly attachmentId: string;
  readonly conversationIds: readonly string[];
  readonly label: string;
  readonly mimeTypes: readonly string[];
  readonly selected: boolean;
}

export interface SelectionUiProjection {
  readonly schemaVersion: 1;
  readonly version: typeof SELECTION_IMPORT_UI_VERSION;
  readonly conversations:
    readonly SelectionConversationRow[];
  readonly projects: readonly SelectionProjectRow[];
  readonly groups:
    readonly ConversationSelectionGroup[];
  readonly projectSources:
    readonly SelectionSourceRow[];
  readonly attachments:
    readonly SelectionAttachmentRow[];
  readonly selectedConversationIds:
    readonly string[];
  readonly selectedProjectSourceIds:
    readonly string[];
  readonly selectedAttachmentIds:
    readonly string[];
  readonly dateMetadataUnavailableCount: number;
  readonly visibleConversationCount: number;
  readonly totalConversationCount: number;
  readonly associatedAttachmentCount: number;
}

export interface ImportAssessmentProjection {
  readonly sourceKind: string;
  readonly sourceRef: string;
  readonly candidateCount: number;
  readonly assetCount: number;
  readonly trustClass:
    SourceTrustAssessment["trustClass"];
  readonly completenessState:
    SourceTrustAssessment["completenessState"];
  readonly authorityClass:
    SourceTrustAssessment["authorityClass"];
  readonly eligibleForOrdinaryAcceptance: boolean;
  readonly verifiedCompleteClaimAllowed: boolean;
  readonly diagnostics: readonly {
    readonly code: string;
    readonly severity: string;
    readonly detail: string;
  }[];
}

export interface PreparedSourceDiscoveryEvidence {
  readonly inventoryComplete: boolean;
  readonly paginationComplete: boolean;
  readonly detailTerminationProven: boolean;
  readonly detailCompleteConversationIds:
    readonly string[];
  readonly paginationRequired: boolean;
  readonly paginationProofs:
    readonly PaginationProof[];
}

export interface PreparedImportSource {
  readonly result: OfficialExportIngestionResult;
  readonly assessment: SourceTrustAssessment;
  readonly projection: ImportAssessmentProjection;
  readonly discovery:
    PreparedSourceDiscoveryEvidence;
  readEntryBytes(
    path: string,
    maxBytes: number,
    context?: {
      readonly conversationId: string;
    },
  ): Promise<Uint8Array>;
  retain(): () => Promise<void>;
  close(): Promise<void>;
}

export interface SelectionImportUiController {
  readonly version: typeof SELECTION_IMPORT_UI_VERSION;
  getState(): SelectionUiState;
  getProjection(): SelectionUiProjection;
  getLastImportAssessment():
    ImportAssessmentProjection | null;
  getPreparedImportSource():
    PreparedImportSource | null;
  setInventory(
    inventory: ReconciledArchiveInventory,
    metadata?:
      readonly ConversationSelectionMetadata[],
    /** B4: "live-scan" marks an inventory that a finished signed-in scan produced. */
    origin?: "live-scan",
  ): void;
  setState(next: SelectionUiState): void;
  refresh(): void;
  setFailureConversationIds(
    conversationIds: readonly string[],
  ): void;
  destroy(): void;
}

export class SelectionImportUiError extends Error {
  readonly code:
    | "UNKNOWN_SELECTION_ID"
    | "INVALID_DATE_RANGE"
    | "INVALID_GROUP"
    | "IMPORT_FILE_REQUIRED"
    | "IMPORT_FILE_TOO_LARGE"
    | "UNSUPPORTED_IMPORT_FILE";

  constructor(
    code: SelectionImportUiError["code"],
    message: string,
  ) {
    super(message);
    this.name = "SelectionImportUiError";
    this.code = code;
  }
}

function stableStrings(
  values: readonly string[],
): readonly string[] {
  return Object.freeze(
    Array.from(new Set(values)).sort((left, right) =>
      left.localeCompare(right),
    ),
  );
}

function normalizedSearch(value: string): string {
  return value.trim().toLocaleLowerCase();
}

function dateKey(value: string | null): string | null {
  if (value === null) {
    return null;
  }
  const match = /^\d{4}-\d{2}-\d{2}/.exec(value);
  return match?.[0] ?? null;
}

function validateDateRange(
  from: string | null,
  to: string | null,
): void {
  if (
    from !== null &&
    !/^\d{4}-\d{2}-\d{2}$/.test(from)
  ) {
    throw new SelectionImportUiError(
      "INVALID_DATE_RANGE",
      "dateFrom must use YYYY-MM-DD",
    );
  }
  if (
    to !== null &&
    !/^\d{4}-\d{2}-\d{2}$/.test(to)
  ) {
    throw new SelectionImportUiError(
      "INVALID_DATE_RANGE",
      "dateTo must use YYYY-MM-DD",
    );
  }
  if (
    from !== null &&
    to !== null &&
    from > to
  ) {
    throw new SelectionImportUiError(
      "INVALID_DATE_RANGE",
      "dateFrom cannot be after dateTo",
    );
  }
}

function assertSubset(
  selected: readonly string[],
  known: ReadonlySet<string>,
  label: string,
): void {
  for (const id of selected) {
    if (!known.has(id)) {
      throw new SelectionImportUiError(
        "UNKNOWN_SELECTION_ID",
        `${label} contains unknown canonical identity: ${id}`,
      );
    }
  }
}

export function reconcileConversationSelectionForInventory(
  inventory: ReconciledArchiveInventory,
  requestedConversationIds: readonly string[],
): readonly string[] {
  const requested =
    stableStrings(
      requestedConversationIds,
    );
  const known =
    new Set(
      inventory.conversations.map(
        (record) =>
          String(record.identity.id),
      ),
    );
  assertSubset(
    requested,
    known,
    "selectedConversationIds",
  );
  return requested;
}

function groupMap(
  groups: readonly ConversationSelectionGroup[],
  knownConversations: ReadonlySet<string>,
): Map<string, ConversationSelectionGroup> {
  const result = new Map<string, ConversationSelectionGroup>();
  for (const group of groups) {
    if (
      group.groupId.trim().length === 0 ||
      group.label.trim().length === 0 ||
      result.has(group.groupId)
    ) {
      throw new SelectionImportUiError(
        "INVALID_GROUP",
        "selection groups require unique non-empty IDs and labels",
      );
    }
    for (const id of group.conversationIds) {
      if (!knownConversations.has(id)) {
        throw new SelectionImportUiError(
          "INVALID_GROUP",
          `group ${group.groupId} references unknown conversation ${id}`,
        );
      }
    }
    result.set(group.groupId, Object.freeze({
      groupId: group.groupId,
      label: group.label,
      conversationIds: stableStrings(
        group.conversationIds,
      ),
    }));
  }
  return result;
}

function effectiveSelectedConversations(
  state: SelectionUiState,
  groups: ReadonlyMap<string, ConversationSelectionGroup>,
): readonly string[] {
  const selected = new Set(
    state.selectedConversationIds,
  );
  for (const groupId of state.selectedGroupIds) {
    const group = groups.get(groupId);
    if (group === undefined) {
      throw new SelectionImportUiError(
        "INVALID_GROUP",
        `selected group does not exist: ${groupId}`,
      );
    }
    for (const id of group.conversationIds) {
      selected.add(id);
    }
  }
  return stableStrings([...selected]);
}

function statusMatches(
  record: ReconciledArchiveInventory["conversations"][number],
  statuses: readonly SelectionStatusFilter[],
): boolean {
  if (statuses.length === 0) {
    return true;
  }
  return statuses.some((status) => {
    switch (status) {
      case "active":
        return record.observedState.active;
      case "starred":
        return record.observedState.starred;
      case "archived":
        return record.observedState.archived;
    }
  });
}

function scopeMatches(
  record: ReconciledArchiveInventory["conversations"][number],
  scopes: readonly SelectionLocationScope[],
): boolean {
  if (scopes.length === 0) {
    return true;
  }
  return scopes.some((scope) =>
    record.scopes.includes(scope),
  );
}

function projectMatches(
  record: ReconciledArchiveInventory["conversations"][number],
  projectIds: readonly string[],
): boolean {
  if (projectIds.length === 0) {
    return true;
  }
  return record.projectIds.some((id) =>
    projectIds.includes(String(id)),
  );
}

function searchMatches(
  record: ReconciledArchiveInventory["conversations"][number],
  search: string,
): boolean {
  if (search.length === 0) {
    return true;
  }
  return [
    String(record.identity.id),
    ...record.displayTitles,
    ...record.projectIds.map(String),
  ].some((value) =>
    value.toLocaleLowerCase().includes(search),
  );
}

function dateMatches(
  observedAt: string | null,
  from: string | null,
  to: string | null,
): boolean {
  if (from === null && to === null) {
    return true;
  }
  const key = dateKey(observedAt);
  if (key === null) {
    return false;
  }
  return (
    (from === null || key >= from) &&
    (to === null || key <= to)
  );
}

function firstLabel(
  values: readonly string[],
  fallback: string,
): string {
  return values.find((value) => value.trim().length > 0) ??
    fallback;
}

export function defaultSelectionUiState():
  SelectionUiState {
  return Object.freeze({
    locationScopes: Object.freeze([]),
    statuses: Object.freeze([]),
    projectIds: Object.freeze([]),
    selectedConversationIds: Object.freeze([]),
    selectedProjectSourceIds: Object.freeze([]),
    selectedAttachmentIds: Object.freeze([]),
    selectedGroupIds: Object.freeze([]),
    search: "",
    dateFrom: null,
    dateTo: null,
    showProjectSources: true,
    showAttachments: true,
  });
}

export interface SelectionRefreshReconciliation {
  readonly state: SelectionUiState;
  readonly groups:
    readonly ConversationSelectionGroup[];
}

export function reconcileSelectionRefresh(input: {
  readonly inventory: ReconciledArchiveInventory;
  readonly state: SelectionUiState;
  readonly groups?:
    readonly ConversationSelectionGroup[];
}): SelectionRefreshReconciliation {
  const conversationIds = new Set(
    input.inventory.conversations.map(
      (record) =>
        String(record.identity.id),
    ),
  );
  const projectIds = new Set(
    input.inventory.projects.map(
      (record) =>
        String(record.identity.id),
    ),
  );
  const sourceIds = new Set(
    input.inventory.projectSources.map(
      (record) =>
        String(record.identity.id),
    ),
  );
  const attachmentIds = new Set(
    input.inventory.conversationAttachments.map(
      (record) =>
        record.identity.assetId,
    ),
  );

  const groups = Object.freeze(
    (input.groups ?? [])
      .map((group) =>
        Object.freeze({
          groupId: group.groupId,
          label: group.label,
          conversationIds:
            stableStrings(
              group.conversationIds.filter(
                (id) =>
                  conversationIds.has(id),
              ),
            ),
        }),
      )
      .filter(
        (group) =>
          group.conversationIds.length >
          0,
      ),
  );
  const groupIds = new Set(
    groups.map(
      (group) => group.groupId,
    ),
  );

  const state = Object.freeze({
    ...input.state,
    projectIds: stableStrings(
      input.state.projectIds.filter(
        (id) => projectIds.has(id),
      ),
    ),
    selectedConversationIds:
      stableStrings(
        input.state.selectedConversationIds.filter(
          (id) =>
            conversationIds.has(id),
        ),
      ),
    selectedProjectSourceIds:
      stableStrings(
        input.state.selectedProjectSourceIds.filter(
          (id) => sourceIds.has(id),
        ),
      ),
    selectedAttachmentIds:
      stableStrings(
        input.state.selectedAttachmentIds.filter(
          (id) =>
            attachmentIds.has(id),
        ),
      ),
    selectedGroupIds: stableStrings(
      input.state.selectedGroupIds.filter(
        (id) => groupIds.has(id),
      ),
    ),
  });

  projectSelectionUi({
    inventory: input.inventory,
    ...(groups.length === 0
      ? {}
      : { groups }),
    state,
  });

  return Object.freeze({
    state,
    groups,
  });
}

export function formatSelectionFooterCount(
  conversations: number,
  projectSources: number,
): string {
  const base = `${String(conversations)} ${conversations === 1 ? "conversation" : "conversations"} selected`;
  return projectSources > 0
    ? `${base} · ${String(projectSources)} Project ${projectSources === 1 ? "Source" : "Sources"} selected`
    : base;
}

export function projectSelectionUi(input: {
  readonly inventory: ReconciledArchiveInventory;
  readonly metadata?:
    readonly ConversationSelectionMetadata[];
  readonly groups?:
    readonly ConversationSelectionGroup[];
  readonly state: SelectionUiState;
}): SelectionUiProjection {
  validateDateRange(
    input.state.dateFrom,
    input.state.dateTo,
  );

  const conversationIds = new Set(
    input.inventory.conversations.map((record) =>
      String(record.identity.id),
    ),
  );
  const projectIds = new Set(
    input.inventory.projects.map((record) =>
      String(record.identity.id),
    ),
  );
  const sourceIds = new Set(
    input.inventory.projectSources.map((record) =>
      String(record.identity.id),
    ),
  );
  const attachmentIds = new Set(
    input.inventory.conversationAttachments.map((record) =>
      record.identity.assetId,
    ),
  );

  assertSubset(
    input.state.selectedConversationIds,
    conversationIds,
    "selectedConversationIds",
  );
  assertSubset(
    input.state.projectIds,
    projectIds,
    "projectIds",
  );
  assertSubset(
    input.state.selectedProjectSourceIds,
    sourceIds,
    "selectedProjectSourceIds",
  );
  assertSubset(
    input.state.selectedAttachmentIds,
    attachmentIds,
    "selectedAttachmentIds",
  );

  const groups = groupMap(
    input.groups ?? [],
    conversationIds,
  );
  for (const groupId of input.state.selectedGroupIds) {
    if (!groups.has(groupId)) {
      throw new SelectionImportUiError(
        "INVALID_GROUP",
        `selected group does not exist: ${groupId}`,
      );
    }
  }

  const metadata = new Map(
    (input.metadata ?? []).map((record) => [
      record.conversationId,
      record.observedAt,
    ]),
  );
  const selectedConversations =
    effectiveSelectedConversations(
      input.state,
      groups,
    );
  const selectedSet = new Set(selectedConversations);
  const search = normalizedSearch(input.state.search);

  let unavailableDateCount = 0;
  const conversations: SelectionConversationRow[] = [];
  for (const record of input.inventory.conversations) {
    const id = String(record.identity.id);
    const observedAt = metadata.get(id) ?? null;
    if (
      !scopeMatches(
        record,
        input.state.locationScopes,
      ) ||
      !statusMatches(
        record,
        input.state.statuses,
      ) ||
      !projectMatches(
        record,
        input.state.projectIds,
      ) ||
      !searchMatches(record, search)
    ) {
      continue;
    }

    if (
      (input.state.dateFrom !== null ||
        input.state.dateTo !== null) &&
      dateKey(observedAt) === null
    ) {
      unavailableDateCount += 1;
      continue;
    }

    if (
      !dateMatches(
        observedAt,
        input.state.dateFrom,
        input.state.dateTo,
      )
    ) {
      continue;
    }

    conversations.push(Object.freeze({
      conversationId: id,
      title: firstLabel(
        record.displayTitles,
        id,
      ),
      projectIds: Object.freeze(
        record.projectIds.map(String),
      ),
      scopes: Object.freeze([...record.scopes]),
      active: record.observedState.active,
      starred: record.observedState.starred,
      archived: record.observedState.archived,
      observedAt,
      selected: selectedSet.has(id),
    }));
  }
  conversations.sort((left, right) =>
    left.title.localeCompare(right.title) ||
    left.conversationId.localeCompare(
      right.conversationId,
    ),
  );

  const projects = input.inventory.projects
    .map((record) =>
      Object.freeze({
        projectId: String(record.identity.id),
        label: firstLabel(
          record.displayNames,
          String(record.identity.id),
        ),
        selected: input.state.projectIds.includes(
          String(record.identity.id),
        ),
      }),
    )
    .sort((left, right) =>
      left.label.localeCompare(right.label) ||
      left.projectId.localeCompare(right.projectId),
    );

  const selectedProjects = new Set(
    input.state.projectIds,
  );
  const projectSources = input.state.showProjectSources
    ? input.inventory.projectSources
        .filter((record) =>
          selectedProjects.size === 0 ||
          record.projectIds.some((id) =>
            selectedProjects.has(String(id)),
          ),
        )
        .map((record) =>
          Object.freeze({
            sourceId: String(record.identity.id),
            projectIds: Object.freeze(
              record.projectIds.map(String),
            ),
            label: firstLabel(
              record.displayNames,
              String(record.identity.id),
            ),
            mimeTypes: Object.freeze([
              ...record.mimeTypes,
            ]),
            selected:
              input.state.selectedProjectSourceIds.includes(
                String(record.identity.id),
              ),
          }),
        )
        .sort((left, right) =>
          left.label.localeCompare(right.label) ||
          left.sourceId.localeCompare(right.sourceId),
        )
    : [];

  const visibleConversationIds = new Set(
    conversations.map((row) => row.conversationId),
  );
  const attachments = input.state.showAttachments
    ? input.inventory.conversationAttachments
        .filter((record) =>
          record.conversationIds.some((id) =>
            visibleConversationIds.has(String(id)),
          ),
        )
        .map((record) =>
          Object.freeze({
            attachmentId: record.identity.assetId,
            conversationIds: Object.freeze(
              record.conversationIds.map(String),
            ),
            label: firstLabel(
              record.displayNames,
              record.identity.assetId,
            ),
            mimeTypes: Object.freeze([
              ...record.mimeTypes,
            ]),
            selected:
              input.state.selectedAttachmentIds.includes(
                record.identity.assetId,
              ),
          }),
        )
        .sort((left, right) =>
          left.label.localeCompare(right.label) ||
          left.attachmentId.localeCompare(
            right.attachmentId,
          ),
        )
    : [];

  return Object.freeze({
    schemaVersion: 1 as const,
    version: SELECTION_IMPORT_UI_VERSION,
    conversations: Object.freeze(conversations),
    projects: Object.freeze(projects),
    groups: Object.freeze([...groups.values()]),
    projectSources: Object.freeze(projectSources),
    attachments: Object.freeze(attachments),
    selectedConversationIds:
      Object.freeze(selectedConversations),
    selectedProjectSourceIds: stableStrings(
      input.state.selectedProjectSourceIds,
    ),
    selectedAttachmentIds: stableStrings(
      input.state.selectedAttachmentIds,
    ),
    dateMetadataUnavailableCount:
      unavailableDateCount,
    visibleConversationCount: conversations.length,
    totalConversationCount:
      input.inventory.conversations.length,
    associatedAttachmentCount:
      input.inventory.conversationAttachments.length,
  });
}

function importProjection(
  result: OfficialExportIngestionResult,
  assessment: SourceTrustAssessment,
): ImportAssessmentProjection {
  return Object.freeze({
    sourceKind: result.sourceKind,
    sourceRef: result.sourceRef,
    candidateCount: result.candidates.length,
    assetCount: result.assetCatalog.length,
    trustClass: assessment.trustClass,
    completenessState:
      assessment.completenessState,
    authorityClass: assessment.authorityClass,
    eligibleForOrdinaryAcceptance:
      assessment.eligibleForOrdinaryAcceptance,
    verifiedCompleteClaimAllowed:
      assessment.verifiedCompleteClaimAllowed,
    diagnostics: Object.freeze(
      assessment.diagnostics.map((item) =>
        Object.freeze({
          code: item.code,
          severity: item.severity,
          detail: item.detail,
        }),
      ),
    ),
  });
}

async function prepareSource(
  source:
    | ReturnType<
        typeof createOfficialExportFileMapSource
      >
    | Awaited<
        ReturnType<
          typeof createOfficialExportZipSource
        >
      >,
): Promise<PreparedImportSource> {
  try {
    const result =
      await ingestOfficialOpenAiExport(source);
    const assessment =
      assessOfficialExportIngestion(result);
    const projection =
      importProjection(result, assessment);
    let ownerClosed = false;
    let leaseCount = 0;
    let physicallyClosed = false;
    let physicalClosePromise:
      Promise<void> | null = null;

    const closePhysicalIfUnused =
      (): Promise<void> => {
        if (
          !ownerClosed ||
          leaseCount > 0
        ) {
          return Promise.resolve();
        }
        if (
          physicalClosePromise !== null
        ) {
          return physicalClosePromise;
        }
        physicallyClosed = true;
        physicalClosePromise =
          source.close();
        return physicalClosePromise;
      };

    return Object.freeze({
      result,
      assessment,
      projection,
      discovery: Object.freeze({
        inventoryComplete: true,
        paginationComplete: true,
        detailTerminationProven: true,
        detailCompleteConversationIds:
          Object.freeze(
            result.candidates.map(
              (candidate) =>
                String(
                  candidate.identity.id,
                ),
            ),
          ),
        paginationRequired: false,
        paginationProofs:
          Object.freeze([]),
      }),
      readEntryBytes(
        path: string,
        maxBytes: number,
      ): Promise<Uint8Array> {
        if (physicallyClosed) {
          return Promise.reject(
            new Error(
              "prepared import source is closed",
            ),
          );
        }
        return source.readEntryBytes(
          path,
          maxBytes,
        );
      },
      retain(): () => Promise<void> {
        if (ownerClosed) {
          throw new Error(
            "prepared import source is retired",
          );
        }
        leaseCount += 1;
        let released = false;
        return async (): Promise<void> => {
          if (released) {
            return;
          }
          released = true;
          leaseCount -= 1;
          await closePhysicalIfUnused();
        };
      },
      close(): Promise<void> {
        ownerClosed = true;
        return closePhysicalIfUnused();
      },
    });
  } catch (error) {
    await source.close();
    throw error;
  }
}

export async function prepareOfficialExportFileForUi(
  file: File,
): Promise<PreparedImportSource> {
  const lower = file.name.toLocaleLowerCase();
  if (lower.endsWith(".zip")) {
    return prepareSource(
      await createOfficialExportZipSource(
        file,
        file.name,
      ),
    );
  }
  if (lower.endsWith(".json")) {
    if (
      file.size >
      DEFAULT_MAX_CONVERSATION_JSON_BYTES
    ) {
      throw new SelectionImportUiError(
        "IMPORT_FILE_TOO_LARGE",
        "conversations JSON exceeds the configured 256 MiB import limit",
      );
    }
    const text = await file.text();
    return prepareSource(
      createOfficialExportFileMapSource(
        { "conversations.json": text },
        {
          kind: "conversations-json",
          sourceRef: file.name,
        },
      ),
    );
  }
  throw new SelectionImportUiError(
    "UNSUPPORTED_IMPORT_FILE",
    "official export UI accepts .zip or .json",
  );
}

export async function preparePastedConversationsJsonForUi(
  text: string,
  sourceRef = "manual-conversations.json",
): Promise<PreparedImportSource> {
  return prepareSource(
    createOfficialExportFileMapSource(
      { "conversations.json": text },
      {
        kind: "conversations-json",
        sourceRef,
      },
    ),
  );
}

export async function assessOfficialExportFileForUi(
  file: File,
): Promise<ImportAssessmentProjection> {
  const prepared =
    await prepareOfficialExportFileForUi(file);
  try {
    return prepared.projection;
  } finally {
    await prepared.close();
  }
}

export async function assessPastedConversationsJsonForUi(
  text: string,
  sourceRef = "manual-conversations.json",
): Promise<ImportAssessmentProjection> {
  const prepared =
    await preparePastedConversationsJsonForUi(
      text,
      sourceRef,
    );
  try {
    return prepared.projection;
  } finally {
    await prepared.close();
  }
}

function toggle(
  values: readonly string[],
  value: string,
  checked: boolean,
): readonly string[] {
  const next = new Set(values);
  if (checked) {
    next.add(value);
  } else {
    next.delete(value);
  }
  return stableStrings([...next]);
}

export interface InventoryScopeCounts {
  readonly general: number;
  readonly projects: number;
  readonly active: number;
  readonly starred: number;
  readonly archived: number;
}

/** Per-scope/status counts over the whole discovered inventory (DS-3). */
export function inventoryScopeCounts(
  inventory: ReconciledArchiveInventory,
): InventoryScopeCounts {
  let general = 0;
  let projects = 0;
  let active = 0;
  let starred = 0;
  let archived = 0;
  for (const record of inventory.conversations) {
    if (record.scopes.includes("general")) general += 1;
    if (record.scopes.includes("projects")) projects += 1;
    if (record.observedState.active) active += 1;
    if (record.observedState.starred) starred += 1;
    if (record.observedState.archived) archived += 1;
  }
  return Object.freeze({ general, projects, active, starred, archived });
}

export function formatInventoryScopeCounts(
  counts: InventoryScopeCounts,
): string {
  return `Scopes: General ${String(counts.general)} · Projects ${String(counts.projects)} · active ${String(counts.active)} · starred ${String(counts.starred)} · archived ${String(counts.archived)}`;
}

function emptySelectionIds(): readonly string[] {
  return Object.freeze([]);
}

export function selectAllInventorySelection(
  inventory: ReconciledArchiveInventory,
): Pick<
  SelectionUiState,
  | "selectedConversationIds"
  | "selectedProjectSourceIds"
  | "selectedAttachmentIds"
  | "selectedGroupIds"
> {
  return Object.freeze({
    selectedConversationIds: stableStrings(
      inventory.conversations.map((record) =>
        String(record.identity.id),
      ),
    ),
    selectedProjectSourceIds: stableStrings(
      inventory.projectSources.map((record) =>
        String(record.identity.id),
      ),
    ),
    selectedAttachmentIds: stableStrings(
      inventory.conversationAttachments.map(
        (record) => record.identity.assetId,
      ),
    ),
    selectedGroupIds: emptySelectionIds(),
  });
}

export function clearAllInventorySelection(): Pick<
  SelectionUiState,
  | "selectedConversationIds"
  | "selectedProjectSourceIds"
  | "selectedAttachmentIds"
  | "selectedGroupIds"
> {
  return Object.freeze({
    selectedConversationIds: emptySelectionIds(),
    selectedProjectSourceIds: emptySelectionIds(),
    selectedAttachmentIds: emptySelectionIds(),
    selectedGroupIds: emptySelectionIds(),
  });
}

function inputLabel(
  documentValue: Document,
  labelText: string,
  input: HTMLInputElement,
): HTMLLabelElement {
  const label = documentValue.createElement("label");
  label.className = "selection-option";
  const span = documentValue.createElement("span");
  span.textContent = labelText;
  label.append(input, span);
  return label;
}

function diagnosticText(
  assessment: ImportAssessmentProjection,
): string {
  const base = [
    `${assessment.sourceKind}: ${assessment.sourceRef}`,
    `trust ${assessment.trustClass}`,
    `completeness ${assessment.completenessState}`,
    `authority ${assessment.authorityClass}`,
    `candidates ${String(assessment.candidateCount)}`,
    `assets ${String(assessment.assetCount)}`,
    assessment.eligibleForOrdinaryAcceptance
      ? "ordinary acceptance eligible"
      : "acceptance decided per conversation at run time (independent verification pending)",
    "fallback source: used only when signed-in acquisition is unavailable",
  ];
  return base.join(" · ");
}

export function mountSelectionImportUi(input: {
  readonly manager: OperationalManagerController;
  readonly inventory: ReconciledArchiveInventory;
  readonly metadata?:
    readonly ConversationSelectionMetadata[];
  readonly groups?:
    readonly ConversationSelectionGroup[];
  readonly initialState?: SelectionUiState;
  readonly onPreparedImport?: (
    source: PreparedImportSource,
  ) => void | Promise<void>;
  readonly onProjectionChange?: (
    projection: SelectionUiProjection,
  ) => void;
}): SelectionImportUiController {
  const shadow = input.manager.host.shadowRoot;
  if (shadow === null) {
    throw new Error(
      "T044 requires the T042 manager ShadowRoot",
    );
  }
  const section = shadow.querySelector<HTMLElement>(
    '[data-cbm-section="selection-import"]',
  );
  if (section === null) {
    throw new Error(
      "T044 selection/import slot is missing",
    );
  }
  const selectedSection = section;
  selectedSection.dataset.cbmSelectionStatus =
    "mounted";
  const documentValue =
    input.manager.host.ownerDocument;
  let inventory =
    input.inventory;
  let metadata:
    readonly ConversationSelectionMetadata[] =
    input.metadata ??
    Object.freeze([]);
  const configuredGroups =
    Object.freeze([
      ...(input.groups ??
        Object.freeze(
          [] as ConversationSelectionGroup[],
        )),
    ]);
  const initialReconciliation =
    reconcileSelectionRefresh({
      inventory,
      state:
        input.initialState ??
        defaultSelectionUiState(),
      groups: configuredGroups,
    });
  let activeGroups =
    initialReconciliation.groups;
  let state =
    initialReconciliation.state;
  let lastImport:
    ImportAssessmentProjection | null = null;
  let preparedImport:
    PreparedImportSource | null = null;
  let importError: string | null = null;
  let selectionError: string | null = null;
  let importRequestSequence = 0;
  let focusAfterRender:
    "search" | null = null;
  let advancedImportOpen = false;
  let filtersOpenNarrow = false;
  const SELECTION_WIDE_MIN_PX = 640;
  const SELECTION_NARROW_MAX_PX = 616;
  let selectionLayout: "wide" | "narrow" = "narrow";
  let measuredWidth: number | null = null;
  const isWide = (): boolean => selectionLayout === "wide";
  let filtersDetails: HTMLDetailsElement | null = null;
  const syncFiltersLayout = (): void => {
    if (filtersDetails === null) return;
    filtersDetails.open = isWide() || filtersOpenNarrow;
  };
  const fallbackContentWidth = (): number => {
    const view = documentValue.defaultView;
    const style = view?.getComputedStyle(selectedSection);
    const horizontal =
      (Number.parseFloat(style?.paddingLeft ?? "0") || 0) +
      (Number.parseFloat(style?.paddingRight ?? "0") || 0);
    return Math.max(0, selectedSection.clientWidth - horizontal);
  };
  const applyLayoutWidth = (width: number): void => {
    measuredWidth = width;
    if (width >= SELECTION_WIDE_MIN_PX) {
      selectionLayout = "wide";
    } else if (width < SELECTION_NARROW_MAX_PX) {
      selectionLayout = "narrow";
    }
    selectedSection.dataset.cbmSelectionLayout = selectionLayout;
    selectedSection.dataset.cbmSelectionWidth = String(
      Math.round(width),
    );
    syncFiltersLayout();
  };
  const ResizeObserverCtor = (
    documentValue.defaultView as
      | (Window & { ResizeObserver?: typeof ResizeObserver })
      | null
  )?.ResizeObserver;
  const layoutObserver =
    typeof ResizeObserverCtor === "function"
      ? new ResizeObserverCtor((entries) => {
          const entry = entries[entries.length - 1];
          applyLayoutWidth(
            entry?.contentRect.width ?? fallbackContentWidth(),
          );
        })
      : null;
  applyLayoutWidth(fallbackContentWidth());
  layoutObserver?.observe(selectedSection);
  const updateFooterCount = (count: number, sourceCount = 0): void => {
    const root = selectedSection.getRootNode() as
      | Document
      | ShadowRoot;
    const footer = root.querySelector?.(
      "[data-cbm-selection-footer-count]",
    );
    if (footer !== null && footer !== undefined) {
      footer.textContent = formatSelectionFooterCount(count, sourceCount);
    }
  };
  type FocusTarget = {
    readonly itemAttr: string | null;
    readonly itemId: string | null;
    readonly key: string | null;
  };
  const ITEM_ATTRS = [
    ["data-conversation-id", "conversationId"],
    ["data-project-id", "projectId"],
    ["data-source-id", "sourceId"],
    ["data-attachment-id", "attachmentId"],
    ["data-group-id", "groupId"],
  ] as const;
  function captureFocus(): FocusTarget | null {
    const root = selectedSection.getRootNode() as
      | Document
      | ShadowRoot;
    const active = root.activeElement;
    if (
      active === null ||
      active === undefined ||
      !selectedSection.contains(active)
    ) {
      return null;
    }
    const el = active as HTMLElement;
    let itemAttr: string | null = null;
    let itemId: string | null = null;
    for (const [attr, key] of ITEM_ATTRS) {
      const id = el.dataset[key];
      if (id !== undefined) {
        itemAttr = attr;
        itemId = id;
        break;
      }
    }
    const key = el.getAttribute("data-cbm-focus-key");
    if (itemId === null && key === null) return null;
    return { itemAttr, itemId, key };
  }
  function restoreFocus(target: FocusTarget | null): void {
    if (target === null) return;
    const all = (selector: string): HTMLElement[] =>
      Array.from(
        selectedSection.querySelectorAll<HTMLElement>(selector),
      );
    const usable = (el: HTMLElement | undefined): el is HTMLElement =>
      el !== undefined &&
      !(el as HTMLButtonElement | HTMLInputElement).disabled;
    const byKey = (key: string): HTMLElement | undefined =>
      all("[data-cbm-focus-key]").find(
        (e) => e.getAttribute("data-cbm-focus-key") === key,
      );
    // 1. same item ID
    if (target.itemAttr !== null && target.itemId !== null) {
      const attr = target.itemAttr;
      const match = all(`[${attr}]`).find(
        (e) => e.getAttribute(attr) === target.itemId,
      );
      if (usable(match)) {
        match.focus();
        return;
      }
    }
    if (target.key !== null) {
      // 2. same focus key
      const sameKey = byKey(target.key);
      if (usable(sameKey)) {
        sameKey.focus();
        return;
      }
      // 3. sibling pager control
      const pagerMatch = /^pager:([^:]+):(previous|next)$/.exec(
        target.key,
      );
      if (pagerMatch !== null) {
        const sibling = byKey(
          `pager:${pagerMatch[1] ?? ""}:${pagerMatch[2] === "next" ? "previous" : "next"}`,
        );
        if (usable(sibling)) {
          sibling.focus();
          return;
        }
      }
    }
    // 4. first toolbar button
    all(".selection-toolbar button").find((b) => usable(b))?.focus();
  }
  const withKey = <T extends HTMLElement>(
    element: T,
    key: string,
  ): T => {
    element.setAttribute("data-cbm-focus-key", key);
    return element;
  };  let destroyed = false;
  let conversationPage = 0;
  let sourcePage = 0;
  let attachmentPage = 0;
  let failureOnly = false;
  let inventoryOrigin: "live-scan" | null = null;
  let failureIds = new Set<string>();
  const SELECTION_PAGE_SIZE = 100;

  function pageConversationIds(
    conversations: readonly SelectionConversationRow[],
  ): readonly string[] {
    const failureFiltered = failureOnly
      ? conversations.filter((row) =>
          failureIds.has(row.conversationId),
        )
      : conversations;
    const pageCount = Math.max(
      1,
      Math.ceil(
        failureFiltered.length / SELECTION_PAGE_SIZE,
      ),
    );
    const page = Math.min(
      Math.max(conversationPage, 0),
      pageCount - 1,
    );
    const pageStart = page * SELECTION_PAGE_SIZE;
    return failureFiltered
      .slice(
        pageStart,
        pageStart + SELECTION_PAGE_SIZE,
      )
      .map((row) => row.conversationId);
  }

  function projection(): SelectionUiProjection {
    return projectSelectionUi({
      inventory,
      ...(metadata.length === 0
        ? {}
        : { metadata }),
      ...(activeGroups.length === 0
        ? {}
        : { groups: activeGroups }),
      state,
    });
  }

  function importFailureMessage(
    error: unknown,
  ): string {
    return error instanceof Error
      ? error.message
      : String(error);
  }

  async function runImportAssessment(
    task: () => Promise<PreparedImportSource>,
  ): Promise<void> {
    const requestSequence =
      importRequestSequence + 1;
    importRequestSequence = requestSequence;

    try {
      const result = await task();
      if (
        destroyed ||
        requestSequence !== importRequestSequence
      ) {
        await result.close();
        return;
      }
      const previous = preparedImport;
      preparedImport = result;
      lastImport = result.projection;
      importError = null;
      if (
        previous !== null &&
        previous !== result
      ) {
        await previous.close();
      }
      await input.onPreparedImport?.(
        result,
      );
    } catch (error) {
      if (
        destroyed ||
        requestSequence !== importRequestSequence
      ) {
        return;
      }
      lastImport = null;
      importError =
        importFailureMessage(error);
    }

    if (
      !destroyed &&
      requestSequence === importRequestSequence
    ) {
      render();
    }
  }

  function replaceState(
    patch: Partial<SelectionUiState>,
  ): boolean {
    const candidate = Object.freeze({
      ...state,
      ...patch,
    });

    try {
      projectSelectionUi({
        inventory,
        ...(metadata.length === 0
          ? {}
          : { metadata }),
        ...(activeGroups.length === 0
          ? {}
          : { groups: activeGroups }),
        state: candidate,
      });
    } catch (error) {
      selectionError =
        importFailureMessage(error);
      render();
      return false;
    }

    state = candidate;
    selectionError = null;
    render();
    return true;
  }

  function render(): void {
    if (destroyed) {
      return;
    }
    const view = projection();
    input.onProjectionChange?.(
      view,
    );
    const focusTarget = captureFocus();
    selectedSection.replaceChildren();
    updateFooterCount(view.selectedConversationIds.length, view.selectedProjectSourceIds.length);

    const heading =
      documentValue.createElement("h2");
    heading.textContent = "Selection and import";
    selectedSection.append(heading);

    const summary =
      documentValue.createElement("p");
    summary.className = "projection-note";
    const excludedCount = Math.max(
      0,
      view.totalConversationCount -
        view.visibleConversationCount,
    );
    const scopeCounts =
      inventoryScopeCounts(inventory);
    summary.textContent =
      formatInventoryScopeCounts(scopeCounts) +
      " · " +
      `${String(view.visibleConversationCount)}/${String(view.totalConversationCount)} conversations visible · ${String(view.totalConversationCount)} discovered · ${String(view.visibleConversationCount)} filtered · ${String(view.selectedConversationIds.length)} selected · ${String(excludedCount)} excluded · ${String(view.dateMetadataUnavailableCount)} unavailable · ${String(view.selectedProjectSourceIds.length)} Project Sources selected · ${String(view.associatedAttachmentCount)} attachments associated`;
    selectedSection.append(summary);

    const toolbar =
      documentValue.createElement("div");
    toolbar.className = "selection-toolbar";
    const selectionCount =
      documentValue.createElement("span");
    selectionCount.className = "selection-count";
    selectionCount.textContent =
      `${String(view.selectedConversationIds.length)} selected`;

    const selectVisible =
      documentValue.createElement("button");
    selectVisible.type = "button";
    selectVisible.className = "control";
    selectVisible.textContent = "Select visible";
    withKey(selectVisible, "toolbar:select-visible");
    selectVisible.addEventListener("click", () => {
      replaceState({
        selectedConversationIds: stableStrings([
          ...state.selectedConversationIds,
          ...pageConversationIds(view.conversations),
        ]),
      });
    });

    const clearVisible =
      documentValue.createElement("button");
    clearVisible.type = "button";
    clearVisible.className = "control";
    clearVisible.textContent = "Clear visible";
    withKey(clearVisible, "toolbar:clear-visible");
    clearVisible.addEventListener("click", () => {
      const visibleIds = new Set(
        pageConversationIds(view.conversations),
      );
      replaceState({
        selectedConversationIds: stableStrings(
          state.selectedConversationIds.filter(
            (id) => !visibleIds.has(id),
          ),
        ),
        selectedGroupIds: Object.freeze([]),
      });
    });

    const selectAll =
      documentValue.createElement("button");
    selectAll.type = "button";
    selectAll.className = "control";
    selectAll.textContent = "Select all";
    withKey(selectAll, "toolbar:select-all");
    selectAll.addEventListener("click", () => {
      replaceState(
        selectAllInventorySelection(inventory),
      );
    });

    const clearAll =
      documentValue.createElement("button");
    clearAll.type = "button";
    clearAll.className = "control";
    clearAll.textContent = "Clear all";
    withKey(clearAll, "toolbar:clear-all");
    clearAll.addEventListener("click", () => {
      replaceState(clearAllInventorySelection());
    });

    toolbar.append(
      selectionCount,
      selectVisible,
      clearVisible,
      selectAll,
      clearAll,
    );
    selectedSection.append(toolbar);

    const filtersAnchor = selectedSection.childNodes.length;
    const filters =
      documentValue.createElement("fieldset");
    filters.className = "selection-grid";
    const legend =
      documentValue.createElement("legend");
    legend.textContent = "Scope and filters";
    filters.append(legend);
    const filterGroup = (
      title: string,
    ): HTMLFieldSetElement => {
      const group =
        documentValue.createElement("fieldset");
      group.className = "selection-filter-group";
      const groupLegend =
        documentValue.createElement("legend");
      groupLegend.textContent = title;
      group.append(groupLegend);
      filters.append(group);
      return group;
    };

    const locationGroup = filterGroup("Location");
    for (const scope of [
      "general",
      "projects",
    ] as const) {
      const box =
        documentValue.createElement("input");
      box.type = "checkbox";
      box.checked =
        state.locationScopes.includes(scope);
      withKey(box, `filter:location:${scope}`);
      box.addEventListener("change", () => {
        replaceState({
          locationScopes: toggle(
            state.locationScopes,
            scope,
            box.checked,
          ) as readonly SelectionLocationScope[],
        });
      });
      locationGroup.append(
        inputLabel(
          documentValue,
          `${scope === "general" ? "General" : "Projects"} (${String(scopeCounts[scope])})`,
          box,
        ),
      );
    }

    const statusGroup = filterGroup("Status");
    for (const status of [
      "active",
      "starred",
      "archived",
    ] as const) {
      const box =
        documentValue.createElement("input");
      box.type = "checkbox";
      box.checked = state.statuses.includes(status);
      withKey(box, `filter:status:${status}`);
      box.addEventListener("change", () => {
        replaceState({
          statuses: toggle(
            state.statuses,
            status,
            box.checked,
          ) as readonly SelectionStatusFilter[],
        });
      });
      statusGroup.append(
        inputLabel(
          documentValue,
          `${status === "active" ? "Active" : status === "starred" ? "Starred" : "Archived"} (${String(scopeCounts[status])})`,
          box,
        ),
      );
    }

    const searchGroup = filterGroup("Search");
    const search =
      documentValue.createElement("input");
    search.type = "search";
    search.value = state.search;
    search.placeholder =
      "Search title, ID, or project";
    search.setAttribute(
      "aria-label",
      "Search conversations",
    );
    withKey(search, "filter:search");
    search.addEventListener("input", () => {
      focusAfterRender = "search";
      replaceState({ search: search.value });
    });
    searchGroup.append(search);

    const dateGroup = filterGroup("Date range");
    for (const [kind, labelText] of [
      ["dateFrom", "From date"],
      ["dateTo", "To date"],
    ] as const) {
      const date =
        documentValue.createElement("input");
      date.type = "date";
      date.value = state[kind] ?? "";
      date.setAttribute("aria-label", labelText);
      withKey(date, `filter:${kind}`);
      date.addEventListener("change", () => {
        replaceState({
          [kind]:
            date.value.trim().length === 0
              ? null
              : date.value,
        });
      });
      dateGroup.append(date);
    }
    const filtersBox =
      documentValue.createElement("details");
    filtersBox.className = "selection-filters";
    const filtersSummary =
      documentValue.createElement("summary");
    filtersSummary.textContent = "Filters";
    filtersBox.append(filtersSummary, filters);
    filtersBox.addEventListener("toggle", () => {
      if (!isWide()) filtersOpenNarrow = filtersBox.open;
    });
    filtersDetails = filtersBox;
    selectedSection.append(filtersBox);

    const hasInventory =
      view.totalConversationCount > 0 || view.projects.length > 0;
    if (hasInventory) {
      const projectHeading =
        documentValue.createElement("h3");
      projectHeading.textContent = "Projects";
      selectedSection.append(projectHeading);
    }
    const projectList =
      documentValue.createElement("div");
    projectList.className = "selection-grid";
    for (const project of view.projects) {
      const box =
        documentValue.createElement("input");
      box.type = "checkbox";
      box.checked = project.selected;
      box.dataset.projectId =
        project.projectId;
      box.addEventListener("change", () => {
        replaceState({
          projectIds: toggle(
            state.projectIds,
            project.projectId,
            box.checked,
          ),
        });
      });
      projectList.append(
        inputLabel(
          documentValue,
          project.label,
          box,
        ),
      );
    }
    if (view.projects.length > 0) {
      selectedSection.append(projectList);
    } else if (hasInventory) {
      const none = documentValue.createElement("p");
      none.className = "projection-note";
      none.textContent = "No Projects in the scanned inventory.";
      selectedSection.append(none);
    }

    if (view.groups.length > 0) {
      const groupHeading =
        documentValue.createElement("h3");
      groupHeading.textContent = "Groups";
      selectedSection.append(groupHeading);
      const groupList =
        documentValue.createElement("div");
      groupList.className = "selection-grid";
      for (const group of view.groups) {
        const box =
          documentValue.createElement("input");
        box.type = "checkbox";
        box.checked =
          state.selectedGroupIds.includes(
            group.groupId,
          );
        box.dataset.groupId = group.groupId;
        box.addEventListener("change", () => {
          replaceState({
            selectedGroupIds: toggle(
              state.selectedGroupIds,
              group.groupId,
              box.checked,
            ),
          });
        });
        groupList.append(
          inputLabel(
            documentValue,
            `${group.label} (${String(group.conversationIds.length)})`,
            box,
          ),
        );
      }
      selectedSection.append(groupList);
    }

    const conversationHeading =
      documentValue.createElement("h3");
    conversationHeading.textContent =
      "Conversations";
    selectedSection.append(conversationHeading);
    const failureToggle =
      documentValue.createElement("button");
    failureToggle.type = "button";
    failureToggle.className = "control";
    failureToggle.textContent = failureOnly
      ? "Showing problem and previous-run failures"
      : "Show problem and previous-run failures";
    withKey(failureToggle, "toolbar:failure-toggle");
    failureToggle.addEventListener("click", () => {
      failureOnly = !failureOnly;
      conversationPage = 0;
      render();
    });
    const selectFailures =
      documentValue.createElement("button");
    selectFailures.type = "button";
    selectFailures.className = "control";
    selectFailures.textContent =
      "Select those failures";
    withKey(selectFailures, "toolbar:select-failures");
    selectFailures.disabled = failureIds.size === 0;
    selectFailures.addEventListener("click", () => {
      replaceState({
        selectedConversationIds: stableStrings([
          ...state.selectedConversationIds,
          ...failureIds,
        ]),
      });
    });
    const failureTools =
      documentValue.createElement("div");
    failureTools.className = "selection-toolbar selection-toolbar-inline";
    failureTools.append(failureToggle, selectFailures);
    selectedSection.append(failureTools);

    const failureFiltered = failureOnly
      ? view.conversations.filter((row) =>
          failureIds.has(row.conversationId),
        )
      : view.conversations;
    const pageCount = Math.max(
      1,
      Math.ceil(failureFiltered.length / SELECTION_PAGE_SIZE),
    );
    if (conversationPage >= pageCount) {
      conversationPage = pageCount - 1;
    }
    const pageStart = conversationPage * SELECTION_PAGE_SIZE;
    const pageRows = failureFiltered.slice(
      pageStart,
      pageStart + SELECTION_PAGE_SIZE,
    );
    const pageNote =
      documentValue.createElement("p");
    pageNote.className = "projection-note";
    pageNote.textContent =
      view.totalConversationCount === 0
        ? inventoryOrigin === "live-scan"
          ? "The signed-in scan finished and found no conversations in the selected scan scopes. Check Settings \u2014 Scan scopes, then scan again."
          : "No conversations listed yet. Use Scan ChatGPT on the Dashboard tab to list your signed-in conversations."
        : failureFiltered.length === 0
        ? "No conversations in this view."
        : `Showing ${String(pageStart + 1)}–${String(pageStart + pageRows.length)} of ${String(failureFiltered.length)}`;
    selectedSection.append(pageNote);
    const conversationList =
      documentValue.createElement("div");
    conversationList.className =
      "selection-list";
    conversationList.style.maxHeight = "480px";
    conversationList.style.overflow = "auto";
    for (const row of pageRows) {
      const box =
        documentValue.createElement("input");
      box.type = "checkbox";
      box.checked = row.selected;
      box.dataset.conversationId =
        row.conversationId;
      box.addEventListener("change", () => {
        replaceState({
          selectedConversationIds: toggle(
            state.selectedConversationIds,
            row.conversationId,
            box.checked,
          ),
        });
      });
      const details = [
        row.title,
        row.active ? "active" : null,
        row.starred ? "starred" : null,
        row.archived ? "archived" : null,
        row.observedAt ?? "date unavailable",
      ]
        .filter(
          (value): value is string =>
            value !== null,
        )
        .join(" · ");
      conversationList.append(
        inputLabel(documentValue, details, box),
      );
    }
    if (pageRows.length > 0) selectedSection.append(conversationList);
    if (pageCount > 1) {
      const pager =
        documentValue.createElement("div");
      pager.className = "selection-toolbar selection-toolbar-inline";
      const previous =
        documentValue.createElement("button");
      previous.type = "button";
      previous.className = "control";
      previous.textContent = "Previous conversations";
      previous.disabled = conversationPage === 0;
      previous.addEventListener("click", () => {
        conversationPage -= 1;
        render();
      });
      const next =
        documentValue.createElement("button");
      next.type = "button";
      next.className = "control";
      next.textContent = "Next conversations";
      next.disabled = conversationPage >= pageCount - 1;
      withKey(previous, "pager:conversations:previous");
      withKey(next, "pager:conversations:next");
      next.addEventListener("click", () => {
        conversationPage += 1;
        render();
      });
      pager.append(previous, next);
      selectedSection.append(pager);
    }

    const visibility =
      documentValue.createElement("div");
    visibility.className = "selection-grid";
    for (const [
      key,
      labelText,
      checked,
    ] of [
      [
        "showProjectSources",
        "Show Project Sources",
        state.showProjectSources,
      ],
      [
        "showAttachments",
        "Show attachments",
        state.showAttachments,
      ],
    ] as const) {
      const box =
        documentValue.createElement("input");
      box.type = "checkbox";
      box.checked = checked;
      withKey(box, `visibility:${key}`);
      box.addEventListener("change", () => {
        replaceState({ [key]: box.checked });
      });
      visibility.append(
        inputLabel(documentValue, labelText, box),
      );
    }
    selectedSection.append(visibility);

    if (state.showProjectSources) {
      const sourceHeading =
        documentValue.createElement("h3");
      sourceHeading.textContent =
        "Project Sources";
      selectedSection.append(sourceHeading);
      const sourceList =
        documentValue.createElement("div");
      sourceList.className = "selection-list";
      const clearSources =
        documentValue.createElement("button");
      clearSources.type = "button";
      clearSources.className = "control";
      clearSources.textContent = "Clear sources";
      withKey(clearSources, "sources:clear");
      clearSources.addEventListener("click", () => {
        replaceState({
          selectedProjectSourceIds: Object.freeze([]),
        });
      });
      selectedSection.append(clearSources);
      const sourcePageCount = Math.max(
        1,
        Math.ceil(
          view.projectSources.length / SELECTION_PAGE_SIZE,
        ),
      );
      if (sourcePage >= sourcePageCount) {
        sourcePage = sourcePageCount - 1;
      }
      const sourceStart = sourcePage * SELECTION_PAGE_SIZE;
      const sourceRows = view.projectSources.slice(
        sourceStart,
        sourceStart + SELECTION_PAGE_SIZE,
      );
      const sourceNote =
        documentValue.createElement("p");
      sourceNote.className = "projection-note";
      sourceNote.textContent =
        view.projectSources.length === 0
          ? "No Project Sources in this view."
          : `Showing ${String(sourceStart + 1)}–${String(sourceStart + sourceRows.length)} of ${String(view.projectSources.length)}`;
      selectedSection.append(sourceNote);
      for (const row of sourceRows) {
        const box =
          documentValue.createElement("input");
        box.type = "checkbox";
        box.checked = row.selected;
        box.dataset.sourceId = row.sourceId;
        box.addEventListener("change", () => {
          replaceState({
            selectedProjectSourceIds: toggle(
              state.selectedProjectSourceIds,
              row.sourceId,
              box.checked,
            ),
          });
        });
        sourceList.append(
          inputLabel(
            documentValue,
            `${row.label} · ${row.mimeTypes.join(", ") || "type unavailable"}`,
            box,
          ),
        );
      }
      if (sourceRows.length > 0) selectedSection.append(sourceList);
      if (sourcePageCount > 1) {
        const pager =
          documentValue.createElement("div");
        pager.className = "selection-toolbar selection-toolbar-inline";
        const previous =
          documentValue.createElement("button");
        previous.type = "button";
        previous.className = "control";
        previous.textContent = "Previous sources";
        previous.disabled = sourcePage === 0;
        previous.addEventListener("click", () => {
          sourcePage -= 1;
          render();
        });
        const next =
          documentValue.createElement("button");
        next.type = "button";
        next.className = "control";
        next.textContent = "Next sources";
        next.disabled = sourcePage >= sourcePageCount - 1;
        withKey(previous, "pager:sources:previous");
        withKey(next, "pager:sources:next");
        next.addEventListener("click", () => {
          sourcePage += 1;
          render();
        });
        pager.append(previous, next);
        selectedSection.append(pager);
      }
    }

    if (state.showAttachments) {
      const attachmentHeading =
        documentValue.createElement("h3");
      attachmentHeading.textContent =
        "Attachments";
      selectedSection.append(attachmentHeading);
      const attachmentList =
        documentValue.createElement("div");
      attachmentList.className =
        "selection-list";
      const attachmentPageCount = Math.max(
        1,
        Math.ceil(
          view.attachments.length / SELECTION_PAGE_SIZE,
        ),
      );
      if (attachmentPage >= attachmentPageCount) {
        attachmentPage = attachmentPageCount - 1;
      }
      const attachmentStart =
        attachmentPage * SELECTION_PAGE_SIZE;
      const attachmentRows = view.attachments.slice(
        attachmentStart,
        attachmentStart + SELECTION_PAGE_SIZE,
      );
      const attachmentNote =
        documentValue.createElement("p");
      attachmentNote.className = "projection-note";
      attachmentNote.textContent =
        view.attachments.length === 0
          ? "No attachments in this view."
          : `Showing ${String(attachmentStart + 1)}–${String(attachmentStart + attachmentRows.length)} of ${String(view.attachments.length)}`;
      selectedSection.append(attachmentNote);
      for (const row of attachmentRows) {
        const box =
          documentValue.createElement("input");
        box.type = "checkbox";
        box.checked = row.selected;
        box.dataset.attachmentId =
          row.attachmentId;
        box.addEventListener("change", () => {
          replaceState({
            selectedAttachmentIds: toggle(
              state.selectedAttachmentIds,
              row.attachmentId,
              box.checked,
            ),
          });
        });
        attachmentList.append(
          inputLabel(
            documentValue,
            `${row.label} · ${row.mimeTypes.join(", ") || "type unavailable"}`,
            box,
          ),
        );
      }
      if (attachmentRows.length > 0) selectedSection.append(attachmentList);
      if (attachmentPageCount > 1) {
        const pager =
          documentValue.createElement("div");
        pager.className = "selection-toolbar selection-toolbar-inline";
        const previous =
          documentValue.createElement("button");
        previous.type = "button";
        previous.className = "control";
        previous.textContent = "Previous attachments";
        previous.disabled = attachmentPage === 0;
        previous.addEventListener("click", () => {
          attachmentPage -= 1;
          render();
        });
        const next =
          documentValue.createElement("button");
        next.type = "button";
        next.className = "control";
        next.textContent = "Next attachments";
        next.disabled =
          attachmentPage >= attachmentPageCount - 1;
        withKey(previous, "pager:attachments:previous");
        withKey(next, "pager:attachments:next");
        next.addEventListener("click", () => {
          attachmentPage += 1;
          render();
        });
        pager.append(previous, next);
        selectedSection.append(pager);
      }
    }

    if (selectionError !== null) {
      const warning =
        documentValue.createElement("p");
      warning.className = "selection-warning";
      warning.setAttribute("role", "alert");
      warning.textContent = selectionError;
      selectedSection.append(warning);
    }

    if (view.dateMetadataUnavailableCount > 0) {
      const warning =
        documentValue.createElement("p");
      warning.className = "selection-warning";
      warning.textContent =
        `${String(view.dateMetadataUnavailableCount)} conversation(s) lack date metadata; date filters exclude them.`;
      selectedSection.append(warning);
    }

    const advancedImport =
      documentValue.createElement("details");
    advancedImport.className =
      "disclosure advanced-source";
    advancedImport.open =
      advancedImportOpen;
    advancedImport.addEventListener(
      "toggle",
      () => {
        advancedImportOpen =
          advancedImport.open;
      },
    );
    const advancedSummary =
      documentValue.createElement("summary");
    advancedSummary.textContent =
      "Advanced source / recovery import";
    const advancedBody =
      documentValue.createElement("div");
    advancedBody.className =
      "disclosure-body";
    const importHeading =
      documentValue.createElement("h3");
    importHeading.textContent =
      "Official export / manual import";
    const importIntro =
      documentValue.createElement("p");
    importIntro.className = "projection-note";
    importIntro.textContent =
      "Live signed-in ChatGPT is the normal source. Use ZIP/JSON import only as an explicit fallback or recovery source.";
    advancedBody.append(
      importHeading,
      importIntro,
    );

    const file =
      documentValue.createElement("input");
    file.type = "file";
    file.accept =
      ".zip,.json,application/zip,application/json";
    file.setAttribute(
      "aria-label",
      "Choose official ChatGPT export ZIP or conversations JSON",
    );

    const assessFile =
      documentValue.createElement("button");
    assessFile.type = "button";
    assessFile.className = "control";
    assessFile.textContent =
      "Assess selected export";
    assessFile.addEventListener(
      "click",
      () => {
        void runImportAssessment(async () => {
          const selected = file.files?.[0];
          if (selected === undefined) {
            throw new SelectionImportUiError(
              "IMPORT_FILE_REQUIRED",
              "choose a ZIP or JSON export before assessment",
            );
          }
          return prepareOfficialExportFileForUi(
            selected,
          );
        });
      },
    );

    const manual =
      documentValue.createElement("textarea");
    manual.rows = 5;
    manual.placeholder =
      "Paste conversations.json content for manual local import";
    manual.setAttribute(
      "aria-label",
      "Pasted conversations JSON",
    );

    const assessManual =
      documentValue.createElement("button");
    assessManual.type = "button";
    assessManual.className = "control";
    assessManual.textContent =
      "Assess pasted conversations JSON";
    assessManual.addEventListener(
      "click",
      () => {
        const pasted = manual.value;
        void runImportAssessment(() =>
          preparePastedConversationsJsonForUi(
            pasted,
          ),
        );
      },
    );

    advancedBody.append(
      file,
      assessFile,
      manual,
      assessManual,
    );

    const diagnostic =
      documentValue.createElement("div");
    diagnostic.className =
      "source-diagnostics";
    diagnostic.setAttribute(
      "aria-live",
      "polite",
    );
    diagnostic.setAttribute(
      "role",
      importError === null
        ? "status"
        : "alert",
    );
    if (importError !== null) {
      diagnostic.textContent =
        `Import assessment failed: ${importError}`;
    } else if (lastImport === null) {
      diagnostic.textContent =
        "No import source has been assessed. Source trust and completeness are intentionally unclaimed.";
    } else {
      const title =
        documentValue.createElement("strong");
      title.textContent =
        diagnosticText(lastImport);
      diagnostic.append(title);
      for (const item of lastImport.diagnostics) {
        const line =
          documentValue.createElement("p");
        line.textContent =
          `${item.severity}: ${item.code} · ${item.detail}`;
        diagnostic.append(line);
      }
    }
    advancedBody.append(diagnostic);
    advancedImport.append(
      advancedSummary,
      advancedBody,
    );
    selectedSection.append(advancedImport);

    const layout = documentValue.createElement("div");
    layout.className = "selection-layout";
    const mainColumn = documentValue.createElement("div");
    mainColumn.className = "selection-main";
    mainColumn.style.display = "grid";
    mainColumn.style.gap = "10px";
    const trailing = Array.from(selectedSection.childNodes).slice(
      filtersAnchor + 1,
    );
    mainColumn.append(...trailing);
    layout.append(filtersBox, mainColumn);
    selectedSection.append(layout);
    syncFiltersLayout();
    if (focusAfterRender !== "search") {
      restoreFocus(focusTarget);
    }

    if (focusAfterRender === "search") {
      focusAfterRender = null;
      search.focus();
      const caret = search.value.length;
      search.setSelectionRange(caret, caret);
    }
  }

  const controller: SelectionImportUiController =
    Object.freeze({
      version: SELECTION_IMPORT_UI_VERSION,
      getState: () => state,
      getProjection: projection,
      setFailureConversationIds(
        conversationIds: readonly string[],
      ): void {
        failureIds = new Set(conversationIds);
        render();
      },
      getLastImportAssessment: () =>
        lastImport,
      getPreparedImportSource: () =>
        preparedImport,
      setInventory(
        nextInventory:
          ReconciledArchiveInventory,
        nextMetadata:
          readonly ConversationSelectionMetadata[] =
          Object.freeze([]),
        origin?: "live-scan",
      ): void {
        inventoryOrigin = origin ?? null;
        inventory = nextInventory;
        metadata =
          Object.freeze([
            ...nextMetadata,
          ]);
        const reconciled =
          reconcileSelectionRefresh({
            inventory,
            state,
            groups: configuredGroups,
          });
        state = reconciled.state;
        activeGroups =
          reconciled.groups;
        selectionError = null;
        render();
      },
      setState(next: SelectionUiState): void {
        projectSelectionUi({
          inventory,
          ...(metadata.length === 0
            ? {}
            : { metadata }),
          ...(activeGroups.length === 0
            ? {}
            : { groups: activeGroups }),
          state: next,
        });
        state = next;
        selectionError = null;
        render();
      },
      refresh: render,
      destroy(): void {
        destroyed = true;
        importRequestSequence += 1;
        delete selectedSection.dataset.cbmSelectionStatus;
        layoutObserver?.disconnect();
        void preparedImport?.close();
        preparedImport = null;
        selectedSection.replaceChildren();
      },
    });

  render();
  return controller;
}
