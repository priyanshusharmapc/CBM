# ADR-0047: Permission-aware archive reconnect

Status: Accepted (Phase 2 implementation, 2026-12-15; P2-6 in `7deef3e`)

## Context

A File System Access directory handle can outlive the page that selected it, but the handle is not durable archive authority and a browser permission grant is not a backup authorization. After a reload, the manager must not silently reopen a folder, initialize an empty or different directory, write qualification probes, or start acquisition.

P2-6 adds a convenience path back to the folder the user previously qualified. The canonical archive files and `Index/Archive Index.sqlite` remain authoritative; the browser only remembers a handle and the archive UUID that the user last attached.

## Stable requirements

- REQ-ARCH-002 / REQ-ARCH-006: the local filesystem is the runtime correctness boundary, and browser-local state is convenience, not archive authority.
- REQ-PROD-005 / REQ-API-009 / REQ-API-010: startup and reload cannot initiate provider work or automatic Resume; a foreground user action is required.

No stable requirement text changes.

## Decision

1. `src/filesystem/indexeddb-handle-cache.ts` stores a best-effort pointer in IndexedDB database `cbm-archive-handles`, object store `primary`, key `primary`. The schema-1 record is `{ schema: 1, handle, archiveUuid, folderName, savedAt }`. It is written only after a successful qualified attach and is replaced when the user selects another archive. `IndexedDbDirectoryHandleCache.authoritative` is `false`. Local QA mode does not save or read this browser record.
2. Startup reads the remembered record and calls only read-only `queryPermission({ mode: "readwrite" })` on the handle. It maps the result to `ready`, `prompt`, or `denied`. It does not call `requestPermission`, call `openProductionArchiveRuntime()`, initialize a runtime, write archive files, scan, Resume, or issue ChatGPT requests. The startup activity event is an in-memory operational projection, not an archive write.
3. IndexedDB absence/open failure, unavailable structured-clone handle storage (including `DataCloneError`), and synthetic/local-QA mode fall back without attaching. A failed save clears the unusable pointer and tells the user to choose the folder again; it never blocks use of the canonical archive.
4. An explicit **Reconnect** click on `[data-cbm-action="reconnect-archive"]` is the only path that calls `requestPermission` on the remembered handle. It re-queries permission and, when access is not already granted, calls `requestPermission({ mode: "readwrite" })` from that user gesture. Dismissal or denial leaves the archive detached.
5. After permission is granted, reconnect reads the existing `Index/Archive Index.sqlite` bytes read-only (bounded to 64 MiB) and inspects the index in the bundled Archive Index Worker. This read-only `archiveUuid` verification happens **before** `openProductionArchiveRuntime()` is reached through the existing attach flow. Missing, unreadable, invalid, or empty indexes produce `unavailable`; a different UUID produces `mismatch`. Both fail closed without initializing or writing the selected directory. Only an exact UUID match proceeds to attach, and even then no run or Resume starts.
6. **Forget this folder** on `[data-cbm-action="forget-archive-folder"]` clears only the browser IndexedDB `primary` record. It does not delete, rewrite, or detach canonical archive files.
7. Privacy-safe `archive.reconnect-*` activity events carry only `archiveUuid` and the reconnect/permission outcome `state`. They do not carry `folderName`, local paths, handles, or permission capabilities.

### Origin and UI boundary

The IndexedDB database belongs to the `chatgpt.com` origin, so same-origin page code is not excluded from attempting to open it. The manager UI currently uses an **open** Shadow DOM (`src/ui/operational-manager.ts:1601`); that is DOM encapsulation, not a same-origin storage security boundary. This ADR does not claim closed-Shadow-DOM isolation.

The security controls are instead the browser's permission checks, explicit user activation for `requestPermission`, exact archive UUID verification before runtime initialization, and the canonical archive/index authority rule. A stored handle is not a standing permission grant, is not rendered into the DOM, and is not sent in activity events. Reconnect does not silently turn the pointer into access or provider activity; a changed or empty folder remains fail-closed.

## Alternatives

- Store handles in `localStorage`: rejected because File System Access handles require structured clone storage and `localStorage` cannot hold them.
- Request permission during startup: rejected because reload/startup is not a user gesture and must not create a permission prompt or provider/run activity.
- Open the remembered directory before checking identity: rejected because runtime initialization and qualification probes could mutate an empty or wrong folder.
- Treat the remembered UUID as archive authority: rejected because the disk archive and `Index/Archive Index.sqlite` remain the sole authority and can legitimately be replaced or moved.

## Consequences

- A browser that preserves handles and permissions can offer a one-click, identity-checked reconnect; other browsers continue to use the native folder picker.
- A remembered pointer can become stale, denied, unavailable, or mismatched. Those states are visible and non-attaching rather than being repaired by writing to the folder.
- Same-origin storage is convenience state, not confidential storage. Its compromise does not authorize archive replacement or bypass deterministic verification, and clearing it cannot delete archive evidence.
- Forgetting the browser pointer does not change archive contents. Explicit Resume remains separately user-authorized under ADR-0024.

## Validation

- `tests/unit/archive-reconnect.test.ts` covers exact-UUID attachment only after an explicit action, permission dismissal/denial, mismatch and unreadable-folder non-attachment, startup `queryPermission` without `requestPermission` or runtime open, and Forget clearing only the browser store.
- `tests/unit/archive-reconnect-status.test.ts` keeps a failed archive-attachment cleanup distinct from the current connected state.
- `tests/browser/reconnect-retention.spec.ts` exercises prompt/denied reconnect UI, non-attachment before a click, Forget, and persistence of the run-log retention setting.
- `tests/unit/run-log-retention.test.ts` covers the independent bounded log-retention policy.

These are implementation checks, not final frozen-candidate qualification. Exact-build browser, UI, live signed-in, and release gates remain separately governed.

## Supersedes / superseded by

None.