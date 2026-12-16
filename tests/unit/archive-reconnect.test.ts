import { describe, expect, it } from "vitest";

import {
  createArchiveOutputs,
  type EntryPointArchiveOutputsContext,
} from "../../src/bootstrap/entrypoint-archive-outputs.js";
import type {
  ArchiveDirectoryHandleLike,
} from "../../src/filesystem/file-system-access.js";
import type {
  RememberedArchiveHandle,
  RememberedArchiveHandleStore,
} from "../../src/filesystem/indexeddb-handle-cache.js";
import type {
  OperationalManagerController,
} from "../../src/ui/operational-manager.js";
import {
  formatShortDisplayId,
} from "../../src/logging/run-log-retention.js";

type PermissionStateLike =
  | "granted"
  | "prompt"
  | "denied";

function fakeElement() {
  return {
    dataset: {} as Record<string, string>,
    textContent: "",
    hidden: false,
    disabled: false,
    setAttribute(): void {},
    removeAttribute(): void {},
  };
}

function fakeManager(): {
  manager: OperationalManagerController;
  elements: Map<string, ReturnType<typeof fakeElement>>;
} {
  const elements = new Map<
    string,
    ReturnType<typeof fakeElement>
  >();
  for (const selector of [
    "[data-cbm-workflow-status]",
    "[data-cbm-destination-state]",
    "[data-cbm-settings-archive-state]",
    "[data-cbm-status-announcer]",
  ]) {
    elements.set(selector, fakeElement());
  }
  const shadowRoot = {
    querySelector: (selector: string) =>
      elements.get(selector) ?? null,
    querySelectorAll: () => [],
  };
  return {
    manager: {
      host: {
        dataset: {},
        shadowRoot,
      },
    } as unknown as OperationalManagerController,
    elements,
  };
}

function fakeHandle(
  permission: PermissionStateLike,
  requestResult: PermissionStateLike = permission,
): ArchiveDirectoryHandleLike & {
  queryPermission: () => Promise<PermissionStateLike>;
  requestPermission: () => Promise<PermissionStateLike>;
} {
  return {
    kind: "directory",
    name: "Remembered Archive",
    getDirectoryHandle: async () => {
      throw new Error("not implemented");
    },
    getFileHandle: async () => {
      throw new Error("not implemented");
    },
    removeEntry: async () => {},
    queryPermission: async () => permission,
    requestPermission: async () => requestResult,
  } as ArchiveDirectoryHandleLike & {
    queryPermission: () => Promise<PermissionStateLike>;
    requestPermission: () => Promise<PermissionStateLike>;
  };
}

type ContextOverrides = Omit<
  Partial<EntryPointArchiveOutputsContext>,
  "attachArchiveDestination"
> & {
  readonly attachArchiveDestination?: (
    replaceExisting: boolean,
    allowFilesystemRecovery?: boolean,
    rootHandle?: ArchiveDirectoryHandleLike,
  ) => Promise<unknown>;
};

function contextFor(
  overrides: ContextOverrides = {},
): {
  context: EntryPointArchiveOutputsContext;
  elements: Map<string, ReturnType<typeof fakeElement>>;
} {
  const { manager, elements } = fakeManager();
  const base = {
    manager,
    windowValue: {
      indexedDB: undefined,
    } as unknown as Window,
    now: () => "2026-12-15T00:00:00.000Z",
    runtime: null,
    running: false,
    archiveAttachmentPromise: null,
    archiveReconnectState: "none",
    archiveReconnectRecord: null,
    archiveReconnectNotice: null,
    archiveReconnectCache: null,
    archiveReconnectCacheAvailable: true,
    localQaArea: null,
    refreshWorkflowActionability: () => {},
    ...overrides,
  };
  return {
    context:
      base as unknown as EntryPointArchiveOutputsContext,
    elements,
  };
}

function storeWith(
  record: RememberedArchiveHandle | null,
): RememberedArchiveHandleStore & {
  cleared: () => number;
} {
  let clearCount = 0;
  return {
    readPrimary: async () => record,
    savePrimary: async () => true,
    clearPrimary: async () => {
      clearCount += 1;
      return true;
    },
    cleared: () => clearCount,
  };
}

describe("P2-6 permission-aware reconnect", () => {
  it("attaches only after permission, identity match, and an explicit click", async () => {
    const handle = fakeHandle("granted");
    const record: RememberedArchiveHandle = {
      schema: 1,
      handle,
      archiveUuid: "archive-uuid-1",
      folderName: "Remembered Archive",
      savedAt: "2026-12-14T00:00:00.000Z",
    };
    let attachCalls = 0;
    let outputs!: ReturnType<typeof createArchiveOutputs>;
    const { context, elements } = contextFor({
      archiveReconnectState: "prompt",
      archiveReconnectRecord: record,
      archiveReconnectCache: storeWith(record),
      inspectArchiveIdentity: async () =>
        "archive-uuid-1",
      refreshWorkflowActionability: () => {
        outputs.presentArchiveReconnectState();
      },
      attachArchiveDestination: async () => {
        attachCalls += 1;
        (
          context as {
            runtime: { archiveUuid: string } | null;
          }
        ).runtime = { archiveUuid: "archive-uuid-1" };
        // Simulate mid-attach actionability refresh while state is still "verifying".
        outputs.presentArchiveReconnectState();
        return {};
      },
    });
    outputs = createArchiveOutputs(context);

    await outputs.reconnectRememberedArchive();

    expect(attachCalls).toBe(1);
    expect(context.archiveReconnectState).toBe(
      "none",
    );
    expect(
      elements.get(
        "[data-cbm-destination-state]",
      )?.textContent,
    ).toBe("Attached");
    expect(
      elements.get(
        "[data-cbm-workflow-status]",
      )?.textContent,
    ).toContain(
      "Reconnected “Remembered Archive” (archive uuid-1).",
    );
    expect(
      elements.get(
        "[data-cbm-workflow-status]",
      )?.textContent,
    ).toContain("Nothing starts until you choose");
  });

  it("returns to prompt after dismissal and never opens the archive", async () => {
    const handle = fakeHandle("prompt", "prompt");
    const record: RememberedArchiveHandle = {
      schema: 1,
      handle,
      archiveUuid: "archive-uuid-1",
      folderName: "Remembered Archive",
      savedAt: "2026-12-14T00:00:00.000Z",
    };
    let attachCalls = 0;
    const { context } = contextFor({
      archiveReconnectState: "ready",
      archiveReconnectRecord: record,
      archiveReconnectCache: storeWith(record),
      inspectArchiveIdentity: async () => "archive-uuid-1",
      attachArchiveDestination: async () => {
        attachCalls += 1;
        return {};
      },
    });

    await createArchiveOutputs(
      context,
    ).reconnectRememberedArchive();

    expect(attachCalls).toBe(0);
    expect(context.archiveReconnectState).toBe(
      "prompt",
    );
    expect(context.archiveReconnectNotice).toContain(
      "was not allowed",
    );
  });

  it("treats denied permission, mismatched identity, and unreadable folders as non-attaching states", async () => {
    const record: RememberedArchiveHandle = {
      schema: 1,
      handle: fakeHandle("denied"),
      archiveUuid: "expected-uuid",
      folderName: "Remembered Archive",
      savedAt: "2026-12-14T00:00:00.000Z",
    };
    let attachCalls = 0;
    const denied = contextFor({
      archiveReconnectState: "prompt",
      archiveReconnectRecord: record,
      archiveReconnectCache: storeWith(record),
      attachArchiveDestination: async () => {
        attachCalls += 1;
        return {};
      },
    });
    await createArchiveOutputs(
      denied.context,
    ).reconnectRememberedArchive();
    expect(denied.context.archiveReconnectState).toBe(
      "denied",
    );

    const mismatch = contextFor({
      archiveReconnectState: "ready",
      archiveReconnectRecord: {
        ...record,
        handle: fakeHandle("granted"),
      },
      archiveReconnectCache: storeWith(record),
      inspectArchiveIdentity: async () =>
        "different-uuid",
      attachArchiveDestination: async () => {
        attachCalls += 1;
        return {};
      },
    });
    await createArchiveOutputs(
      mismatch.context,
    ).reconnectRememberedArchive();
    expect(mismatch.context.archiveReconnectState).toBe(
      "mismatch",
    );

    const unavailable = contextFor({
      archiveReconnectState: "ready",
      archiveReconnectRecord: {
        ...record,
        handle: fakeHandle("granted"),
      },
      archiveReconnectCache: storeWith(record),
      inspectArchiveIdentity: async () => null,
      attachArchiveDestination: async () => {
        attachCalls += 1;
        return {};
      },
    });
    await createArchiveOutputs(
      unavailable.context,
    ).reconnectRememberedArchive();
    expect(
      unavailable.context.archiveReconnectState,
    ).toBe("unavailable");
    expect(attachCalls).toBe(0);
  });

  it("startup only reads the remembered handle and queries permission without opening or requesting access", async () => {
    let queryCalls = 0;
    let requestCalls = 0;
    let openCalls = 0;
    const handle = {
      ...fakeHandle("granted"),
      queryPermission: async () => {
        queryCalls += 1;
        return "granted" as const;
      },
      requestPermission: async () => {
        requestCalls += 1;
        return "granted" as const;
      },
    };
    const record: RememberedArchiveHandle = {
      schema: 1,
      handle,
      archiveUuid: "archive-uuid-1",
      folderName: "Remembered Archive",
      savedAt: "2026-12-14T00:00:00.000Z",
    };
    const store = storeWith(record);
    const { context } = contextFor({
      archiveReconnectCache: store,
      archiveReconnectState: "none",
      archiveReconnectRecord: null,
      inspectArchiveIdentity: async () => {
        throw new Error("identity must not be inspected on startup");
      },
      attachArchiveDestination: async () => {
        openCalls += 1;
        return {};
      },
    });

    await createArchiveOutputs(
      context,
    ).initializeArchiveReconnect();

    expect(queryCalls).toBe(1);
    expect(requestCalls).toBe(0);
    expect(openCalls).toBe(0);
    expect(context.archiveReconnectState).toBe(
      "ready",
    );
    expect(context.archiveReconnectRecord).toBe(
      record,
    );
  });

  it("forget clears only the remembered record", async () => {
    const record: RememberedArchiveHandle = {
      schema: 1,
      handle: fakeHandle("granted"),
      archiveUuid: "archive-uuid-1",
      folderName: "Remembered Archive",
      savedAt: "2026-12-14T00:00:00.000Z",
    };
    const store = storeWith(record);
    const { context } = contextFor({
      archiveReconnectRecord: record,
      archiveReconnectCache: store,
    });

    await createArchiveOutputs(
      context,
    ).forgetRememberedArchive();

    expect(store.cleared()).toBe(1);
    expect(context.archiveReconnectRecord).toBeNull();
    expect(context.archiveReconnectState).toBe(
      "none",
    );
  });
});

describe("P2-6 short display IDs", () => {
  it("strips generated archive and run prefixes before truncating", () => {
    expect(
      formatShortDisplayId(
        "archive-550e8400-e29b-41d4-a716-446655440000",
      ),
    ).toBe("550e8400");
    expect(
      formatShortDisplayId(
        "archive-recovered-9c12ab34-e29b-41d4-a716-446655440000",
      ),
    ).toBe("9c12ab34");
    expect(
      formatShortDisplayId(
        "run-full-7b92c1d0-e29b-41d4-a716-446655440000",
      ),
    ).toBe("7b92c1d0");
    expect(
      formatShortDisplayId(
        "run-full-export-1700000000000-abcdef1234567890",
      ),
    ).toBe("17000000");
    expect(formatShortDisplayId("archive-uuid-1")).toBe(
      "uuid-1",
    );
  });

  it("uses the trimmed original as a fallback for empty or unknown prefixes", () => {
    expect(formatShortDisplayId("archive-")).toBe(
      "archive-",
    );
    expect(formatShortDisplayId("run-full-")).toBe(
      "run-full",
    );
    expect(
      formatShortDisplayId("  custom-identity-123456  "),
    ).toBe("custom-i");
    expect(formatShortDisplayId("   ")).toBe("");
  });
});
