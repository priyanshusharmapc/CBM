import { ChatGptLiveClientError } from "../acquisition/chatgpt-live-client.js";
import type {
  ChatGptLiveClient,
  ChatGptLiveInventory,
  ChatGptLiveProjectFileSummary,
  ChatGptLiveProjectSummary,
} from "../acquisition/chatgpt-live-client.js";
import {
  archivePathEquivalenceKey,
  planArchiveLayout,
} from "../archive/path-planner.js";
import {
  projectIdentity,
  projectSourceIdentity,
} from "../domain/identity.js";
import {
  sha256Bytes,
} from "../shared/sha256.js";
import type {
  ProductionArchiveRuntime,
} from "./production-archive-runtime.js";

export const PRODUCTION_PROJECT_SOURCE_VERSION =
  "production-project-source-1" as const;
export const MAX_PRODUCTION_PROJECT_SOURCE_BYTES =
  512 * 1024 * 1024;

export interface ProductionProjectSourceUnavailable {
  readonly sourceId: string;
  readonly projectId: string;
  readonly displayName: string;
  readonly status: number;
  readonly code: string;
  readonly message: string;
}

const PROVIDER_REFUSED_STATUSES: ReadonlySet<number> =
  new Set([400, 403, 404, 405, 410]);

export interface PersistedProductionProjectSource {
  readonly version:
    typeof PRODUCTION_PROJECT_SOURCE_VERSION;
  readonly sourceId: string;
  readonly projectId: string;
  readonly providerId: string;
  readonly displayName: string;
  readonly mimeType: string | null;
  readonly byteSize: number;
  readonly sha256: string;
  readonly relpath: string;
  readonly verified: true;
}

interface ResolvedRemoteProjectSource {
  readonly project:
    ChatGptLiveProjectSummary;
  readonly file:
    ChatGptLiveProjectFileSummary;
}

function selectedIds(
  values: readonly string[],
): readonly string[] {
  return Object.freeze(
    Array.from(
      new Set(
        values
          .map((value) => value.trim())
          .filter((value) => value.length > 0),
      ),
    ).sort((left, right) =>
      left.localeCompare(right),
    ),
  );
}

function safeMutationSuffix(
  value: string,
): string {
  const normalized =
    value.replaceAll(
      /[^A-Za-z0-9._-]/g,
      "-",
    );
  return (
    normalized.slice(0, 64) ||
    "source"
  );
}

function resolveSources(
  inventory: ChatGptLiveInventory,
): ReadonlyMap<
  string,
  ResolvedRemoteProjectSource
> {
  const sources =
    new Map<
      string,
      ResolvedRemoteProjectSource
    >();
  const ambiguous =
    new Set<string>();

  for (const project of inventory.projects) {
    for (
      const file of
        project.files ?? Object.freeze([])
    ) {
      if (ambiguous.has(file.id)) {
        continue;
      }
      const existing =
        sources.get(file.id);
      if (
        existing !== undefined &&
        existing.project.id !==
          project.id
      ) {
        sources.delete(file.id);
        ambiguous.add(file.id);
        continue;
      }
      sources.set(
        file.id,
        Object.freeze({
          project,
          file,
        }),
      );
    }
  }

  if (ambiguous.size > 0) {
    throw new Error(
      "Project Source provider identity is ambiguous across Projects: " +
        [...ambiguous].sort().join(", "),
    );
  }
  return sources;
}

export async function persistSelectedProductionProjectSources(
  input: {
    readonly client:
      ChatGptLiveClient;
    readonly inventory:
      ChatGptLiveInventory;
    readonly runtime:
      ProductionArchiveRuntime;
    readonly selectedProjectSourceIds:
      readonly string[];
    readonly runId: string;
    readonly observedAt: string;
    readonly maxBytes: number;
    /**
     * BUG-R8-06: called when the provider refuses one Source (HTTP 400/403/
     * 404/405/410). The Source is skipped and the run continues; without a
     * handler the error is rethrown as before.
     */
    readonly onSourceUnavailable?: (
      failure: ProductionProjectSourceUnavailable,
    ) => void;
  },
): Promise<
  readonly PersistedProductionProjectSource[]
> {
  if (
    !Number.isSafeInteger(
      input.maxBytes,
    ) ||
    input.maxBytes < 1
  ) {
    throw new RangeError(
      "Project Source maxBytes must be a positive safe integer",
    );
  }
  if (
    !Number.isFinite(
      Date.parse(input.observedAt),
    )
  ) {
    throw new TypeError(
      "Project Source observedAt must be a valid timestamp",
    );
  }

  const ids =
    selectedIds(
      input.selectedProjectSourceIds,
    );
  if (ids.length === 0) {
    return Object.freeze([]);
  }
  const available =
    resolveSources(input.inventory);
  const persisted:
    PersistedProductionProjectSource[] =
    [];
  const reservedPaths =
    new Map<
      string,
      {
        readonly sourceId: string;
        readonly sha256: string;
      }
    >();
  const existingProjectSourcePaths =
    new Map<string, string>();
  const hierarchy =
    await input.runtime.worker.client
      .hierarchy();
  // BUG-R9-24: Project Sources go under the project's existing folder (the
  // one its conversations already use), not a freshly planned one.
  const existingProjectRoots =
    new Map<string, string>();
  for (const row of hierarchy) {
    if (row.node_type === "project") {
      existingProjectRoots.set(
        row.canonical_id,
        row.canonical_relpath.replace(/\/+$/u, ""),
      );
    }
  }
  for (const row of hierarchy) {
    if (row.node_type !== "project-source") {
      continue;
    }
    const state =
      await input.runtime.worker.client
        .productionProjectSourceState(
          row.canonical_id,
        );
    if (
      state !== null &&
      state.relpath.trim().length > 0
    ) {
      existingProjectSourcePaths.set(
        archivePathEquivalenceKey(state.relpath),
        row.canonical_id,
      );
    }
  }

  for (const sourceId of ids) {
    const remote =
      available.get(sourceId);
    if (remote === undefined) {
      throw new Error(
        "selected Project Source is unavailable in the current live inventory: " +
          sourceId,
      );
    }

    const projectIdentityValue =
      projectIdentity(
        remote.project.id,
      );
    const sourceIdentity =
      projectSourceIdentity(
        remote.file.id,
      );
    const layout =
      planArchiveLayout({
        projects: [
          {
            identity:
              projectIdentityValue,
            originalTitle:
              remote.project.name,
            projectSources: [
              {
                identity:
                  sourceIdentity,
                originalFilename:
                  remote.file.name,
              },
            ],
          },
        ],
        budget:
          input.runtime.pathBudget,
      });
    if (
      layout.collisionCandidates
        .length > 0
    ) {
      throw new Error(
        "Project Source canonical path collision requires explicit collision resolution",
      );
    }
    const project =
      layout.projects[0];
    const existingRoot =
      existingProjectRoots.get(
        remote.project.id,
      );
    const rebase = <T extends { readonly relativePath: string }>(
      path: T | undefined,
    ): T | undefined =>
      path === undefined ||
      project === undefined ||
      existingRoot === undefined ||
      existingRoot === project.root
        ? path
        : {
            ...path,
            relativePath:
              existingRoot +
              path.relativePath.slice(
                project.root.length,
              ),
          };
    let planned =
      rebase(project?.projectSources[0]);
    if (
      project === undefined ||
      planned === undefined
    ) {
      throw new Error(
        "Project Source path planning did not produce the selected object",
      );
    }

    let bytes: Uint8Array;
    try {
      bytes =
        await input.client.downloadFile({
          fileId:
            remote.file.id,
          projectId:
            remote.project.id,
          maxBytes:
            input.maxBytes,
        });
    } catch (error) {
      if (
        input.onSourceUnavailable !== undefined &&
        error instanceof ChatGptLiveClientError &&
        PROVIDER_REFUSED_STATUSES.has(error.status)
      ) {
        input.onSourceUnavailable(
          Object.freeze({
            sourceId,
            projectId: remote.project.id,
            displayName: remote.file.name,
            status: error.status,
            code: error.code,
            message: error.message,
          }),
        );
        continue;
      }
      throw error;
    }
    if (
      bytes.byteLength >
      input.maxBytes
    ) {
      throw new Error(
        "Project Source exceeds configured production byte guard",
      );
    }
    const sha256 =
      sha256Bytes(bytes);

    const reserved =
      reservedPaths.get(
        archivePathEquivalenceKey(planned.relativePath),
      );
    const existingOwner =
      existingProjectSourcePaths.get(
        archivePathEquivalenceKey(planned.relativePath),
      );
    if (
      (reserved !== undefined &&
        reserved.sourceId !== sourceId) ||
      (existingOwner !== undefined &&
        existingOwner !== sourceId)
    ) {
      const alternateLayout =
        planArchiveLayout({
          projects: [
            {
              identity:
                projectIdentityValue,
              originalTitle:
                remote.project.name,
              projectSources: [
                {
                  identity:
                    sourceIdentity,
                  originalFilename:
                    safeMutationSuffix(
                      sourceId,
                    ) +
                    "-" +
                    remote.file.name,
                },
              ],
            },
          ],
          budget:
            input.runtime.pathBudget,
        });
      const alternateProject =
        alternateLayout.projects[0];
      const alternate =
        rebase(alternateProject?.projectSources[0]);
      if (
        alternateLayout.collisionCandidates
          .length > 0 ||
        alternate === undefined
      ) {
        throw new Error(
          "Project Source selection contains an unresolved identity collision: " +
            sourceId,
        );
      }
      planned = alternate;
      const suffixKey =
        archivePathEquivalenceKey(
          planned.relativePath,
        );
      const suffixReserved =
        reservedPaths.get(suffixKey);
      const suffixOwner =
        existingProjectSourcePaths.get(
          suffixKey,
        );
      if (
        (suffixReserved !== undefined &&
          suffixReserved.sourceId !==
            sourceId) ||
        (suffixOwner !== undefined &&
          suffixOwner !== sourceId)
      ) {
        const hashLayout =
          planArchiveLayout({
            projects: [
              {
                identity:
                  projectIdentityValue,
                originalTitle:
                  remote.project.name,
                projectSources: [
                  {
                    identity:
                      sourceIdentity,
                    originalFilename:
                      safeMutationSuffix(
                        sourceId,
                      ) +
                      "-" +
                      sha256.slice(0, 12) +
                      "-" +
                      remote.file.name,
                  },
                ],
              },
            ],
            budget:
              input.runtime.pathBudget,
          });
        const hashSource =
          rebase(
            hashLayout.projects[0]
              ?.projectSources[0],
          );
        const hashKey =
          hashSource === undefined
            ? undefined
            : archivePathEquivalenceKey(
                hashSource.relativePath,
              );
        const hashReserved =
          hashKey === undefined
            ? undefined
            : reservedPaths.get(hashKey);
        const hashOwner =
          hashKey === undefined
            ? undefined
            : existingProjectSourcePaths.get(
                hashKey,
              );
        if (
          hashLayout.collisionCandidates
            .length > 0 ||
          hashSource === undefined ||
          (hashReserved !== undefined &&
            hashReserved.sourceId !==
              sourceId) ||
          (hashOwner !== undefined &&
            hashOwner !== sourceId)
        ) {
          throw new Error(
            "Project Source selection contains an unresolved identity collision: " +
              sourceId,
          );
        }
        planned = hashSource;
      }
    }

    const indexed =
      await input.runtime.persistIndexMutation(
        input.runId +
          "-project-source-" +
          safeMutationSuffix(
            sourceId,
          ),
        async () => {
    if (
      await input.runtime.filesystem
        .fileExists(
          planned!.relativePath,
        )
    ) {
      const existing =
        await input.runtime.filesystem
          .readAllBytes(
            planned!.relativePath,
            {
              maxBytes:
                input.maxBytes,
            },
          );
      if (
        existing.byteLength !==
          bytes.byteLength ||
        sha256Bytes(existing) !==
          sha256
      ) {
        // Round 8 (BUG-R8-02): a Source whose bytes changed again must not
        // dead-end. Try the identity-suffixed name, then a content-addressed
        // name; reuse a candidate that already holds these exact bytes and
        // never overwrite different bytes (prior versions are preserved).
        const decorations = [
          safeMutationSuffix(sourceId) + "-",
          safeMutationSuffix(sourceId) + "-" + sha256.slice(0, 12) + "-",
        ];
        let chosen: typeof planned | undefined;
        for (const decoration of decorations) {
          const alternateLayout =
            planArchiveLayout({
              projects: [
                {
                  identity: projectIdentityValue,
                  originalTitle: remote.project.name,
                  projectSources: [
                    {
                      identity: sourceIdentity,
                      originalFilename: decoration + remote.file.name,
                    },
                  ],
                },
              ],
              budget: input.runtime.pathBudget,
            });
          const alternate =
            rebase(alternateLayout.projects[0]?.projectSources[0]);
          if (
            alternateLayout.collisionCandidates.length > 0 ||
            alternate === undefined
          ) {
            continue;
          }
          const decorationKey =
            archivePathEquivalenceKey(
              alternate.relativePath,
            );
          const decorationReserved =
            reservedPaths.get(decorationKey);
          const decorationOwner =
            existingProjectSourcePaths.get(
              decorationKey,
            );
          if (
            (decorationReserved !== undefined &&
              decorationReserved.sourceId !==
                sourceId) ||
            (decorationOwner !== undefined &&
              decorationOwner !== sourceId)
          ) {
            continue;
          }
          if (
            !(await input.runtime.filesystem.fileExists(
              alternate.relativePath,
            ))
          ) {
            await input.runtime.filesystem.writeChunks(
              alternate.relativePath,
              [bytes],
            );
            chosen = alternate;
            break;
          }
          const occupant =
            await input.runtime.filesystem.readAllBytes(
              alternate.relativePath,
              { maxBytes: input.maxBytes },
            );
          if (
            occupant.byteLength === bytes.byteLength &&
            sha256Bytes(occupant) === sha256
          ) {
            chosen = alternate;
            break;
          }
        }
        if (chosen === undefined) {
          throw new Error(
            "Project Source canonical path is occupied by different bytes: " +
              planned!.relativePath,
          );
        }
        planned = chosen;
      }
    } else {
      await input.runtime.filesystem
        .writeChunks(
          planned!.relativePath,
          [bytes],
        );
    }

    const verifiedBytes =
      await input.runtime.filesystem
        .readAllBytes(
          planned!.relativePath,
          {
            maxBytes:
              input.maxBytes,
          },
        );
    if (
      verifiedBytes.byteLength !==
        bytes.byteLength ||
      sha256Bytes(
        verifiedBytes,
      ) !== sha256
    ) {
      throw new Error(
        "Project Source read-back verification failed: " +
          planned!.relativePath,
      );
    }

    return input.runtime.worker
      .client
      .upsertProductionProjectSource({
                sourceId,
                projectId:
                  remote.project.id,
                providerId:
                  remote.file.id,
                projectDisplayName:
                  remote.project.name,
                projectCanonicalRelpath:
                  project.root + "/",
                displayName:
                  remote.file.name,
                mimeType:
                  remote.file
                    .mimeType,
                byteSize:
                  bytes.byteLength,
                sha256,
                relpath:
                  planned!.relativePath,
                observedAt:
                  input.observedAt,
                integrityState:
                  "VERIFIED",
      });
        },
      );
    const readBack =
      await input.runtime.worker
        .client
        .productionProjectSourceState(
          sourceId,
        );
    if (
      readBack === null ||
      readBack.relpath !==
        planned.relativePath ||
      readBack.sha256 !==
        sha256 ||
      readBack.byteSize !==
        bytes.byteLength ||
      readBack.integrityState !==
        "VERIFIED" ||
      indexed.sha256 !==
        sha256
    ) {
      throw new Error(
        "Project Source index verification failed: " +
          sourceId,
      );
    }

    reservedPaths.set(
      archivePathEquivalenceKey(planned.relativePath),
      Object.freeze({
        sourceId,
        sha256,
      }),
    );

    persisted.push(
      Object.freeze({
        version:
          PRODUCTION_PROJECT_SOURCE_VERSION,
        sourceId,
        projectId:
          remote.project.id,
        providerId:
          remote.file.id,
        displayName:
          remote.file.name,
        mimeType:
          remote.file.mimeType,
        byteSize:
          bytes.byteLength,
        sha256,
        relpath:
          planned.relativePath,
        verified:
          true as const,
      }),
    );
  }

  return Object.freeze(
    persisted,
  );
}

export const PROJECT_INSTRUCTIONS_FILENAME = "Project Instructions.md";

export interface PersistedProjectInstructions {
  readonly projectId: string;
  readonly relativePath: string;
  readonly sha256: string;
  readonly state: "written" | "unchanged" | "replaced";
  readonly previousCopyPath: string | null;
}

/** Literal Markdown text for typed project instructions (no formatting). */
function projectInstructionsMarkdown(
  project: ChatGptLiveProjectSummary,
  instructions: string,
): string {
  const fence = "`".repeat(
    Math.max(3, ...[...instructions.matchAll(/`+/gu)].map((match) => match[0].length + 1)),
  );
  return [
    `# Project Instructions`,
    "",
    `- Project: ${project.name.replace(/[\\`*_[\]<>|#]/gu, "\\$&")}`,
    `- Project ID: \`${project.id}\``,
    "",
    "The instructions below are the project's custom instructions exactly as the provider returned them.",
    "",
    `${fence}text`,
    instructions.replaceAll("\r\n", "\n"),
    fence,
    "",
  ].join("\n");
}

/**
 * BUG-R9-01: project custom instructions were never archived. They are
 * written to `<project folder>/Project Instructions.md` (the project's
 * existing folder when it has one). Changed instructions replace the file;
 * the previous bytes are kept once as `Project Instructions - previous-<sha12>.md`.
 */
export async function persistProductionProjectInstructions(input: {
  readonly runtime: ProductionArchiveRuntime;
  readonly projects: readonly ChatGptLiveProjectSummary[];
}): Promise<readonly PersistedProjectInstructions[]> {
  const hierarchy = await input.runtime.worker.client.hierarchy();
  const existingRoots = new Map<string, string>();
  for (const row of hierarchy) {
    if (row.node_type === "project") {
      existingRoots.set(row.canonical_id, row.canonical_relpath.replace(/\/+$/u, ""));
    }
  }
  const results: PersistedProjectInstructions[] = [];
  for (const project of input.projects) {
    const instructions = project.instructions ?? null;
    if (instructions === null || instructions.trim().length === 0) {
      continue;
    }
    const root =
      existingRoots.get(project.id) ??
      planArchiveLayout({
        projects: [{ identity: projectIdentity(project.id), originalTitle: project.name }],
        budget: input.runtime.pathBudget,
      }).projects[0]?.root;
    if (root === undefined) {
      continue;
    }
    const relativePath = `${root}/${PROJECT_INSTRUCTIONS_FILENAME}`;
    const bytes = new TextEncoder().encode(projectInstructionsMarkdown(project, instructions));
    const sha256 = sha256Bytes(bytes);
    let state: PersistedProjectInstructions["state"] = "written";
    let previousCopyPath: string | null = null;
    if (await input.runtime.filesystem.fileExists(relativePath)) {
      const existing = await input.runtime.filesystem.readAllBytes(relativePath, {
        maxBytes: MAX_PRODUCTION_PROJECT_SOURCE_BYTES,
      });
      const existingSha = sha256Bytes(existing);
      if (existingSha === sha256) {
        results.push(Object.freeze({ projectId: project.id, relativePath, sha256, state: "unchanged", previousCopyPath: null }));
        continue;
      }
      previousCopyPath = `${root}/Project Instructions - previous-${existingSha.slice(0, 12)}.md`;
      if (!(await input.runtime.filesystem.fileExists(previousCopyPath))) {
        await input.runtime.filesystem.writeChunks(previousCopyPath, [existing]);
      }
      state = "replaced";
    }
    await input.runtime.filesystem.writeChunks(relativePath, [bytes]);
    results.push(Object.freeze({ projectId: project.id, relativePath, sha256, state, previousCopyPath }));
  }
  return Object.freeze(results);
}
