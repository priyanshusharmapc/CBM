import type {
  PreparedImportSource,
} from "../ui/selection-import.js";

function selectedProviderIds(
  selectedAttachmentIds:
    readonly string[],
): ReadonlySet<string> {
  return new Set(
    selectedAttachmentIds
      .filter((value) =>
        value.startsWith(
          "provider:",
        ),
      )
      .map((value) =>
        value.slice(
          "provider:".length,
        ),
      ),
  );
}

export function filterPreparedImportSourceAttachments(
  source: PreparedImportSource,
  selectedAttachmentIds:
    readonly string[],
): PreparedImportSource {
  const providerIds =
    selectedProviderIds(
      selectedAttachmentIds,
    );
  const selectedEntryPaths =
    new Set<string>();

  const candidates =
    source.result.candidates.map(
      (candidate) => {
        const assetReferences =
          candidate.assetReferences.filter(
            (reference) =>
              reference.providerId !==
                null &&
              providerIds.has(
                reference.providerId,
              ),
          );
        for (
          const reference of
            assetReferences
        ) {
          if (
            reference.sourceEntryPath !==
            null
          ) {
            selectedEntryPaths.add(
              reference.sourceEntryPath,
            );
          }
        }
        return Object.freeze({
          ...candidate,
          assetReferences:
            Object.freeze(
              assetReferences,
            ),
        });
      },
    );
  const assetCatalog =
    source.result.assetCatalog.filter(
      (entry) =>
        selectedEntryPaths.has(
          entry.path,
        ),
    );

  return Object.freeze({
    result: Object.freeze({
      ...source.result,
      candidates:
        Object.freeze(candidates),
      assetCatalog:
        Object.freeze(assetCatalog),
    }),
    assessment:
      source.assessment,
    projection:
      Object.freeze({
        ...source.projection,
        assetCount:
          assetCatalog.length,
      }),
    discovery:
      source.discovery,
    readEntryBytes(
      path: string,
      maxBytes: number,
      context?: {
        readonly conversationId:
          string;
      },
    ) {
      return source.readEntryBytes(
        path,
        maxBytes,
        context,
      );
    },
    retain() {
      return source.retain();
    },
    close() {
      return source.close();
    },
  });
}
