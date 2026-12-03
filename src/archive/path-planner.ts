import type {
  CanonicalIdentity,
  ConversationIdentity,
  ProjectIdentity,
  ProjectSourceIdentity,
} from "../domain/identity.js";

export const CURRENT_CONVERSATION_FILENAMES = [
  "Raw Conversation.json",
  "Normalized Conversation.json",
  "Conversation.md",
  "Conversation.docx",
  "Conversation - Full Fidelity.md",
] as const;

/**
 * Newly stored conversation attachments keep the sanitized original name
 * (spec 05 section 43.8). The published contract value is empty.
 * `LEGACY_CONVERSATION_ATTACHMENT_PREFIX` is the historical prefix: files
 * already stored under it are not renamed, and readers still accept them.
 */
export const CONVERSATION_ATTACHMENT_PREFIX = "" as const;
export const LEGACY_CONVERSATION_ATTACHMENT_PREFIX = "attachment_" as const;
export const PROJECT_ATTACHMENT_PREFIX = "project_attachment_" as const;
export const REVISION_DIRECTORY_TEMPLATE = "Revisions/Revision <NNNN>" as const;
export const REJECTED_CANDIDATES_DIRECTORY =
  "Revisions/Rejected Candidates" as const;

const WINDOWS_INVALID_SEGMENT_CHARACTERS =
  /[<>:"/\\|?*\u0000-\u001F]/g;
const WINDOWS_RESERVED_DEVICE_NAME =
  // BUG-R9-25: Windows also reserves COM/LPT with superscript digits and the
  // console devices CONIN$/CONOUT$, and ignores spaces before the extension.
  /^(con|prn|aux|nul|com[1-9\u00b9\u00b2\u00b3]|lpt[1-9\u00b9\u00b2\u00b3]|conin\$|conout\$) *(?:\..*)?$/i;
const TRAILING_DOTS_OR_SPACES = /[. ]+$/g;

const CONVERSATION_FIXED_DESCENDANTS = [
  ...CURRENT_CONVERSATION_FILENAMES,
  "Attachments/attachment__",
  "Revisions/Revision 0000/Raw Conversation.json",
  "Revisions/Revision 0000/revision-manifest.json",
  "Revisions/Rejected Candidates/Raw Conversation.json",
  "Revisions/Rejected Candidates/candidate-manifest.json",
  "_record.json",
  "Deferred Outputs/standard-markdown.json",
  "Deferred Outputs/standard-docx.json",
  "Deferred Outputs/full-fidelity-markdown.json",
] as const;

export interface ArchivePathBudget {
  /**
   * Length of the already-selected archive root without a trailing separator.
   * T056 supplies this from the actual filesystem capability.
   */
  readonly archiveRootAbsoluteLength: number;
  readonly maxAbsolutePathLength: number;
  readonly maxSegmentLength: number;
  /**
   * Characters reserved in Project/conversation folder segments for T005
   * collision suffixes such as " (Version N)".
   */
  readonly collisionSuffixReserve: number;
}

export interface ConversationPathInput {
  readonly identity: ConversationIdentity;
  readonly originalTitle: string;
  readonly attachmentOriginalFilenames?: readonly string[];
}

export interface ProjectSourcePathInput {
  readonly identity: ProjectSourceIdentity;
  readonly originalFilename: string;
}

export interface ProjectPathInput {
  readonly identity: ProjectIdentity;
  readonly originalTitle: string;
  readonly projectAttachmentOriginalFilenames?: readonly string[];
  readonly projectSources?: readonly ProjectSourcePathInput[];
  readonly conversations?: readonly ConversationPathInput[];
}

export interface ArchiveLayoutInput {
  readonly generalConversations?: readonly ConversationPathInput[];
  readonly projects?: readonly ProjectPathInput[];
  readonly budget: ArchivePathBudget;
}

export interface PlannedFilePath {
  readonly originalName: string;
  readonly storedName: string;
  readonly relativePath: string;
}

export interface PlannedProjectSourcePath extends PlannedFilePath {
  readonly identity: ProjectSourceIdentity;
}

export interface PlannedConversationPaths {
  readonly identity: ConversationIdentity;
  readonly originalTitle: string;
  readonly sanitizedTitle: string;
  readonly folderName: string;
  readonly root: string;
  readonly currentFiles: readonly string[];
  readonly attachmentsRoot: string;
  readonly attachments: readonly PlannedFilePath[];
  readonly revisionsRoot: string;
  readonly revisionRootTemplate: string;
  readonly revisionExampleRoot: string;
  readonly revisionExampleRawPath: string;
  readonly revisionExampleManifestPath: string;
  readonly rejectedCandidatesRoot: string;
  readonly rejectedCandidateExampleRawPath: string;
  readonly rejectedCandidateExampleManifestPath: string;
  readonly allPaths: readonly string[];
}

export interface PlannedProjectPaths {
  readonly identity: ProjectIdentity;
  readonly originalTitle: string;
  readonly sanitizedTitle: string;
  readonly folderName: string;
  readonly root: string;
  readonly projectAttachmentsRoot: string;
  readonly projectAttachments: readonly PlannedFilePath[];
  readonly projectSourcesRoot: string;
  readonly projectSources: readonly PlannedProjectSourcePath[];
  readonly conversationsRoot: string;
  readonly conversations: readonly PlannedConversationPaths[];
  readonly allPaths: readonly string[];
}

export interface PlannedCanonicalPathOwner {
  readonly identity: CanonicalIdentity;
  readonly relativePath: string;
}

export interface PathCollisionCandidate {
  readonly relativePath: string;
  readonly owners: readonly CanonicalIdentity[];
}

export interface ArchiveLayoutPlan {
  readonly generalConversations: readonly PlannedConversationPaths[];
  readonly projects: readonly PlannedProjectPaths[];
  readonly canonicalObjectPaths: readonly PlannedCanonicalPathOwner[];
  /**
   * Distinct canonical identities whose unsuffixed planned paths collide.
   * T005 owns the ten-second decision and Version N allocation.
   */
  readonly collisionCandidates: readonly PathCollisionCandidate[];
  readonly allPaths: readonly string[];
}

export class ArchivePathPlanningError extends Error {
  readonly code:
    | "INVALID_BUDGET"
    | "PATH_BUDGET_EXHAUSTED"
    | "INVALID_RELATIVE_PATH";

  constructor(
    code: ArchivePathPlanningError["code"],
    message: string,
  ) {
    super(message);
    this.name = "ArchivePathPlanningError";
    this.code = code;
  }
}

function assertIntegerAtLeast(
  value: number,
  minimum: number,
  label: string,
): void {
  if (!Number.isInteger(value) || value < minimum) {
    throw new ArchivePathPlanningError(
      "INVALID_BUDGET",
      `${label} must be an integer >= ${minimum}`,
    );
  }
}

export function validateArchivePathBudget(budget: ArchivePathBudget): void {
  assertIntegerAtLeast(
    budget.archiveRootAbsoluteLength,
    0,
    "archiveRootAbsoluteLength",
  );
  assertIntegerAtLeast(
    budget.maxAbsolutePathLength,
    1,
    "maxAbsolutePathLength",
  );
  assertIntegerAtLeast(budget.maxSegmentLength, 1, "maxSegmentLength");
  assertIntegerAtLeast(
    budget.collisionSuffixReserve,
    0,
    "collisionSuffixReserve",
  );

  if (
    budget.archiveRootAbsoluteLength >= budget.maxAbsolutePathLength
  ) {
    throw new ArchivePathPlanningError(
      "INVALID_BUDGET",
      "archive root length must be shorter than maxAbsolutePathLength",
    );
  }

  if (budget.collisionSuffixReserve >= budget.maxSegmentLength) {
    throw new ArchivePathPlanningError(
      "INVALID_BUDGET",
      "collisionSuffixReserve must leave at least one folder-name character",
    );
  }
}

function reservedSafe(value: string, maxLength?: number): string {
  if (!WINDOWS_RESERVED_DEVICE_NAME.test(value)) {
    return value;
  }

  if (maxLength === 1) {
    return "_";
  }

  const prefixed = `_${value}`;
  return maxLength === undefined ? prefixed : prefixed.slice(0, maxLength);
}

export function sanitizeFilesystemSegment(input: string): string {
  let value = input
    .replace(WINDOWS_INVALID_SEGMENT_CHARACTERS, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(TRAILING_DOTS_OR_SPACES, "")
    .trim();

  if (value.length === 0) {
    return "_";
  }

  value = reservedSafe(value);
  return value.length === 0 ? "_" : value;
}

function fitSafeSegment(
  sanitizedSegment: string,
  maxLength: number,
): string {
  if (maxLength < 1) {
    throw new ArchivePathPlanningError(
      "PATH_BUDGET_EXHAUSTED",
      "path budget leaves no safe filename/folder character",
    );
  }

  let value =
    sanitizedSegment.length <= maxLength
      ? sanitizedSegment
      : sanitizedSegment.slice(0, maxLength);

  value = value.replace(TRAILING_DOTS_OR_SPACES, "").trimEnd();

  if (value.length === 0) {
    value = "_";
  }

  value = reservedSafe(value, maxLength);

  if (value.length === 0 || value.length > maxLength) {
    throw new ArchivePathPlanningError(
      "PATH_BUDGET_EXHAUSTED",
      "unable to fit a safe filesystem segment inside the path budget",
    );
  }

  return value;
}

function joinRelative(...segments: readonly string[]): string {
  return segments.filter((segment) => segment.length > 0).join("/");
}

function splitRelative(relativePath: string): readonly string[] {
  if (
    relativePath.startsWith("/") ||
    relativePath.endsWith("/") ||
    relativePath.includes("//")
  ) {
    throw new ArchivePathPlanningError(
      "INVALID_RELATIVE_PATH",
      `invalid archive-relative path: ${relativePath}`,
    );
  }

  return relativePath.length === 0 ? [] : relativePath.split("/");
}

/**
 * Portable equivalence key for archive-relative paths.
 *
 * The product targets Windows local archives, whose ordinary filesystem
 * namespace is case-insensitive. Canonical collision/non-overwrite checks
 * must therefore treat case-only variants as the same physical target while
 * preserving the original spelling for operator-visible paths.
 */
export function archivePathEquivalenceKey(
  relativePath: string,
): string {
  return splitRelative(relativePath)
    .map((segment) => segment.toLowerCase())
    .join("/");
}

export function archiveAbsolutePathLength(
  relativePath: string,
  budget: ArchivePathBudget,
): number {
  validateArchivePathBudget(budget);
  splitRelative(relativePath);

  const rootPrefix = budget.archiveRootAbsoluteLength > 0 ? 1 : 0;
  return (
    budget.archiveRootAbsoluteLength +
    rootPrefix +
    relativePath.length
  );
}

export function assertArchiveRelativePathFits(
  relativePath: string,
  budget: ArchivePathBudget,
): void {
  const segments = splitRelative(relativePath);

  for (const segment of segments) {
    if (segment.length > budget.maxSegmentLength) {
      throw new ArchivePathPlanningError(
        "PATH_BUDGET_EXHAUSTED",
        `segment exceeds maxSegmentLength: ${segment}`,
      );
    }
  }

  if (archiveAbsolutePathLength(relativePath, budget) > budget.maxAbsolutePathLength) {
    throw new ArchivePathPlanningError(
      "PATH_BUDGET_EXHAUSTED",
      `path exceeds maxAbsolutePathLength: ${relativePath}`,
    );
  }
}

function structuralDescendantSegmentsFit(
  descendants: readonly string[],
  budget: ArchivePathBudget,
): void {
  for (const descendant of descendants) {
    for (const segment of splitRelative(descendant)) {
      if (segment.length > budget.maxSegmentLength) {
        throw new ArchivePathPlanningError(
          "PATH_BUDGET_EXHAUSTED",
          `required descendant segment exceeds maxSegmentLength: ${segment}`,
        );
      }
    }
  }
}

function maxFolderSegmentLength(
  parentSegments: readonly string[],
  descendants: readonly string[],
  budget: ArchivePathBudget,
): number {
  structuralDescendantSegmentsFit(descendants, budget);

  const parent = joinRelative(...parentSegments);
  const rootPrefix = budget.archiveRootAbsoluteLength > 0 ? 1 : 0;
  let limit =
    budget.maxSegmentLength - budget.collisionSuffixReserve;

  for (const descendant of ["", ...descendants]) {
    const fixedRelativeLength =
      (parent.length > 0 ? parent.length + 1 : 0) +
      (descendant.length > 0 ? 1 + descendant.length : 0);

    const absoluteFixedLength =
      budget.archiveRootAbsoluteLength +
      rootPrefix +
      fixedRelativeLength;

    limit = Math.min(
      limit,
      budget.maxAbsolutePathLength -
        absoluteFixedLength -
        budget.collisionSuffixReserve,
    );
  }

  if (limit < 1) {
    throw new ArchivePathPlanningError(
      "PATH_BUDGET_EXHAUSTED",
      `path budget cannot fit required descendants below ${parent || "<archive-root>"}`,
    );
  }

  return limit;
}

function allocateFolderName(
  parentSegments: readonly string[],
  originalTitle: string,
  descendants: readonly string[],
  budget: ArchivePathBudget,
): {
  readonly sanitizedTitle: string;
  readonly folderName: string;
} {
  const sanitizedTitle = sanitizeFilesystemSegment(originalTitle);
  const maxLength = maxFolderSegmentLength(
    parentSegments,
    descendants,
    budget,
  );

  return Object.freeze({
    sanitizedTitle,
    folderName: fitSafeSegment(sanitizedTitle, maxLength),
  });
}

function maxLeafSegmentLength(
  parentRelativePath: string,
  budget: ArchivePathBudget,
): number {
  assertArchiveRelativePathFits(parentRelativePath, budget);

  const rootPrefix = budget.archiveRootAbsoluteLength > 0 ? 1 : 0;
  const absoluteFixedLength =
    budget.archiveRootAbsoluteLength +
    rootPrefix +
    parentRelativePath.length +
    1;

  const limit = Math.min(
    budget.maxSegmentLength - budget.collisionSuffixReserve,
    budget.maxAbsolutePathLength -
      absoluteFixedLength -
      budget.collisionSuffixReserve,
  );

  if (limit < 1) {
    throw new ArchivePathPlanningError(
      "PATH_BUDGET_EXHAUSTED",
      `path budget cannot fit a leaf below ${parentRelativePath}`,
    );
  }

  return limit;
}

function leafBasename(originalName: string): string {
  const parts = originalName.split(/[\\/]/);
  const last = parts[parts.length - 1]?.trim() ?? "";
  return last.length > 0 ? last : originalName;
}

function fitLeafPreservingExtension(
  desired: string,
  maxLength: number,
): string {
  const extension = /\.[A-Za-z0-9]{1,10}$/.exec(desired)?.[0];
  if (
    desired.length <= maxLength ||
    extension === undefined ||
    extension.length >= maxLength - 1
  ) {
    return fitSafeSegment(desired, maxLength);
  }
  const stem = fitSafeSegment(
    desired.slice(0, desired.length - extension.length),
    maxLength - extension.length,
  );
  return fitSafeSegment(stem + extension, maxLength);
}

function planLeaf(
  parentRelativePath: string,
  originalName: string,
  prefix: string,
  budget: ArchivePathBudget,
): PlannedFilePath {
  // BUG-R8-14: provider names can be path-shaped ("user-x/<hex>/tmp/a.png");
  // the stored leaf keeps the original basename, and budget truncation
  // shortens the stem so the extension survives.
  const sanitizedOriginal = sanitizeFilesystemSegment(
    leafBasename(originalName),
  );
  const desired = `${prefix}${sanitizedOriginal}`;
  const storedName = fitLeafPreservingExtension(
    desired,
    maxLeafSegmentLength(parentRelativePath, budget),
  );
  const relativePath = joinRelative(parentRelativePath, storedName);
  assertArchiveRelativePathFits(relativePath, budget);

  return Object.freeze({
    originalName,
    storedName,
    relativePath,
  });
}

const LEAF_EXTENSION = /\.[A-Za-z0-9]{1,10}$/;

/**
 * Disambiguator inserted before the extension. Copy 1 is the unsuffixed
 * name; the second distinct attachment is " (2)", then " (3)", and so on.
 */
export function attachmentCollisionMarker(copyNumber: number): string {
  if (!Number.isInteger(copyNumber) || copyNumber < 2) {
    throw new ArchivePathPlanningError(
      "INVALID_BUDGET",
      "attachment collision copy numbers start at 2",
    );
  }
  return ` (${String(copyNumber)})`;
}

export function insertBeforeFileExtension(
  leaf: string,
  marker: string,
): string {
  const extension = LEAF_EXTENSION.exec(leaf)?.[0];
  if (extension === undefined) {
    return leaf + marker;
  }
  return leaf.slice(0, leaf.length - extension.length) + marker + extension;
}

function maxAttachmentLeafLength(
  parentRelativePath: string,
  budget: ArchivePathBudget,
): number {
  assertArchiveRelativePathFits(parentRelativePath, budget);
  const rootPrefix = budget.archiveRootAbsoluteLength > 0 ? 1 : 0;
  const absoluteFixedLength =
    budget.archiveRootAbsoluteLength +
    rootPrefix +
    parentRelativePath.length +
    1;
  const limit = Math.min(
    budget.maxSegmentLength,
    budget.maxAbsolutePathLength - absoluteFixedLength,
  );
  if (limit < 1) {
    throw new ArchivePathPlanningError(
      "PATH_BUDGET_EXHAUSTED",
      `path budget cannot fit a leaf below ${parentRelativePath}`,
    );
  }
  return limit;
}

/**
 * Stored leaf for collision copy `copyNumber` (1 is the base name).
 * The marker goes before the extension. When the base name already fills
 * the path budget, the stem is shortened so the marker still fits.
 */
export function attachmentStoredNameForCopy(
  baseStoredName: string,
  copyNumber: number,
  parentRelativePath: string,
  budget: ArchivePathBudget,
): string {
  const marker =
    copyNumber <= 1 ? "" : attachmentCollisionMarker(copyNumber);
  const direct =
    marker.length === 0
      ? baseStoredName
      : insertBeforeFileExtension(baseStoredName, marker);
  const directPath = joinRelative(parentRelativePath, direct);
  try {
    assertArchiveRelativePathFits(directPath, budget);
    return direct;
  } catch (error) {
    if (!(error instanceof ArchivePathPlanningError) || marker.length === 0) {
      throw error;
    }
  }

  const extension = LEAF_EXTENSION.exec(baseStoredName)?.[0] ?? "";
  const stem =
    extension.length > 0
      ? baseStoredName.slice(0, baseStoredName.length - extension.length)
      : baseStoredName;
  const stemRoom =
    maxAttachmentLeafLength(parentRelativePath, budget) -
    marker.length -
    extension.length;
  if (stemRoom < 1) {
    throw new ArchivePathPlanningError(
      "PATH_BUDGET_EXHAUSTED",
      "attachment collision suffix does not fit the path budget",
    );
  }
  const storedName = fitSafeSegment(stem, stemRoom) + marker + extension;
  assertArchiveRelativePathFits(
    joinRelative(parentRelativePath, storedName),
    budget,
  );
  return storedName;
}

/** "Generated image N.ext" or "Generated file N.ext" for a nameless tool output. */
export function generatedAttachmentFilename(
  kind: "image" | "file",
  ordinal: number,
  extension: string,
): string {
  if (!Number.isInteger(ordinal) || ordinal < 1) {
    throw new ArchivePathPlanningError(
      "INVALID_BUDGET",
      "generated attachment ordinals start at 1",
    );
  }
  if (
    extension.length > 0 &&
    !/^\.[A-Za-z0-9]{1,10}$/.test(extension)
  ) {
    throw new ArchivePathPlanningError(
      "INVALID_RELATIVE_PATH",
      "generated attachment extension must be empty or a short dotted suffix",
    );
  }
  const label = kind === "image" ? "Generated image" : "Generated file";
  return `${label} ${String(ordinal)}${extension}`;
}

function planUniqueLeaves(
  parentRelativePath: string,
  originalNames: readonly string[],
  prefix: string,
  budget: ArchivePathBudget,
): readonly PlannedFilePath[] {
  const taken = new Set<string>();
  const planned: PlannedFilePath[] = [];
  for (const originalName of originalNames) {
    const base = planLeaf(
      parentRelativePath,
      originalName,
      prefix,
      budget,
    );
    let storedName = base.storedName;
    let relativePath = base.relativePath;
    let copy = 2;
    while (taken.has(archivePathEquivalenceKey(relativePath))) {
      if (copy > 1000) {
        throw new ArchivePathPlanningError(
          "PATH_BUDGET_EXHAUSTED",
          "no non-colliding attachment name fits the path budget",
        );
      }
      storedName = attachmentStoredNameForCopy(
        base.storedName,
        copy,
        parentRelativePath,
        budget,
      );
      relativePath = joinRelative(parentRelativePath, storedName);
      copy += 1;
    }
    taken.add(archivePathEquivalenceKey(relativePath));
    planned.push(
      Object.freeze({
        originalName,
        storedName,
        relativePath,
      }),
    );
  }
  return Object.freeze(planned);
}

export function planConversationAttachmentPath(input: {
  readonly conversationRoot: string;
  readonly originalFilename: string;
  readonly budget: ArchivePathBudget;
}): PlannedFilePath {
  const root =
    input.conversationRoot.replace(/\/+$/, "");
  assertArchiveRelativePathFits(
    root,
    input.budget,
  );
  return planLeaf(
    joinRelative(root, "Attachments"),
    input.originalFilename,
    CONVERSATION_ATTACHMENT_PREFIX,
    input.budget,
  );
}

function planConversationBelow(
  parentSegments: readonly string[],
  input: ConversationPathInput,
  budget: ArchivePathBudget,
): PlannedConversationPaths {
  const allocation = allocateFolderName(
    parentSegments,
    input.originalTitle,
    CONVERSATION_FIXED_DESCENDANTS,
    budget,
  );
  const root = joinRelative(...parentSegments, allocation.folderName);
  const currentFiles = CURRENT_CONVERSATION_FILENAMES.map((filename) =>
    joinRelative(root, filename),
  );
  const attachmentsRoot = joinRelative(root, "Attachments");
  const attachments = planUniqueLeaves(
    attachmentsRoot,
    input.attachmentOriginalFilenames ?? [],
    CONVERSATION_ATTACHMENT_PREFIX,
    budget,
  );
  const revisionsRoot = joinRelative(root, "Revisions");
  const revisionRootTemplate = joinRelative(
    root,
    REVISION_DIRECTORY_TEMPLATE,
  );
  const revisionExampleRoot = joinRelative(
    root,
    "Revisions",
    "Revision 0000",
  );
  const revisionExampleRawPath = joinRelative(
    revisionExampleRoot,
    "Raw Conversation.json",
  );
  const revisionExampleManifestPath = joinRelative(
    revisionExampleRoot,
    "revision-manifest.json",
  );
  const rejectedCandidatesRoot = joinRelative(
    root,
    REJECTED_CANDIDATES_DIRECTORY,
  );
  const rejectedCandidateExampleRawPath = joinRelative(
    rejectedCandidatesRoot,
    "Raw Conversation.json",
  );
  const rejectedCandidateExampleManifestPath = joinRelative(
    rejectedCandidatesRoot,
    "candidate-manifest.json",
  );

  const allPaths = [
    root,
    ...currentFiles,
    attachmentsRoot,
    ...attachments.map((item) => item.relativePath),
    revisionsRoot,
    revisionExampleRoot,
    revisionExampleRawPath,
    revisionExampleManifestPath,
    rejectedCandidatesRoot,
    rejectedCandidateExampleRawPath,
    rejectedCandidateExampleManifestPath,
  ];

  for (const relativePath of allPaths) {
    assertArchiveRelativePathFits(relativePath, budget);
  }

  return Object.freeze({
    identity: input.identity,
    originalTitle: input.originalTitle,
    sanitizedTitle: allocation.sanitizedTitle,
    folderName: allocation.folderName,
    root,
    currentFiles: Object.freeze(currentFiles),
    attachmentsRoot,
    attachments: Object.freeze(attachments),
    revisionsRoot,
    revisionRootTemplate,
    revisionExampleRoot,
    revisionExampleRawPath,
    revisionExampleManifestPath,
    rejectedCandidatesRoot,
    rejectedCandidateExampleRawPath,
    rejectedCandidateExampleManifestPath,
    allPaths: Object.freeze(allPaths),
  });
}

function minimumConversationDescendantsForProject(
  budget: ArchivePathBudget,
): readonly string[] {
  const minimumConversationSegment =
    "_" + "x".repeat(budget.collisionSuffixReserve);

  return CONVERSATION_FIXED_DESCENDANTS.map((descendant) =>
    joinRelative(
      "Conversations",
      minimumConversationSegment,
      descendant,
    ),
  );
}

function planProject(
  input: ProjectPathInput,
  budget: ArchivePathBudget,
): PlannedProjectPaths {
  const projectDescendants = [
    "Project Attachments/project_attachment__",
    "Project Sources/_",
    ...minimumConversationDescendantsForProject(budget),
  ];
  const allocation = allocateFolderName(
    ["Projects"],
    input.originalTitle,
    projectDescendants,
    budget,
  );
  const root = joinRelative("Projects", allocation.folderName);
  const projectAttachmentsRoot = joinRelative(
    root,
    "Project Attachments",
  );
  const projectAttachments = (
    input.projectAttachmentOriginalFilenames ?? []
  ).map((originalName) =>
    planLeaf(
      projectAttachmentsRoot,
      originalName,
      PROJECT_ATTACHMENT_PREFIX,
      budget,
    ),
  );
  const projectSourcesRoot = joinRelative(root, "Project Sources");
  const projectSources = (input.projectSources ?? []).map((source) => {
    const planned = planLeaf(
      projectSourcesRoot,
      source.originalFilename,
      "",
      budget,
    );

    return Object.freeze({
      ...planned,
      identity: source.identity,
    });
  });
  const conversationsRoot = joinRelative(root, "Conversations");
  const conversations = (input.conversations ?? []).map((conversation) =>
    planConversationBelow(
      ["Projects", allocation.folderName, "Conversations"],
      conversation,
      budget,
    ),
  );

  const allPaths = [
    root,
    projectAttachmentsRoot,
    ...projectAttachments.map((item) => item.relativePath),
    projectSourcesRoot,
    ...projectSources.map((item) => item.relativePath),
    conversationsRoot,
    ...conversations.flatMap((conversation) => conversation.allPaths),
  ];

  for (const relativePath of allPaths) {
    assertArchiveRelativePathFits(relativePath, budget);
  }

  return Object.freeze({
    identity: input.identity,
    originalTitle: input.originalTitle,
    sanitizedTitle: allocation.sanitizedTitle,
    folderName: allocation.folderName,
    root,
    projectAttachmentsRoot,
    projectAttachments: Object.freeze(projectAttachments),
    projectSourcesRoot,
    projectSources: Object.freeze(projectSources),
    conversationsRoot,
    conversations: Object.freeze(conversations),
    allPaths: Object.freeze(allPaths),
  });
}

function canonicalIdentityKey(identity: CanonicalIdentity): string {
  return `${identity.kind}:\u0000${identity.id}`;
}

export function findCanonicalPathCollisions(
  owners: readonly PlannedCanonicalPathOwner[],
): readonly PathCollisionCandidate[] {
  const byPath = new Map<
    string,
    {
      readonly relativePath: string;
      readonly identities: Map<string, CanonicalIdentity>;
    }
  >();

  for (const owner of owners) {
    const equivalenceKey =
      archivePathEquivalenceKey(owner.relativePath);
    let entry = byPath.get(equivalenceKey);
    if (!entry) {
      entry = {
        relativePath: owner.relativePath,
        identities: new Map<string, CanonicalIdentity>(),
      };
      byPath.set(equivalenceKey, entry);
    }

    entry.identities.set(
      canonicalIdentityKey(owner.identity),
      owner.identity,
    );
  }

  const collisions: PathCollisionCandidate[] = [];

  for (const entry of byPath.values()) {
    if (entry.identities.size > 1) {
      collisions.push(
        Object.freeze({
          relativePath: entry.relativePath,
          owners: Object.freeze([
            ...entry.identities.values(),
          ]),
        }),
      );
    }
  }

  return Object.freeze(
    collisions.sort((left, right) =>
      left.relativePath.localeCompare(right.relativePath),
    ),
  );
}

export function pathHasCollisionSuffixHeadroom(
  relativePath: string,
  suffix: string,
  budget: ArchivePathBudget,
): boolean {
  if (
    suffix.length > budget.collisionSuffixReserve ||
    suffix.includes("/") ||
    suffix.includes("\\")
  ) {
    return false;
  }

  const segments = [...splitRelative(relativePath)];
  if (segments.length === 0) {
    return false;
  }

  const leaf = segments.at(-1);
  if (leaf === undefined) {
    return false;
  }

  segments[segments.length - 1] = `${leaf}${suffix}`;

  try {
    assertArchiveRelativePathFits(joinRelative(...segments), budget);
    return true;
  } catch (error) {
    if (error instanceof ArchivePathPlanningError) {
      return false;
    }
    throw error;
  }
}

export function planArchiveLayout(
  input: ArchiveLayoutInput,
): ArchiveLayoutPlan {
  validateArchivePathBudget(input.budget);

  const generalConversations = (
    input.generalConversations ?? []
  ).map((conversation) =>
    planConversationBelow(
      ["General"],
      conversation,
      input.budget,
    ),
  );
  const projects = (input.projects ?? []).map((project) =>
    planProject(project, input.budget),
  );

  const canonicalObjectPaths: PlannedCanonicalPathOwner[] = [
    ...generalConversations.map((conversation) => ({
      identity: conversation.identity,
      relativePath: conversation.root,
    })),
    ...projects.flatMap((project) => [
      {
        identity: project.identity,
        relativePath: project.root,
      },
      ...project.projectSources.map((source) => ({
        identity: source.identity,
        relativePath: source.relativePath,
      })),
      ...project.conversations.map((conversation) => ({
        identity: conversation.identity,
        relativePath: conversation.root,
      })),
    ]),
  ];

  const allPaths = [
    ...generalConversations.flatMap(
      (conversation) => conversation.allPaths,
    ),
    ...projects.flatMap((project) => project.allPaths),
  ];

  for (const relativePath of allPaths) {
    assertArchiveRelativePathFits(relativePath, input.budget);
  }

  return Object.freeze({
    generalConversations: Object.freeze(generalConversations),
    projects: Object.freeze(projects),
    canonicalObjectPaths: Object.freeze(canonicalObjectPaths),
    collisionCandidates: findCanonicalPathCollisions(
      canonicalObjectPaths,
    ),
    allPaths: Object.freeze(allPaths),
  });
}
