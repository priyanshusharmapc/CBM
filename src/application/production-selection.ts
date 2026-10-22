import type {
  ReconciledArchiveInventory,
} from "../domain/archive-inventory.js";
import type {
  RuntimeSettings,
} from "../settings/settings-runtime.js";
import {
  attachmentSelectedBySettings,
  projectSourceSelectedBySettings,
} from "../settings/settings-runtime.js";

export const PRODUCTION_SELECTION_VERSION =
  "production-selection-1" as const;

export interface ResolvedProductionSelection {
  readonly version:
    typeof PRODUCTION_SELECTION_VERSION;
  readonly conversationIds:
    readonly string[];
  readonly attachmentIds:
    readonly string[];
  readonly projectSourceIds:
    readonly string[];
}

function stable(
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

export function resolveProductionSelection(input: {
  readonly inventory:
    ReconciledArchiveInventory;
  readonly runtime: RuntimeSettings;
  readonly selectedConversationIds:
    readonly string[];
  readonly selectedProjectIds:
    readonly string[];
  readonly explicitlySelectedAttachmentIds:
    readonly string[];
  readonly explicitlySelectedProjectSourceIds:
    readonly string[];
  /**
   * BUG-R9-01: a Full Export with no explicit selection is the whole account,
   * so every Project Source in the inventory is in scope. The
   * `projectSourcesSelectedOnly` opt-in governs partial selections only.
   */
  readonly fullAccountExport?: boolean;
}): ResolvedProductionSelection {
  const conversationIds =
    stable(
      input.selectedConversationIds,
    );
  const selectedConversationSet =
    new Set(conversationIds);
  const selectedProjectSet =
    new Set(
      stable(input.selectedProjectIds),
    );
  const explicitAttachmentSet =
    new Set(
      stable(
        input
          .explicitlySelectedAttachmentIds,
      ),
    );
  const explicitProjectSourceSet =
    new Set(
      stable(
        input
          .explicitlySelectedProjectSourceIds,
      ),
    );

  const attachmentIds =
    stable(
      input.inventory
        .conversationAttachments
        .filter((record) => {
          const parentSelected =
            record.conversationIds.some(
              (id) =>
                selectedConversationSet.has(
                  String(id),
                ),
            );
          const explicitlySelected =
            explicitAttachmentSet.has(
              record.identity.assetId,
            );
          return attachmentSelectedBySettings(
            input.runtime,
            parentSelected,
            explicitlySelected,
          );
        })
        .map(
          (record) =>
            record.identity.assetId,
        ),
    );

  const projectSourceIds =
    stable(
      input.inventory.projectSources
        .filter((record) => {
          const projectSelected =
            record.projectIds.some(
              (id) =>
                selectedProjectSet.has(
                  String(id),
                ),
            );
          const explicitlySelected =
            explicitProjectSourceSet.has(
              String(record.identity.id),
            );
          return (
            input.fullAccountExport === true ||
            projectSourceSelectedBySettings(
              input.runtime,
              projectSelected,
              explicitlySelected,
            )
          );
        })
        .map(
          (record) =>
            String(record.identity.id),
        ),
    );

  return Object.freeze({
    version:
      PRODUCTION_SELECTION_VERSION,
    conversationIds,
    attachmentIds,
    projectSourceIds,
  });
}
