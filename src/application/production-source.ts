import {
  reconcileArchiveInventory,
  type ArchiveInventoryObservation,
  type ReconciledArchiveInventory,
} from "../domain/archive-inventory.js";
import {
  attachmentLogicalIdentity,
} from "../domain/attachment-identity.js";
import {
  conversationIdentity,
  projectIdentity,
} from "../domain/identity.js";
import type {
  OfficialExportIngestionResult,
} from "../ingest/official-export.js";

export const PRODUCTION_SOURCE_PROJECTION_VERSION =
  "production-source-1" as const;

function rawRecord(
  value: unknown,
): Readonly<Record<string, unknown>> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  )
    ? value as Readonly<
        Record<string, unknown>
      >
    : {};
}

function sourceString(
  value: unknown,
): string | null {
  return typeof value === "string" &&
    value.trim().length > 0
    ? value
    : null;
}

function sourceBoolean(
  value: unknown,
): boolean {
  return value === true;
}

export async function buildProductionImportInventory(
  result: OfficialExportIngestionResult,
): Promise<ReconciledArchiveInventory> {
  const observations:
    ArchiveInventoryObservation[] = [];

  for (const candidate of result.candidates) {
    const raw =
      rawRecord(candidate.rawSource);
    const projectId =
      sourceString(
        raw["project_id"],
      );
    const projectName =
      sourceString(
        raw["project_name"],
      ) ?? projectId;
    const conversation =
      conversationIdentity(
        candidate.identity.id,
      );

    if (
      projectId !== null &&
      projectName !== null
    ) {
      const project =
        projectIdentity(projectId);
      observations.push({
        kind: "project",
        identity: project,
        displayName: projectName,
        metadata: {
          source:
            "openai-official-export",
        },
      });
      observations.push({
        kind: "conversation",
        identity: conversation,
        displayTitle:
          candidate.displayTitle,
        scope: "projects",
        projectIdentity:
          project,
      });
      if (
        sourceBoolean(
          raw["is_archived"],
        )
      ) {
        observations.push({
          kind: "conversation",
          identity: conversation,
          displayTitle:
            candidate.displayTitle,
          scope: "archived",
          projectIdentity:
            project,
        });
      }
      if (
        sourceBoolean(
          raw["is_starred"],
        )
      ) {
        observations.push({
          kind: "conversation",
          identity: conversation,
          displayTitle:
            candidate.displayTitle,
          scope: "starred",
          projectIdentity:
            project,
        });
      }
    } else {
      // BUG-R8-04: an archived non-project chat is listed only under Archived
      // (the live inventory's default General listing excludes archived chats).
      const archived = sourceBoolean(
        raw["is_archived"],
      );
      if (!archived) {
        observations.push({
          kind: "conversation",
          identity: conversation,
          displayTitle:
            candidate.displayTitle,
          scope: "general",
        });
      }
      if (archived) {
        observations.push({
          kind: "conversation",
          identity: conversation,
          displayTitle:
            candidate.displayTitle,
          scope: "archived",
        });
      }
      if (
        sourceBoolean(
          raw["is_starred"],
        )
      ) {
        observations.push({
          kind: "conversation",
          identity: conversation,
          displayTitle:
            candidate.displayTitle,
          scope: "starred",
        });
      }
    }

    for (
      const reference of
        candidate.assetReferences
    ) {
      if (
        reference.providerId === null
      ) {
        continue;
      }
      const identity =
        await attachmentLogicalIdentity({
          providerId:
            reference.providerId,
        });
      observations.push({
        kind:
          "conversation-attachment",
        identity,
        conversationIdentity:
          conversation,
        displayName:
          reference.displayName ??
          reference.providerId,
        mimeType:
          reference.mimeType,
      });
    }
  }

  return reconcileArchiveInventory(
    observations,
  );
}

export function currentChatConversationId(
  locationValue:
    Pick<Location, "pathname">,
): string | null {
  const match =
    /^\/c\/([^/?#]+)/.exec(
      locationValue.pathname,
    );
  const id =
    match?.[1]?.trim() ?? "";
  if (id.length === 0) {
    return null;
  }
  try {
    return decodeURIComponent(id);
  } catch (error) {
    if (error instanceof URIError) {
      return null;
    }
    throw error;
  }
}
