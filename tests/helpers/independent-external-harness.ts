import sqlite3InitModule from "@sqlite.org/sqlite-wasm";

interface HarnessArtifact {
  readonly path: string;
  readonly content: string;
}

interface HarnessDatabase {
  readonly pointer: unknown;
  exec(
    sqlOrOptions:
      | string
      | {
          readonly sql: string;
          readonly bind?: readonly (string | number | null)[];
          readonly rowMode?: "object";
          readonly callback?: (row: unknown) => boolean | void;
        },
  ): unknown;
  close(): void;
}

interface HarnessSqlite {
  readonly oo1: {
    readonly DB: new (
      filename?: string,
      flags?: string,
      vfs?: string,
    ) => HarnessDatabase;
  };
  readonly capi: {
    sqlite3_js_db_export(database: unknown): Uint8Array;
  };
}

interface ParsedArchiveContract {
  readonly contractVersion: string;
  readonly archiveSchemaVersion: string;
  readonly semanticSchemaVersion: string;
  readonly authority: {
    readonly producerNeutralAcceptance: boolean;
  };
  readonly outputBaseline?: {
    readonly retiredOutputFilenames?: readonly string[];
  };
  readonly pathPlanning: {
    readonly currentConversationFiles?: readonly string[];
    readonly generalConversationRootTemplate: string;
    readonly titleSanitization: {
      readonly replacement: string;
      readonly collapseWhitespace: boolean;
      readonly trimWhitespace: boolean;
      readonly trimTrailingDotsAndSpaces: boolean;
      readonly reservedOrEmptyFallback: string;
    };
  };
  readonly externalHarness: {
    readonly protocolVersion: string;
    readonly protocolPath: string;
    readonly protocolSchemaPath: string;
    readonly languageNeutral: boolean;
    readonly equalContractParticipant: boolean;
    readonly specialForeignRecordBranchRequired: boolean;
    readonly independentInteroperabilityQualificationRequired: boolean;
  };
}

interface ParsedHarnessProtocol {
  readonly protocolVersion: string;
  readonly languageNeutral: boolean;
  readonly bootstrap: {
    readonly requiredArtifacts: readonly string[];
    readonly dynamicAuthorityPaths: readonly string[];
    readonly unsupportedVersionAction: string;
  };
  readonly producerNeutrality: {
    readonly browserAndHarnessEqualParticipants: boolean;
    readonly acceptedAuthorityDependsOnProducerIdentity: boolean;
    readonly specialForeignRecordNamespaceRequired: boolean;
    readonly browserSpecialImportRequired: boolean;
    readonly producerIdentityIsProvenanceOnly: boolean;
  };
  readonly operations: readonly {
    readonly id: string;
    readonly owner: string;
    readonly requiresWriterLease: boolean;
    readonly requiresBaseCompareAndSwap: boolean;
    readonly mayMutateDeterministicState: boolean;
    readonly mayMutateSemanticState: boolean;
  }[];
  readonly semanticWrite: {
    readonly schemaVersion: string;
    readonly exactRevisionAndFingerprintRequired: boolean;
    readonly acceptedRawHashComesFromDeterministicState: boolean;
    readonly postWriteReadbackRequired: boolean;
  };
  readonly recognition: {
    readonly harnessProducedAcceptedStateUsesOrdinarySchema: boolean;
    readonly harnessProducedAcceptedStateUsesOrdinaryPaths: boolean;
    readonly browserMustRecognizeWithoutForeignRecordBranch: boolean;
  };
}

export interface IndependentHarnessBootstrap {
  readonly contract: ParsedArchiveContract;
  readonly protocol: ParsedHarnessProtocol;
  readonly sqliteSchemaSql: string;
}

export interface IndependentHarnessRoundTrip {
  readonly sqliteBytes: Uint8Array;
  readonly conversationId: string;
  readonly conversationPath: string;
  readonly requestedPath: string;
  readonly collisionPath: string;
  readonly rawSha256: string;
  readonly sourceFingerprint: string;
  readonly semanticProducer: string;
}

export class IndependentHarnessError extends Error {
  readonly code:
    | "MISSING_ARTIFACT"
    | "UNSUPPORTED_VERSION"
    | "INVALID_CONTRACT";

  constructor(
    code: IndependentHarnessError["code"],
    message: string,
  ) {
    super(message);
    this.name = "IndependentHarnessError";
    this.code = code;
  }
}

function artifactMap(
  artifacts: readonly HarnessArtifact[],
): ReadonlyMap<string, string> {
  return new Map(
    artifacts.map((artifact) => [
      artifact.path,
      artifact.content,
    ]),
  );
}

function requireArtifact(
  artifacts: ReadonlyMap<string, string>,
  path: string,
): string {
  const content = artifacts.get(path);
  if (content === undefined) {
    throw new IndependentHarnessError(
      "MISSING_ARTIFACT",
      "independent harness requires " + path,
    );
  }
  return content;
}

function parseJson<T>(
  artifacts: ReadonlyMap<string, string>,
  path: string,
): T {
  return JSON.parse(requireArtifact(artifacts, path)) as T;
}

export function bootstrapIndependentHarness(
  artifactsInput: readonly HarnessArtifact[],
): IndependentHarnessBootstrap {
  const artifacts = artifactMap(artifactsInput);
  const contract = parseJson<ParsedArchiveContract>(
    artifacts,
    "Archive System/archive-contract.json",
  );
  const protocol = parseJson<ParsedHarnessProtocol>(
    artifacts,
    "Archive System/external-harness-protocol.json",
  );

  if (
    contract.contractVersion !== "1.2.0" ||
    contract.archiveSchemaVersion !== "1.0.0" ||
    contract.semanticSchemaVersion !== "1.0.0" ||
    contract.externalHarness.protocolVersion !== "1.0.0" ||
    protocol.protocolVersion !== "1.0.0"
  ) {
    throw new IndependentHarnessError(
      "UNSUPPORTED_VERSION",
      "independent harness refuses mutation for unsupported contract/schema/protocol version",
    );
  }

  if (
    protocol.bootstrap.unsupportedVersionAction !==
      "refuse-mutation" ||
    protocol.languageNeutral !== true ||
    protocol.producerNeutrality
      .browserAndHarnessEqualParticipants !== true ||
    protocol.producerNeutrality
      .acceptedAuthorityDependsOnProducerIdentity !== false ||
    protocol.producerNeutrality
      .specialForeignRecordNamespaceRequired !== false ||
    protocol.producerNeutrality.browserSpecialImportRequired !==
      false ||
    contract.authority.producerNeutralAcceptance !== true ||
    contract.externalHarness.equalContractParticipant !== true ||
    contract.externalHarness.specialForeignRecordBranchRequired !==
      false
  ) {
    throw new IndependentHarnessError(
      "INVALID_CONTRACT",
      "archive does not advertise producer-neutral harness interoperability",
    );
  }

  // Contract 1.2.0 (Output Set v2): the published contract itself names the
  // five current files and the one retired legacy file the harness must
  // never write or require.
  const retired = contract.outputBaseline?.retiredOutputFilenames ?? [];
  const current = contract.pathPlanning.currentConversationFiles ?? [];
  if (
    current.length !== 5 ||
    retired.length !== 1 ||
    current.includes(retired[0] as string)
  ) {
    throw new IndependentHarnessError(
      "INVALID_CONTRACT",
      "archive contract 1.2.0 must publish five current files and the retired legacy file",
    );
  }

  for (const path of protocol.bootstrap.requiredArtifacts) {
    requireArtifact(artifacts, path);
  }

  return Object.freeze({
    contract,
    protocol,
    sqliteSchemaSql: requireArtifact(
      artifacts,
      "Archive System/sql/archive-index-schema.sql",
    ),
  });
}

const WINDOWS_RESERVED =
  /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;

export function independentPlanGeneralConversationPath(
  contract: ParsedArchiveContract,
  originalTitle: string,
): string {
  const rules = contract.pathPlanning.titleSanitization;
  const replacement =
    rules.replacement === "space"
      ? " "
      : rules.replacement;
  let safe = originalTitle.replace(
    /[<>:"/\\|?*\u0000-\u001f]/g,
    replacement,
  );
  if (rules.collapseWhitespace) {
    safe = safe.replace(/\s+/g, " ");
  }
  if (rules.trimWhitespace) {
    safe = safe.trim();
  }
  if (rules.trimTrailingDotsAndSpaces) {
    safe = safe.replace(/[. ]+$/g, "");
  }
  if (safe.length === 0) {
    safe = "_";
  }
  if (WINDOWS_RESERVED.test(safe)) {
    safe = "_" + safe;
  }

  const template =
    contract.pathPlanning.generalConversationRootTemplate;
  const marker = "<Conversation Title>";
  const markerIndex = template.indexOf(marker);
  if (markerIndex < 0) {
    throw new IndependentHarnessError(
      "INVALID_CONTRACT",
      "general conversation path template lacks title marker",
    );
  }
  const prefix = template.slice(0, markerIndex);
  const suffix = template
    .slice(markerIndex + marker.length)
    .replace(/\/$/, "");
  return (prefix + safe + suffix).replace(/\/$/, "");
}

export function independentResolveCollision(
  requestedPath: string,
  occupiedPaths: readonly string[],
): string {
  const occupied = new Set(occupiedPaths);
  if (!occupied.has(requestedPath)) {
    return requestedPath;
  }

  for (
    let version = 1;
    version <= occupied.size + 1;
    version += 1
  ) {
    const candidate =
      requestedPath + " (Version " + version + ")";
    if (!occupied.has(candidate)) {
      return candidate;
    }
  }
  throw new IndependentHarnessError(
    "INVALID_CONTRACT",
    "no non-overwriting Version N collision path could be allocated",
  );
}

function execute(
  database: HarnessDatabase,
  sql: string,
  bind?: readonly (string | number | null)[],
): void {
  if (bind === undefined) {
    database.exec(sql);
  } else {
    database.exec({ sql, bind });
  }
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    bytes.slice().buffer,
  );
  return Array.from(
    new Uint8Array(digest),
    (value) => value.toString(16).padStart(2, "0"),
  ).join("");
}

export async function createIndependentHarnessRoundTrip(
  artifacts: readonly HarnessArtifact[],
): Promise<IndependentHarnessRoundTrip> {
  const bootstrap = bootstrapIndependentHarness(artifacts);
  const operationIds = bootstrap.protocol.operations.map(
    (operation) => operation.id,
  );
  const expectedOperations = [
    "validate-archive",
    "render-deterministic",
    "plan-path",
    "resolve-collision",
    "update-index",
    "update-integrity",
    "write-semantic",
    "verify-output",
  ];
  if (
    operationIds.length !== expectedOperations.length ||
    expectedOperations.some(
      (id, index) => operationIds[index] !== id,
    )
  ) {
    throw new IndependentHarnessError(
      "INVALID_CONTRACT",
      "external harness operation surface is incomplete or reordered",
    );
  }

  const requestedPath =
    independentPlanGeneralConversationPath(
      bootstrap.contract,
      "Harness: Roundtrip?",
    );
  const collisionPath = independentResolveCollision(
    requestedPath,
    [
      requestedPath,
      requestedPath + " (Version 1)",
    ],
  );

  const conversationId = "external-harness-conversation-1";
  const rawPath =
    collisionPath + "/Raw Conversation.json";
  const rawBytes = new TextEncoder().encode(
    JSON.stringify({
      id: conversationId,
      title: "Harness: Roundtrip?",
      messages: [
        { role: "user", content: "contract round trip" },
        { role: "assistant", content: "recognized" },
      ],
    }),
  );
  const rawSha256 = await sha256Hex(rawBytes);
  const normalizedSha256 = await sha256Hex(
    new TextEncoder().encode("normalized:" + rawSha256),
  );
  const sourceFingerprint =
    "external-harness-source:" + rawSha256;
  const semanticProducer = "independent-t013-harness";

  const sqlite =
    (await sqlite3InitModule()) as unknown as HarnessSqlite;
  const database = new sqlite.oo1.DB(":memory:", "c");
  try {
    database.exec(bootstrap.sqliteSchemaSql);

    execute(
      database,
      "INSERT INTO schema_meta(key, value) VALUES('schema_version', '1')",
    );
    execute(
      database,
      "INSERT INTO schema_meta(key, value) VALUES('archive_contract_version', '1.0.0')",
    );
    execute(
      database,
      `INSERT INTO archive_state(
         id,
         archive_uuid,
         schema_version,
         archive_contract_version,
         current_index_generation,
         current_index_sha256,
         last_commit_id,
         updated_at
       ) VALUES(
         1,
         'external-harness-archive',
         1,
         '1.0.0',
         1,
         NULL,
         NULL,
         '2026-10-04T00:20:00.000Z'
       )`,
    );

    execute(
      database,
      `INSERT INTO runs(
         run_id,
         mode,
         started_at,
         ended_at,
         status,
         scope_json,
         settings_fingerprint,
         archive_base_generation,
         archive_final_generation,
         summary_relpath,
         forensic_manifest_relpath
       ) VALUES(
         'harness-run-1',
         'external-harness',
         '2026-10-04T00:10:00.000Z',
         '2026-10-04T00:20:00.000Z',
         'COMPLETED',
         '{"scope":"synthetic-contract-roundtrip"}',
         'settings-harness-1',
         0,
         1,
         NULL,
         NULL
       )`,
    );

    execute(
      database,
      `INSERT INTO conversations(
         conversation_id,
         project_id,
         display_title,
         canonical_relpath,
         source_scope,
         current_revision,
         current_raw_sha256,
         current_normalized_sha256,
         completeness_state,
         status,
         first_archived_at,
         last_checked_at,
         last_accepted_at,
         sync_check_count,
         increment_count,
         repair_count,
         rejected_candidate_count
       ) VALUES(
         ?1,
         NULL,
         'Harness: Roundtrip?',
         ?2,
         'general',
         1,
         ?3,
         ?4,
         'COMPLETE',
         'ACCEPTED',
         '2026-10-04T00:10:00.000Z',
         '2026-10-04T00:20:00.000Z',
         '2026-10-04T00:20:00.000Z',
         1,
         0,
         0,
         0
       )`,
      [
        conversationId,
        collisionPath,
        rawSha256,
        normalizedSha256,
      ],
    );

    execute(
      database,
      `INSERT INTO conversation_revisions(
         conversation_id,
         revision_no,
         accepted_at,
         source_observed_at,
         raw_relpath,
         raw_sha256,
         source_fingerprint,
         source_class,
         completeness_state,
         message_count,
         exchange_count,
         asset_count,
         previous_raw_sha256,
         acceptance_class,
         acceptance_reason,
         run_id,
         is_current
       ) VALUES(
         ?1,
         1,
         '2026-10-04T00:20:00.000Z',
         '2026-10-04T00:09:00.000Z',
         ?2,
         ?3,
         ?4,
         'MANUAL_EXTERNAL',
         'COMPLETE',
         2,
         1,
         0,
         NULL,
         'initial',
         'independent external harness contract round trip',
         'harness-run-1',
         1
       )`,
      [
        conversationId,
        rawPath,
        rawSha256,
        sourceFingerprint,
      ],
    );

    const outputRows = [
      {
        kind: "normalized",
        filename: "Normalized Conversation.json",
        sha256: normalizedSha256,
      },
      {
        kind: "standard-markdown",
        filename: "Conversation.md",
        sha256: await sha256Hex(
          new TextEncoder().encode(
            "standard-markdown:" + rawSha256,
          ),
        ),
      },
      {
        kind: "standard-docx",
        filename: "Conversation.docx",
        sha256: await sha256Hex(
          new TextEncoder().encode(
            "standard-docx:" + rawSha256,
          ),
        ),
      },
      {
        kind: "full-fidelity-markdown",
        filename: "Conversation - Full Fidelity.md",
        sha256: await sha256Hex(
          new TextEncoder().encode(
            "full-fidelity-markdown:" + rawSha256,
          ),
        ),
      },
    ] as const;

    for (const output of outputRows) {
      execute(
        database,
        `INSERT INTO conversation_outputs(
           conversation_id,
           revision_no,
           output_kind,
           relpath,
           sha256,
           byte_size,
           verifier_state,
           verified_at
         ) VALUES(
           ?1, 1, ?2, ?3, ?4, ?5, 'VERIFIED',
           '2026-10-04T00:20:00.000Z'
         )`,
        [
          conversationId,
          output.kind,
          collisionPath + "/" + output.filename,
          output.sha256,
          1,
        ],
      );
    }

    execute(
      database,
      `INSERT INTO run_items(
         run_id,
         conversation_id,
         status,
         candidate_class,
         attempt_count,
         error_code,
         commit_id
       ) VALUES(
         'harness-run-1',
         ?1,
         'ACCEPTED',
         'initial',
         1,
         NULL,
         NULL
       )`,
      [conversationId],
    );

    execute(
      database,
      `INSERT INTO transactions(
         commit_id,
         conversation_id,
         run_id,
         base_revision,
         candidate_revision,
         state,
         stage_relpath,
         base_raw_sha256,
         candidate_raw_sha256,
         base_index_sha256,
         candidate_index_sha256,
         started_at,
         committed_at,
         recovered_at,
         recovery_action
       ) VALUES(
         'harness-commit-1',
         ?1,
         'harness-run-1',
         NULL,
         1,
         'COMMITTED',
         '_transactions/harness-commit-1/',
         NULL,
         ?2,
         NULL,
         'candidate-index-harness-1',
         '2026-10-04T00:10:00.000Z',
         '2026-10-04T00:20:00.000Z',
         NULL,
         NULL
       )`,
      [conversationId, rawSha256],
    );

    execute(
      database,
      "UPDATE archive_state SET last_commit_id = 'harness-commit-1' WHERE id = 1",
    );
    execute(
      database,
      "UPDATE run_items SET commit_id = 'harness-commit-1' WHERE run_id = 'harness-run-1' AND conversation_id = ?1",
      [conversationId],
    );

    execute(
      database,
      `INSERT INTO change_ledger(
         change_id,
         commit_id,
         entity_type,
         entity_id,
         change_type,
         old_hash,
         new_hash,
         old_relpath,
         new_relpath,
         details_json,
         created_at
       ) VALUES(
         'harness-change-1',
         'harness-commit-1',
         'conversation',
         ?1,
         'ACCEPTED_INCREMENT',
         NULL,
         ?2,
         NULL,
         ?3,
         '{"producer":"independent-t013-harness"}',
         '2026-10-04T00:20:00.000Z'
       )`,
      [conversationId, rawSha256, rawPath],
    );

    execute(
      database,
      `INSERT INTO verification_results(
         verification_id,
         run_id,
         conversation_id,
         revision_no,
         verifier,
         scope,
         state,
         checks_json,
         evidence_relpath,
         created_at
       ) VALUES(
         'harness-verification-1',
         'harness-run-1',
         ?1,
         1,
         'independent-t013-harness',
         'contract-roundtrip',
         'PASS',
         '{"schema":true,"sourceBinding":true,"ordinarySchema":true}',
         NULL,
         '2026-10-04T00:20:00.000Z'
       )`,
      [conversationId],
    );

    execute(
      database,
      `INSERT INTO methodology_snapshots(
         methodology_id,
         name,
         source_ref,
         source_revision,
         sha256,
         relpath,
         captured_at
       ) VALUES(
         'methodology-harness-1',
         'Synthetic T013 methodology',
         'independent-test',
         '1',
         'methodology-sha-harness',
         'Archive System/methodology/t013-independent.md',
         '2026-10-04T00:15:00.000Z'
       )`,
    );

    execute(
      database,
      `INSERT INTO semantic_records(
         conversation_id,
         revision_no,
         semantic_revision,
         state,
         r0,
         r1,
         r2,
         r3,
         r4,
         source_raw_sha256,
         source_fingerprint,
         methodology_id,
         model_id,
         generated_at,
         verified_at
       ) VALUES(
         ?1,
         1,
         1,
         'CURRENT',
         'Harness Roundtrip',
         'External harness interoperability',
         'An independent harness writes ordinary revision-bound semantics.',
         'The synthetic external harness consumes only archive-root contracts and the portable SQLite schema, writes normal accepted and semantic state, and leaves no producer-specific recognition path.',
         'Browser and harness producers share the same contract-governed archive/index authority while semantic ownership stays source-bound.',
         ?2,
         ?3,
         'methodology-harness-1',
         'independent-test-model',
         '2026-10-04T00:18:00.000Z',
         '2026-10-04T00:19:00.000Z'
       )`,
      [conversationId, rawSha256, sourceFingerprint],
    );

    execute(
      database,
      `INSERT INTO semantic_work_queue(
         conversation_id,
         revision_no,
         state,
         priority,
         reason,
         detected_at,
         last_attempt_at,
         failure_code,
         claimed_by,
         lease_expires_at
       ) VALUES(
         ?1,
         1,
         'CURRENT',
         0,
         'independent harness semantic round trip verified',
         '2026-10-04T00:20:00.000Z',
         '2026-10-04T00:20:00.000Z',
         NULL,
         NULL,
         NULL
       )`,
      [conversationId],
    );

    execute(
      database,
      `INSERT INTO semantic_provenance(
         conversation_id,
         revision_no,
         semantic_revision,
         source_type,
         source_id,
         source_revision,
         source_fingerprint,
         details_json
       ) VALUES(
         ?1,
         1,
         1,
         'producer',
         ?2,
         '1',
         ?3,
         '{"independentImplementation":true,"productionWriterImports":false}'
       )`,
      [conversationId, semanticProducer, sourceFingerprint],
    );

    database.exec("PRAGMA foreign_key_check");
    const sqliteBytes =
      sqlite.capi.sqlite3_js_db_export(database).slice();

    return Object.freeze({
      sqliteBytes,
      conversationId,
      conversationPath: collisionPath,
      requestedPath,
      collisionPath,
      rawSha256,
      sourceFingerprint,
      semanticProducer,
    });
  } finally {
    database.close();
  }
}
