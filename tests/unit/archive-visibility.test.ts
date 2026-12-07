import { readFileSync, readdirSync } from "node:fs";
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { describe, expect, it } from "vitest";

import type { ExecutionReport } from "../../src/application/completion-evaluator.js";
import { normalizeProviderExposedConversation } from "../../src/domain/normalized-content.js";
import {
  initializeArchiveIndex,
  type SqliteDatabasePort,
} from "../../src/index/archive-index.js";
import {
  ensureSemanticWorkSlot,
} from "../../src/index/semantic-work.js";
import {
  openTransientSqliteDatabase,
  type SqliteRuntimePort,
} from "../../src/index/sqlite-runtime.js";
import { renderCanonicalMarkdown } from "../../src/render/canonical-markdown.js";
import {
  generateOfflineReader,
  type OfflineReaderVendors,
} from "../../src/render/offline-reader.js";
import {
  generateRedactedShareCopy,
} from "../../src/render/redacted-share-copy.js";
import {
  projectArchiveVisibility,
  renderArchiveRefreshFailure,
  renderNoArchiveSelected,
} from "../../src/ui/archive-visibility.js";
import type {
  OperationalManagerController,
} from "../../src/ui/operational-manager.js";

async function sqlite(): Promise<SqliteRuntimePort> {
  return (await sqlite3InitModule()) as unknown as SqliteRuntimePort;
}

function vendors(): OfflineReaderVendors {
  const fontDir = "node_modules/katex/dist/fonts";
  return {
    dompurifyJavaScript: readFileSync(
      "node_modules/dompurify/dist/purify.min.js",
      "utf8",
    ),
    katexJavaScript: readFileSync(
      "node_modules/katex/dist/katex.min.js",
      "utf8",
    ),
    katexStylesheet: readFileSync(
      "node_modules/katex/dist/katex.min.css",
      "utf8",
    ),
    katexWoff2: readdirSync(fontDir)
      .filter((name) => name.endsWith(".woff2"))
      .sort()
      .map((filename) => ({
        filename,
        bytes: new Uint8Array(
          readFileSync(`${fontDir}/${filename}`),
        ),
      })),
  };
}

function seedIndex(database: SqliteDatabasePort): void {
  initializeArchiveIndex(database, {
    archiveUuid: "archive-t045",
    now: "2026-10-04T15:00:00.000Z",
  });
  database.exec({
    sql: `INSERT INTO conversations(
      conversation_id, project_id, display_title, canonical_relpath,
      source_scope, current_revision, current_raw_sha256,
      current_normalized_sha256, completeness_state, status,
      first_archived_at, last_checked_at, last_accepted_at,
      sync_check_count, increment_count, repair_count,
      rejected_candidate_count
    ) VALUES(
      'conv-t045', NULL, 'Visibility fixture', 'General/Visibility fixture/',
      'general', 2, 'raw-two', 'normalized-two', 'COMPLETE', 'ACCEPTED',
      '2026-10-04T15:00:00.000Z', '2026-10-04T15:01:00.000Z',
      '2026-10-04T15:01:00.000Z', 5, 2, 1, 3
    )`,
  });
  database.exec({
    sql: `INSERT INTO conversation_revisions(
      conversation_id, revision_no, accepted_at, source_observed_at,
      raw_relpath, raw_sha256, source_fingerprint, source_class,
      completeness_state, message_count, exchange_count, asset_count,
      previous_raw_sha256, acceptance_class, acceptance_reason,
      run_id, is_current
    ) VALUES(
      'conv-t045', 1, '2026-10-04T15:00:00.000Z', NULL,
      'General/Visibility fixture/Revisions/Revision 0001/Raw Conversation.json',
      'raw-one', 'fingerprint-one', 'structured-complete',
      'COMPLETE', 2, 1, 0, NULL, 'accepted', 'initial', NULL, 0
    )`,
  });
  database.exec({
    sql: `INSERT INTO conversation_revisions(
      conversation_id, revision_no, accepted_at, source_observed_at,
      raw_relpath, raw_sha256, source_fingerprint, source_class,
      completeness_state, message_count, exchange_count, asset_count,
      previous_raw_sha256, acceptance_class, acceptance_reason,
      run_id, is_current
    ) VALUES(
      'conv-t045', 2, '2026-10-04T15:01:00.000Z', NULL,
      'General/Visibility fixture/Raw Conversation.json',
      'raw-two', 'fingerprint-two', 'structured-complete',
      'COMPLETE', 3, 1, 0, 'raw-one', 'accepted', 'increment', NULL, 1
    )`,
  });
  ensureSemanticWorkSlot(database, {
    conversationId: "conv-t045",
    acceptedRevision: 2,
    detectedAt: "2026-10-04T15:02:00.000Z",
    state: "PENDING",
    sourceFingerprint: "fingerprint-two",
  });
}

function generatedDerived() {
  const conversation = normalizeProviderExposedConversation({
    conversationId: "conv-t045",
    messages: [
      {
        messageId: "user-1",
        sourceRole: "user",
        content: [
          {
            type: "text",
            text: "Prompt for outline",
          },
        ],
      },
      {
        messageId: "assistant-1",
        sourceRole: "assistant",
        content: [
          {
            type: "text",
            text: "Answer with reader searchable marker.",
          },
        ],
      },
    ],
  });
  const standard = renderCanonicalMarkdown({
    conversation,
    profile: "standard",
    title: "Visibility fixture",
  });
  const full = renderCanonicalMarkdown({
    conversation,
    profile: "full-fidelity",
    title: "Visibility fixture",
  });
  const reader = generateOfflineReader({
    vendors: vendors(),
    conversations: [
      {
        conversationId: "conv-t045",
        projectId: null,
        projectTitle: null,
        title: "Visibility fixture",
        standardMarkdown: standard,
        fullFidelityMarkdown: full,
        conversation,
      },
    ],
  });
  const share = generateRedactedShareCopy({
    conversationId: "conv-t045",
    acceptedMarkdown: [
      {
        role: "standard-markdown",
        text: standard,
      },
      {
        role: "full-fidelity-markdown",
        text: full,
      },
    ],
  });
  return { reader, share };
}

function durableReport(): ExecutionReport {
  return {
    runId: "run-t045",
    mode: "incremental-sync",
    scope: {
      description: "General",
    },
    headline: "clean-complete",
    cleanComplete: true,
    persisted: true,
    relativePath: "_logs/run-t045/execution-report.json",
    endedAt: "2026-10-04T15:05:00.000Z",
    forensicLogLocator: {
      summaryPath: "_logs/run-t045/summary.md",
      manifestPath: "_logs/run-t045/manifest.json",
    },
    accounting: {
      newCount: 0,
      changedCount: 1,
      unchangedCount: 2,
      repairCount: 1,
      rejectedCount: 3,
      acceptedIncrementCount: 1,
    },
  } as unknown as ExecutionReport;
}

class FakeVisibilityElement {
  readonly dataset: Record<string, string> = {};
  className = "";
  textContent: string | null = null;
  children: FakeVisibilityElement[] = [];

  replaceChildren(
    ...nodes: FakeVisibilityElement[]
  ): void {
    this.children = [...nodes];
  }

  append(
    ...nodes: FakeVisibilityElement[]
  ): void {
    this.children.push(...nodes);
  }
}

function refreshFailureFixture(): {
  readonly manager: OperationalManagerController;
  readonly section: FakeVisibilityElement;
} {
  const section =
    new FakeVisibilityElement();
  const documentValue = {
    createElement() {
      return new FakeVisibilityElement();
    },
  };
  const shadow = {
    querySelector(selector: string) {
      return selector ===
        '[data-cbm-section="archive-visibility"]'
        ? section
        : null;
    },
  };
  const manager = {
    host: {
      shadowRoot: shadow,
      ownerDocument:
        documentValue,
    },
  } as unknown as
    OperationalManagerController;
  return { manager, section };
}

describe("T045 archive visibility projection", () => {
  it("renders an explicit non-authoritative refresh failure state instead of leaving stale healthy archive visibility", () => {
    const {
      manager,
      section,
    } = refreshFailureFixture();

    renderArchiveRefreshFailure(
      manager,
      "synthetic index refresh failure",
    );

    expect(
      section.dataset.cbmArchiveStatus,
    ).toBe("refresh-failed");
    expect(
      section.children.map(
        (child) =>
          child.textContent,
      ),
    ).toEqual([
      "Archive refresh failed",
      "The attached archive could not be revalidated. Ordinary workflows stay blocked. Use Recovery on the Problems tab, or Refresh health in Settings to check again.",
      "synthetic index refresh failure",
    ]);
  });

  it("projects reader/share separation, SQLite revision/index health, semantic lag/work and durable reports", async () => {
    const runtime = await sqlite();
    const database = openTransientSqliteDatabase(runtime);
    seedIndex(database);
    const { reader, share } = generatedDerived();

    const projection = projectArchiveVisibility({
      database,
      reader,
      shareCopies: [share],
      executionReports: [durableReport()],
    });

    expect(projection.outputMeaning.rawAuthority).toContain(
      "Raw remains source authority",
    );
    expect(projection.reader).toMatchObject({
      enabled: true,
      readOnly: true,
      archiveAuthority: false,
      upgradesCanonicalCompleteness: false,
      localFullTextSearch: true,
      projectGrouping: true,
      promptOutlineJumpNavigation: true,
      attachmentIndicators: true,
      branchVisibility: true,
      standardAndFullFidelityViews: true,
      cacheRebuildableFromDerivedReaderData: true,
    });
    expect(projection.shareCopy).toEqual({
      enabled: true,
      copyCount: 1,
      visiblyDerived: true,
      archiveAuthority: false,
      upgradesCanonicalCompleteness: false,
      reviewRequired: true,
    });
    expect(projection.index.validation.valid).toBe(true);
    expect(projection.index.state?.archiveUuid).toBe("archive-t045");
    expect(projection.revisions).toEqual([
      expect.objectContaining({
        conversationId: "conv-t045",
        currentRevision: 2,
        syncChecks: 5,
        increments: 2,
        repairs: 1,
        rejectedCandidates: 3,
        completenessState: "COMPLETE",
        status: "ACCEPTED",
      }),
    ]);
    expect(projection.semantics).toMatchObject({
      pending: 1,
      current: 0,
      lagging: 0,
      failed: 0,
    });
    expect(projection.semantics.statuses[0]).toMatchObject({
      conversationId: "conv-t045",
      currentAcceptedRevision: 2,
      workState: "PENDING",
    });
    expect(projection.durableReports).toEqual([
      expect.objectContaining({
        runId: "run-t045",
        headline: "clean-complete",
        persisted: true,
        path: "_logs/run-t045/execution-report.json",
      }),
    ]);
    database.close();
  });

  it("keeps optional reader/share absence explicitly non-authoritative", async () => {
    const runtime = await sqlite();
    const database = openTransientSqliteDatabase(runtime);
    seedIndex(database);

    const projection = projectArchiveVisibility({
      database,
      reader: null,
      shareCopies: [],
      executionReports: [],
    });

    expect(projection.reader.enabled).toBe(false);
    expect(projection.reader.archiveAuthority).toBe(false);
    expect(projection.reader.upgradesCanonicalCompleteness).toBe(false);
    expect(projection.shareCopy.enabled).toBe(false);
    expect(projection.shareCopy.archiveAuthority).toBe(false);
    expect(projection.durableReports).toEqual([]);
    database.close();
  });
});

describe("R8 archive visibility gap tests", () => {
  it("reader capabilities require both reader-data and reader.js (data without script -> all false)", async () => {
    const runtime = await sqlite();
    const database = openTransientSqliteDatabase(runtime);
    seedIndex(database);
    const { reader, share } = generatedDerived();
    const noScript = { ...reader, files: reader.files.filter((f) => !f.relativePath.endsWith("/reader.js")) };
    const projection = projectArchiveVisibility({ database, reader: noScript, shareCopies: [share], executionReports: [durableReport()] });
    expect(projection.reader).toMatchObject({
      enabled: true, localFullTextSearch: false, projectGrouping: false, promptOutlineJumpNavigation: false,
      attachmentIndicators: false, branchVisibility: false, standardAndFullFidelityViews: false,
    });
  });
  it("renderNoArchiveSelected throws the exact slot-missing error when the section is absent", () => {
    const manager = { host: { shadowRoot: { querySelector: () => null }, ownerDocument: {} } } as unknown as OperationalManagerController;
    expect(() => renderNoArchiveSelected(manager)).toThrow(new Error("T045 archive visibility slot is missing"));
  });
});
