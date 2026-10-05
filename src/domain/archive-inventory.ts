import type {
  ConversationIdentity,
  ConversationId,
  ProjectIdentity,
  ProjectId,
  ProjectSourceIdentity,
} from "./identity.js";
import type {
  AttachmentLogicalIdentity,
} from "./attachment-identity.js";

export const SUPPORTED_ARCHIVE_SCAN_SCOPES = [
  "general",
  "projects",
  "starred",
  "archived",
] as const;

export const DISABLED_ARCHIVE_SCAN_SCOPES = [
  "library",
] as const;

export type SupportedArchiveScanScope =
  (typeof SUPPORTED_ARCHIVE_SCAN_SCOPES)[number];

export type ArchiveScanScope =
  | SupportedArchiveScanScope
  | (typeof DISABLED_ARCHIVE_SCAN_SCOPES)[number];

export type InventoryJsonValue =
  | null
  | boolean
  | number
  | string
  | readonly InventoryJsonValue[]
  | {
      readonly [key: string]: InventoryJsonValue;
    };

export interface ProjectInventoryObservation {
  readonly kind: "project";
  readonly identity: ProjectIdentity;
  readonly displayName: string;
  readonly metadata: Readonly<
    Record<string, InventoryJsonValue>
  >;
}

export interface ConversationInventoryObservation {
  readonly kind: "conversation";
  readonly identity: ConversationIdentity;
  readonly displayTitle: string;
  readonly scope: SupportedArchiveScanScope;
  /**
   * Required when the observation comes from the Projects scope.
   * Optional for Starred/Archived because those overlapping lists may or
   * may not expose Project context. General observations must not claim
   * Project membership.
   */
  readonly projectIdentity?: ProjectIdentity | null;
}

export interface ProjectSourceInventoryObservation {
  readonly kind: "project-source";
  readonly identity: ProjectSourceIdentity;
  readonly projectIdentity: ProjectIdentity;
  readonly displayName: string;
  readonly mimeType?: string | null;
}

export interface ConversationAttachmentInventoryObservation {
  readonly kind: "conversation-attachment";
  readonly identity: AttachmentLogicalIdentity;
  readonly conversationIdentity: ConversationIdentity;
  readonly displayName: string;
  readonly mimeType?: string | null;
}

export interface DisabledLibraryInventoryObservation {
  readonly kind: "library-item";
  readonly sourceId: string;
  readonly displayName?: string | null;
}

export type ArchiveInventoryObservation =
  | ProjectInventoryObservation
  | ConversationInventoryObservation
  | ProjectSourceInventoryObservation
  | ConversationAttachmentInventoryObservation
  | DisabledLibraryInventoryObservation;

export interface ProjectInventoryRecord {
  readonly identity: ProjectIdentity;
  readonly displayNames: readonly string[];
  readonly metadataSnapshots: readonly Readonly<
    Record<string, InventoryJsonValue>
  >[];
}

export interface ConversationInventoryRecord {
  readonly identity: ConversationIdentity;
  readonly displayTitles: readonly string[];
  readonly scopes: readonly SupportedArchiveScanScope[];
  readonly projectIds: readonly ProjectId[];
  readonly observedState: {
    /**
     * True only when the same canonical identity was observed in a General
     * or Projects active listing during this inventory pass. It is not the
     * logical inverse of archived.
     */
    readonly active: boolean;
    readonly starred: boolean;
    readonly archived: boolean;
  };
}

export interface ProjectSourceInventoryRecord {
  readonly identity: ProjectSourceIdentity;
  readonly projectIds: readonly ProjectId[];
  readonly displayNames: readonly string[];
  readonly mimeTypes: readonly string[];
}

export interface ConversationAttachmentInventoryRecord {
  readonly identity: AttachmentLogicalIdentity;
  readonly conversationIds: readonly ConversationId[];
  readonly displayNames: readonly string[];
  readonly mimeTypes: readonly string[];
}

export interface ArchiveInventoryExclusion {
  readonly kind: "library-item";
  readonly sourceId: string;
  readonly displayName: string | null;
  readonly reason: "LIBRARY_DISABLED";
}

export interface ArchiveInventoryConflict {
  readonly kind:
    | "conversation-multiple-projects"
    | "project-source-multiple-projects";
  readonly canonicalId: string;
  readonly projectIds: readonly ProjectId[];
}

export interface ArchiveInventoryCounts {
  readonly projects: number;
  readonly conversations: number;
  readonly projectSources: number;
  readonly conversationAttachments: number;
  readonly generalConversations: number;
  readonly projectConversations: number;
  readonly activeConversations: number;
  readonly starredConversations: number;
  readonly archivedConversations: number;
  readonly excludedLibraryItems: number;
}

export interface ReconciledArchiveInventory {
  readonly projects: readonly ProjectInventoryRecord[];
  readonly conversations: readonly ConversationInventoryRecord[];
  readonly projectSources: readonly ProjectSourceInventoryRecord[];
  readonly conversationAttachments:
    readonly ConversationAttachmentInventoryRecord[];
  readonly exclusions: readonly ArchiveInventoryExclusion[];
  readonly conflicts: readonly ArchiveInventoryConflict[];
  readonly counts: ArchiveInventoryCounts;
}

export class ArchiveInventoryError extends Error {
  readonly code:
    | "DISABLED_SCOPE"
    | "INVALID_OBSERVATION"
    | "INVALID_METADATA";

  constructor(
    code: ArchiveInventoryError["code"],
    message: string,
  ) {
    super(message);
    this.name = "ArchiveInventoryError";
    this.code = code;
  }
}

interface ProjectAccumulator {
  readonly identity: ProjectIdentity;
  readonly displayNames: Set<string>;
  readonly metadata: Map<
    string,
    Readonly<Record<string, InventoryJsonValue>>
  >;
}

interface ConversationAccumulator {
  readonly identity: ConversationIdentity;
  readonly displayTitles: Set<string>;
  readonly scopes: Set<SupportedArchiveScanScope>;
  readonly projectIds: Set<ProjectId>;
}

interface ProjectSourceAccumulator {
  readonly identity: ProjectSourceIdentity;
  readonly projectIds: Set<ProjectId>;
  readonly displayNames: Set<string>;
  readonly mimeTypes: Set<string>;
}

interface AttachmentAccumulator {
  readonly identity: AttachmentLogicalIdentity;
  readonly conversationIds: Set<ConversationId>;
  readonly displayNames: Set<string>;
  readonly mimeTypes: Set<string>;
}

function nonEmpty(value: string, label: string): string {
  const normalized = value.trim();
  if (normalized.length === 0) {
    throw new ArchiveInventoryError(
      "INVALID_OBSERVATION",
      label + " must be non-empty",
    );
  }
  return normalized;
}

function optionalMime(value: string | null | undefined): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  const normalized = value.trim().toLowerCase();
  if (normalized.length === 0) {
    throw new ArchiveInventoryError(
      "INVALID_OBSERVATION",
      "mimeType must be non-empty when supplied",
    );
  }
  return normalized;
}

function canonicalJson(value: InventoryJsonValue): string {
  if (value === null) {
    return "null";
  }

  if (typeof value === "string") {
    return JSON.stringify(value);
  }
  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new ArchiveInventoryError(
        "INVALID_METADATA",
        "Project metadata numbers must be finite JSON values",
      );
    }
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    return (
      "[" +
      value.map((entry) => canonicalJson(entry)).join(",") +
      "]"
    );
  }

  const objectValue =
    value as Readonly<Record<string, InventoryJsonValue>>;
  const keys = Object.keys(objectValue).sort((left, right) =>
    left.localeCompare(right),
  );
  return (
    "{" +
    keys
      .map(
        (key) =>
          JSON.stringify(key) +
          ":" +
          canonicalJson(objectValue[key] ?? null),
      )
      .join(",") +
    "}"
  );
}

function freezeJson(
  value: InventoryJsonValue,
): InventoryJsonValue {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean" ||
    typeof value === "number"
  ) {
    canonicalJson(value);
    return value;
  }

  if (Array.isArray(value)) {
    return Object.freeze(value.map((entry) => freezeJson(entry)));
  }

  const source =
    value as Readonly<Record<string, InventoryJsonValue>>;
  const target: Record<string, InventoryJsonValue> = {};
  for (const key of Object.keys(source)) {
    const item = source[key];
    if (item === undefined) {
      throw new ArchiveInventoryError(
        "INVALID_METADATA",
        "Project metadata cannot contain undefined values",
      );
    }
    Object.defineProperty(target, key, {
      value: freezeJson(item),
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }
  return Object.freeze(target);
}

function freezeMetadata(
  metadata: Readonly<Record<string, InventoryJsonValue>>,
): Readonly<Record<string, InventoryJsonValue>> {
  return freezeJson(metadata) as Readonly<
    Record<string, InventoryJsonValue>
  >;
}

function sortedStrings<T extends string>(
  values: ReadonlySet<T>,
): readonly T[] {
  return Object.freeze(
    Array.from(values).sort((left, right) =>
      left.localeCompare(right),
    ),
  );
}

function sortedScopes(
  values: ReadonlySet<SupportedArchiveScanScope>,
): readonly SupportedArchiveScanScope[] {
  const order = new Map<SupportedArchiveScanScope, number>(
    SUPPORTED_ARCHIVE_SCAN_SCOPES.map((scope, index) => [
      scope,
      index,
    ]),
  );
  return Object.freeze(
    Array.from(values).sort(
      (left, right) =>
        (order.get(left) ?? 0) - (order.get(right) ?? 0),
    ),
  );
}

export function isSupportedArchiveScanScope(
  scope: string,
): scope is SupportedArchiveScanScope {
  return (
    SUPPORTED_ARCHIVE_SCAN_SCOPES as readonly string[]
  ).includes(scope);
}

export function assertSupportedArchiveScanScope(
  scope: string,
): SupportedArchiveScanScope {
  if (isSupportedArchiveScanScope(scope)) {
    return scope;
  }
  if (
    (DISABLED_ARCHIVE_SCAN_SCOPES as readonly string[]).includes(
      scope,
    )
  ) {
    throw new ArchiveInventoryError(
      "DISABLED_SCOPE",
      "ChatGPT Library is disabled by the current archive contract",
    );
  }
  throw new ArchiveInventoryError(
    "INVALID_OBSERVATION",
    "unknown archive scan scope: " + scope,
  );
}

function addProject(
  projects: Map<string, ProjectAccumulator>,
  observation: ProjectInventoryObservation,
): void {
  const key = observation.identity.id;
  const displayName = nonEmpty(
    observation.displayName,
    "project displayName",
  );
  const frozenMetadata = freezeMetadata(observation.metadata);
  const metadataKey = canonicalJson(frozenMetadata);

  let current = projects.get(key);
  if (current === undefined) {
    current = {
      identity: observation.identity,
      displayNames: new Set<string>(),
      metadata: new Map<
        string,
        Readonly<Record<string, InventoryJsonValue>>
      >(),
    };
    projects.set(key, current);
  }
  current.displayNames.add(displayName);
  current.metadata.set(metadataKey, frozenMetadata);
}

function addConversation(
  conversations: Map<string, ConversationAccumulator>,
  observation: ConversationInventoryObservation,
): void {
  const key = observation.identity.id;
  const displayTitle = nonEmpty(
    observation.displayTitle,
    "conversation displayTitle",
  );

  if (
    observation.scope === "projects" &&
    observation.projectIdentity == null
  ) {
    throw new ArchiveInventoryError(
      "INVALID_OBSERVATION",
      "Projects-scope conversation observation requires projectIdentity",
    );
  }
  if (
    observation.scope === "general" &&
    observation.projectIdentity != null
  ) {
    throw new ArchiveInventoryError(
      "INVALID_OBSERVATION",
      "General-scope conversation observation cannot claim Project membership",
    );
  }

  let current = conversations.get(key);
  if (current === undefined) {
    current = {
      identity: observation.identity,
      displayTitles: new Set<string>(),
      scopes: new Set<SupportedArchiveScanScope>(),
      projectIds: new Set<ProjectId>(),
    };
    conversations.set(key, current);
  }

  current.displayTitles.add(displayTitle);
  current.scopes.add(observation.scope);
  if (observation.projectIdentity != null) {
    current.projectIds.add(observation.projectIdentity.id);
  }
}

function addProjectSource(
  projectSources: Map<string, ProjectSourceAccumulator>,
  observation: ProjectSourceInventoryObservation,
): void {
  const key = observation.identity.id;
  const displayName = nonEmpty(
    observation.displayName,
    "Project Source displayName",
  );
  const mimeType = optionalMime(observation.mimeType);

  let current = projectSources.get(key);
  if (current === undefined) {
    current = {
      identity: observation.identity,
      projectIds: new Set<ProjectId>(),
      displayNames: new Set<string>(),
      mimeTypes: new Set<string>(),
    };
    projectSources.set(key, current);
  }

  current.projectIds.add(observation.projectIdentity.id);
  current.displayNames.add(displayName);
  if (mimeType !== null) {
    current.mimeTypes.add(mimeType);
  }
}

function addConversationAttachment(
  attachments: Map<string, AttachmentAccumulator>,
  observation: ConversationAttachmentInventoryObservation,
): void {
  const key = nonEmpty(
    observation.identity.assetId,
    "attachment assetId",
  );
  const displayName = nonEmpty(
    observation.displayName,
    "attachment displayName",
  );
  const mimeType = optionalMime(observation.mimeType);

  let current = attachments.get(key);
  if (current === undefined) {
    current = {
      identity: observation.identity,
      conversationIds: new Set<ConversationId>(),
      displayNames: new Set<string>(),
      mimeTypes: new Set<string>(),
    };
    attachments.set(key, current);
  }

  current.conversationIds.add(observation.conversationIdentity.id);
  current.displayNames.add(displayName);
  if (mimeType !== null) {
    current.mimeTypes.add(mimeType);
  }
}

export function reconcileArchiveInventory(
  observations: readonly ArchiveInventoryObservation[],
): ReconciledArchiveInventory {
  const projects = new Map<string, ProjectAccumulator>();
  const conversations = new Map<string, ConversationAccumulator>();
  const projectSources =
    new Map<string, ProjectSourceAccumulator>();
  const attachments = new Map<string, AttachmentAccumulator>();
  const exclusions: ArchiveInventoryExclusion[] = [];

  for (const observation of observations) {
    switch (observation.kind) {
      case "project":
        addProject(projects, observation);
        break;
      case "conversation":
        addConversation(conversations, observation);
        break;
      case "project-source":
        addProjectSource(projectSources, observation);
        break;
      case "conversation-attachment":
        addConversationAttachment(attachments, observation);
        break;
      case "library-item":
        exclusions.push(
          Object.freeze({
            kind: "library-item" as const,
            sourceId: nonEmpty(
              observation.sourceId,
              "Library sourceId",
            ),
            displayName:
              observation.displayName == null
                ? null
                : nonEmpty(
                    observation.displayName,
                    "Library displayName",
                  ),
            reason: "LIBRARY_DISABLED" as const,
          }),
        );
        break;
    }
  }

  const projectRecords = Object.freeze(
    Array.from(projects.values())
      .sort((left, right) =>
        left.identity.id.localeCompare(right.identity.id),
      )
      .map((entry) =>
        Object.freeze({
          identity: entry.identity,
          displayNames: sortedStrings(entry.displayNames),
          metadataSnapshots: Object.freeze(
            Array.from(entry.metadata.entries())
              .sort(([left], [right]) =>
                left.localeCompare(right),
              )
              .map(([, metadata]) => metadata),
          ),
        }),
      ),
  );

  const conversationRecords = Object.freeze(
    Array.from(conversations.values())
      .sort((left, right) =>
        left.identity.id.localeCompare(right.identity.id),
      )
      .map((entry) => {
        const scopes = sortedScopes(entry.scopes);
        return Object.freeze({
          identity: entry.identity,
          displayTitles: sortedStrings(entry.displayTitles),
          scopes,
          projectIds: sortedStrings(entry.projectIds),
          observedState: Object.freeze({
            active:
              entry.scopes.has("general") ||
              entry.scopes.has("projects"),
            starred: entry.scopes.has("starred"),
            archived: entry.scopes.has("archived"),
          }),
        });
      }),
  );

  const projectSourceRecords = Object.freeze(
    Array.from(projectSources.values())
      .sort((left, right) =>
        left.identity.id.localeCompare(right.identity.id),
      )
      .map((entry) =>
        Object.freeze({
          identity: entry.identity,
          projectIds: sortedStrings(entry.projectIds),
          displayNames: sortedStrings(entry.displayNames),
          mimeTypes: sortedStrings(entry.mimeTypes),
        }),
      ),
  );

  const attachmentRecords = Object.freeze(
    Array.from(attachments.values())
      .sort((left, right) =>
        left.identity.assetId.localeCompare(
          right.identity.assetId,
        ),
      )
      .map((entry) =>
        Object.freeze({
          identity: entry.identity,
          conversationIds: sortedStrings(
            entry.conversationIds,
          ),
          displayNames: sortedStrings(entry.displayNames),
          mimeTypes: sortedStrings(entry.mimeTypes),
        }),
      ),
  );

  const conflicts: ArchiveInventoryConflict[] = [];
  for (const record of conversationRecords) {
    if (record.projectIds.length > 1) {
      conflicts.push(
        Object.freeze({
          kind: "conversation-multiple-projects" as const,
          canonicalId: record.identity.id,
          projectIds: record.projectIds,
        }),
      );
    }
  }
  for (const record of projectSourceRecords) {
    if (record.projectIds.length > 1) {
      conflicts.push(
        Object.freeze({
          kind: "project-source-multiple-projects" as const,
          canonicalId: record.identity.id,
          projectIds: record.projectIds,
        }),
      );
    }
  }

  const counts: ArchiveInventoryCounts = Object.freeze({
    projects: projectRecords.length,
    conversations: conversationRecords.length,
    projectSources: projectSourceRecords.length,
    conversationAttachments: attachmentRecords.length,
    generalConversations: conversationRecords.filter((record) =>
      record.scopes.includes("general"),
    ).length,
    projectConversations: conversationRecords.filter((record) =>
      record.scopes.includes("projects"),
    ).length,
    activeConversations: conversationRecords.filter(
      (record) => record.observedState.active,
    ).length,
    starredConversations: conversationRecords.filter(
      (record) => record.observedState.starred,
    ).length,
    archivedConversations: conversationRecords.filter(
      (record) => record.observedState.archived,
    ).length,
    excludedLibraryItems: exclusions.length,
  });

  return Object.freeze({
    projects: projectRecords,
    conversations: conversationRecords,
    projectSources: projectSourceRecords,
    conversationAttachments: attachmentRecords,
    exclusions: Object.freeze(exclusions),
    conflicts: Object.freeze(conflicts),
    counts,
  });
}
