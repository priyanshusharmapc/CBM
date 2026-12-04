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

export interface CurrentChatRoute {
  readonly conversationId: string;
  /**
   * `general` for `/c/<id>`; `project` for a ChatGPT Project chat
   * (`/g/g-p-…/c/<id>`); `custom-gpt` for any other `/g/<gizmo>/c/<id>`.
   */
  readonly context:
    | "general"
    | "project"
    | "custom-gpt";
  /** The decoded `/g/<segment>` route segment, or null for a general chat. */
  readonly gizmoSegment: string | null;
}

function decodeRouteSegment(
  value: string | undefined,
): string | null {
  const raw = value?.trim() ?? "";
  if (raw.length === 0) {
    return null;
  }
  try {
    return decodeURIComponent(raw);
  } catch (error) {
    if (error instanceof URIError) {
      return null;
    }
    throw error;
  }
}

/**
 * Parses the open ChatGPT conversation from the page route. General chats use
 * `/c/<id>`; Project and custom-GPT chats use `/g/<gizmo-segment>/c/<id>`.
 * The conversation id is the same provider id in both shapes.
 */
export function currentChatRoute(
  locationValue:
    Pick<Location, "pathname">,
): CurrentChatRoute | null {
  const match =
    /^(?:\/g\/([^/?#]+))?\/c\/([^/?#]+)/.exec(
      locationValue.pathname,
    );
  if (match === null) {
    return null;
  }
  const conversationId =
    decodeRouteSegment(match[2]);
  if (conversationId === null) {
    return null;
  }
  if (match[1] === undefined) {
    return Object.freeze({
      conversationId,
      context: "general" as const,
      gizmoSegment: null,
    });
  }
  const gizmoSegment =
    decodeRouteSegment(match[1]);
  if (gizmoSegment === null) {
    return null;
  }
  return Object.freeze({
    conversationId,
    context: gizmoSegment.startsWith("g-p-")
      ? ("project" as const)
      : ("custom-gpt" as const),
    gizmoSegment,
  });
}

const PROJECT_ROUTE_SEGMENT =
  /^(g-p-[0-9a-f]{32})(?:-.*)?$/i;

/**
 * Project context for a Current Thread target. A Project association already
 * observed in the signed-in inventory is preferred. Only when the inventory
 * has none, the Project id is read from the open page's `/g/g-p-<32 hex>`
 * route, and only if that route is the target conversation itself. If the
 * inventory and the route name different Projects, both are returned so the
 * live acquisition path reports the context as ambiguous and fails closed.
 * Returns an empty list when no Project context is known.
 */
export function currentThreadProjectContext(
  input: {
    readonly conversationId: string;
    readonly inventoryRecords: ReadonlyArray<{
      readonly identity: { readonly id: unknown };
      readonly projectIds: readonly unknown[];
    }>;
    readonly route: CurrentChatRoute | null;
  },
): readonly string[] {
  const known = new Set<string>();
  for (const record of input.inventoryRecords) {
    if (
      String(record.identity.id) ===
      input.conversationId
    ) {
      for (const projectId of record.projectIds) {
        known.add(String(projectId));
      }
    }
  }
  const route = input.route;
  const routeProject =
    route !== null &&
    route.context === "project" &&
    route.conversationId === input.conversationId &&
    route.gizmoSegment !== null
      ? PROJECT_ROUTE_SEGMENT.exec(
          route.gizmoSegment,
        )?.[1] ?? null
      : null;
  if (known.size === 0) {
    return routeProject === null
      ? Object.freeze([])
      : Object.freeze([routeProject]);
  }
  if (routeProject !== null) {
    known.add(routeProject);
  }
  return Object.freeze(
    Array.from(known).sort(),
  );
}
export function currentChatConversationId(
  locationValue:
    Pick<Location, "pathname">,
): string | null {
  return (
    currentChatRoute(locationValue)
      ?.conversationId ?? null
  );
}
