import type {
  ChatGptLiveClient,
  ChatGptLiveInventory,
  ChatGptLiveProjectFileSummary,
  ChatGptLiveProjectSummary,
} from "../acquisition/chatgpt-live-client.js";
import {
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
    const planned =
      project?.projectSources[0];
    if (
      project === undefined ||
      planned === undefined
    ) {
      throw new Error(
        "Project Source path planning did not produce the selected object",
      );
    }

    const bytes =
      await input.client.downloadFile({
        fileId:
          remote.file.id,
        projectId:
          remote.project.id,
        maxBytes:
          input.maxBytes,
      });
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

    if (
      await input.runtime.filesystem
        .fileExists(
          planned.relativePath,
        )
    ) {
      const existing =
        await input.runtime.filesystem
          .readAllBytes(
            planned.relativePath,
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
        throw new Error(
          "Project Source canonical path is occupied by different bytes: " +
            planned.relativePath,
        );
      }
    } else {
      await input.runtime.filesystem
        .writeChunks(
          planned.relativePath,
          [bytes],
        );
    }

    const verifiedBytes =
      await input.runtime.filesystem
        .readAllBytes(
          planned.relativePath,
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
          planned.relativePath,
      );
    }

    const indexed =
      await input.runtime
        .persistIndexMutation(
          input.runId +
            "-project-source-" +
            safeMutationSuffix(
              sourceId,
            ),
          () =>
            input.runtime.worker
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
                  planned.relativePath,
                observedAt:
                  input.observedAt,
                integrityState:
                  "VERIFIED",
              }),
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
