export const ARCHIVE_INDEX_SCHEMA_VERSION = 3 as const;
/** Schema 2 is the flag-column index (starred/archived/pinned) before output format version. */
export const ARCHIVE_INDEX_SCHEMA_VERSION_V2 = 2 as const;
export const ARCHIVE_INDEX_PREVIOUS_SCHEMA_VERSION = 1 as const;
export const ARCHIVE_INDEX_CONTRACT_VERSION = "1.0.0" as const;
export const CANONICAL_ARCHIVE_INDEX_PATH =
  "Index/Archive Index.sqlite" as const;
export const ARCHIVE_INDEX_HIERARCHY_VIEW =
  "archive_hierarchy" as const;

export const ARCHIVE_INDEX_TABLE_NAMES = [
  "schema_meta",
  "archive_state",
  "projects",
  "conversations",
  "conversation_revisions",
  "conversation_outputs",
  "assets",
  "conversation_assets",
  "project_sources",
  "ingest_sources",
  "runs",
  "run_items",
  "problems",
  "collisions",
  "verification_results",
  "transactions",
  "change_ledger",
  "semantic_records",
  "semantic_work_queue",
  "semantic_provenance",
  "methodology_snapshots",
] as const;

export const ARCHIVE_INDEX_BOOTSTRAP_SQL = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS schema_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

export const ARCHIVE_INDEX_SCHEMA_SQL = `
${ARCHIVE_INDEX_BOOTSTRAP_SQL}

CREATE TABLE IF NOT EXISTS archive_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  archive_uuid TEXT NOT NULL UNIQUE,
  schema_version INTEGER NOT NULL,
  archive_contract_version TEXT NOT NULL,
  current_index_generation INTEGER NOT NULL DEFAULT 0 CHECK (current_index_generation >= 0),
  current_index_sha256 TEXT,
  last_commit_id TEXT REFERENCES transactions(commit_id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS projects (
  project_id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  canonical_relpath TEXT NOT NULL UNIQUE,
  source_scope TEXT NOT NULL,
  source_fingerprint TEXT,
  first_seen_at TEXT,
  last_seen_at TEXT,
  status TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS conversations (
  conversation_id TEXT PRIMARY KEY,
  project_id TEXT REFERENCES projects(project_id) ON DELETE RESTRICT,
  display_title TEXT NOT NULL,
  canonical_relpath TEXT NOT NULL UNIQUE,
  source_scope TEXT NOT NULL,
  current_revision INTEGER NOT NULL DEFAULT 0 CHECK (current_revision >= 0),
  current_raw_sha256 TEXT,
  current_normalized_sha256 TEXT,
  completeness_state TEXT NOT NULL,
  status TEXT NOT NULL,
  is_starred INTEGER CHECK (is_starred IS NULL OR is_starred IN (0, 1)),
  is_archived INTEGER CHECK (is_archived IS NULL OR is_archived IN (0, 1)),
  is_pinned INTEGER CHECK (is_pinned IS NULL OR is_pinned IN (0, 1)),
  first_archived_at TEXT,
  last_checked_at TEXT,
  last_accepted_at TEXT,
  sync_check_count INTEGER NOT NULL DEFAULT 0 CHECK (sync_check_count >= 0),
  increment_count INTEGER NOT NULL DEFAULT 0 CHECK (increment_count >= 0),
  repair_count INTEGER NOT NULL DEFAULT 0 CHECK (repair_count >= 0),
  rejected_candidate_count INTEGER NOT NULL DEFAULT 0 CHECK (rejected_candidate_count >= 0),
  output_format_version INTEGER CHECK (output_format_version IS NULL OR output_format_version >= 1)
);

CREATE TABLE IF NOT EXISTS conversation_revisions (
  conversation_id TEXT NOT NULL REFERENCES conversations(conversation_id) ON DELETE CASCADE,
  revision_no INTEGER NOT NULL CHECK (revision_no >= 1),
  accepted_at TEXT NOT NULL,
  source_observed_at TEXT,
  raw_relpath TEXT NOT NULL,
  raw_sha256 TEXT NOT NULL,
  source_fingerprint TEXT NOT NULL,
  source_class TEXT NOT NULL,
  completeness_state TEXT NOT NULL,
  message_count INTEGER NOT NULL CHECK (message_count >= 0),
  exchange_count INTEGER NOT NULL CHECK (exchange_count >= 0),
  asset_count INTEGER NOT NULL CHECK (asset_count >= 0),
  previous_raw_sha256 TEXT,
  acceptance_class TEXT NOT NULL,
  acceptance_reason TEXT NOT NULL,
  run_id TEXT REFERENCES runs(run_id) ON DELETE SET NULL,
  is_current INTEGER NOT NULL CHECK (is_current IN (0, 1)),
  output_format_version INTEGER CHECK (output_format_version IS NULL OR output_format_version >= 1),
  PRIMARY KEY (conversation_id, revision_no)
);

CREATE TABLE IF NOT EXISTS conversation_outputs (
  conversation_id TEXT NOT NULL,
  revision_no INTEGER NOT NULL,
  output_kind TEXT NOT NULL,
  relpath TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  byte_size INTEGER NOT NULL CHECK (byte_size >= 0),
  verifier_state TEXT NOT NULL,
  verified_at TEXT,
  PRIMARY KEY (conversation_id, revision_no, output_kind),
  FOREIGN KEY (conversation_id, revision_no)
    REFERENCES conversation_revisions(conversation_id, revision_no)
    ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS assets (
  asset_id TEXT PRIMARY KEY,
  provider_id TEXT,
  fallback_identity TEXT,
  display_name TEXT,
  mime_type TEXT,
  byte_size INTEGER CHECK (byte_size IS NULL OR byte_size >= 0),
  sha256 TEXT NOT NULL,
  relpath TEXT NOT NULL,
  first_seen_at TEXT,
  integrity_state TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS conversation_assets (
  conversation_id TEXT NOT NULL,
  revision_no INTEGER NOT NULL,
  asset_id TEXT NOT NULL REFERENCES assets(asset_id) ON DELETE RESTRICT,
  role TEXT,
  source_message_id TEXT,
  source_event_path TEXT,
  occurrence_ordinal INTEGER NOT NULL DEFAULT 0 CHECK (occurrence_ordinal >= 0),
  PRIMARY KEY (conversation_id, revision_no, asset_id, occurrence_ordinal),
  FOREIGN KEY (conversation_id, revision_no)
    REFERENCES conversation_revisions(conversation_id, revision_no)
    ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS project_sources (
  source_id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
  provider_id TEXT,
  display_name TEXT,
  mime_type TEXT,
  byte_size INTEGER CHECK (byte_size IS NULL OR byte_size >= 0),
  sha256 TEXT,
  relpath TEXT NOT NULL,
  first_seen_at TEXT,
  integrity_state TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ingest_sources (
  ingest_id TEXT PRIMARY KEY,
  run_id TEXT REFERENCES runs(run_id) ON DELETE SET NULL,
  source_type TEXT NOT NULL,
  source_ref TEXT,
  trust_class TEXT NOT NULL,
  completeness_state TEXT NOT NULL,
  source_sha256 TEXT,
  metadata_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS runs (
  run_id TEXT PRIMARY KEY,
  mode TEXT NOT NULL,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  status TEXT NOT NULL,
  scope_json TEXT NOT NULL,
  settings_fingerprint TEXT NOT NULL,
  archive_base_generation INTEGER,
  archive_final_generation INTEGER,
  summary_relpath TEXT,
  forensic_manifest_relpath TEXT
);

CREATE TABLE IF NOT EXISTS run_items (
  run_id TEXT NOT NULL REFERENCES runs(run_id) ON DELETE CASCADE,
  conversation_id TEXT NOT NULL,
  status TEXT NOT NULL,
  candidate_class TEXT,
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  error_code TEXT,
  commit_id TEXT REFERENCES transactions(commit_id) ON DELETE SET NULL,
  PRIMARY KEY (run_id, conversation_id)
);

CREATE TABLE IF NOT EXISTS problems (
  problem_id TEXT PRIMARY KEY,
  run_id TEXT REFERENCES runs(run_id) ON DELETE SET NULL,
  conversation_id TEXT REFERENCES conversations(conversation_id) ON DELETE SET NULL,
  category TEXT NOT NULL,
  severity TEXT NOT NULL,
  state TEXT NOT NULL,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  occurrence_count INTEGER NOT NULL CHECK (occurrence_count >= 1),
  retry_eligible INTEGER NOT NULL CHECK (retry_eligible IN (0, 1)),
  detail_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS collisions (
  collision_id TEXT PRIMARY KEY,
  run_id TEXT REFERENCES runs(run_id) ON DELETE SET NULL,
  requested_relpath TEXT NOT NULL,
  resolved_relpath TEXT,
  decision TEXT NOT NULL,
  user_response TEXT,
  wait_ms INTEGER NOT NULL CHECK (wait_ms >= 0),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS transactions (
  commit_id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(conversation_id) ON DELETE CASCADE,
  run_id TEXT REFERENCES runs(run_id) ON DELETE SET NULL,
  base_revision INTEGER,
  candidate_revision INTEGER,
  state TEXT NOT NULL,
  stage_relpath TEXT NOT NULL,
  base_raw_sha256 TEXT,
  candidate_raw_sha256 TEXT,
  base_index_sha256 TEXT,
  candidate_index_sha256 TEXT,
  started_at TEXT NOT NULL,
  committed_at TEXT,
  recovered_at TEXT,
  recovery_action TEXT
);

CREATE TABLE IF NOT EXISTS change_ledger (
  change_id TEXT PRIMARY KEY,
  commit_id TEXT NOT NULL REFERENCES transactions(commit_id) ON DELETE CASCADE,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  change_type TEXT NOT NULL,
  old_hash TEXT,
  new_hash TEXT,
  old_relpath TEXT,
  new_relpath TEXT,
  details_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS verification_results (
  verification_id TEXT PRIMARY KEY,
  run_id TEXT REFERENCES runs(run_id) ON DELETE SET NULL,
  conversation_id TEXT,
  revision_no INTEGER,
  verifier TEXT NOT NULL,
  scope TEXT NOT NULL,
  state TEXT NOT NULL,
  checks_json TEXT NOT NULL,
  evidence_relpath TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (conversation_id, revision_no)
    REFERENCES conversation_revisions(conversation_id, revision_no)
    ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS semantic_records (
  conversation_id TEXT NOT NULL,
  revision_no INTEGER NOT NULL,
  semantic_revision INTEGER NOT NULL CHECK (semantic_revision >= 1),
  state TEXT NOT NULL,
  r0 TEXT,
  r1 TEXT,
  r2 TEXT,
  r3 TEXT,
  r4 TEXT,
  source_raw_sha256 TEXT NOT NULL,
  source_fingerprint TEXT NOT NULL,
  methodology_id TEXT NOT NULL,
  model_id TEXT,
  generated_at TEXT NOT NULL,
  verified_at TEXT,
  PRIMARY KEY (conversation_id, revision_no, semantic_revision),
  FOREIGN KEY (conversation_id, revision_no)
    REFERENCES conversation_revisions(conversation_id, revision_no)
    ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS semantic_work_queue (
  conversation_id TEXT NOT NULL,
  revision_no INTEGER NOT NULL,
  state TEXT NOT NULL CHECK (
    state IN ('MISSING', 'PENDING', 'CLAIMED', 'CURRENT', 'STALE', 'FAILED', 'BLOCKED')
  ),
  priority INTEGER NOT NULL DEFAULT 0,
  reason TEXT NOT NULL,
  detected_at TEXT NOT NULL,
  last_attempt_at TEXT,
  failure_code TEXT,
  claimed_by TEXT,
  lease_expires_at TEXT,
  PRIMARY KEY (conversation_id, revision_no),
  FOREIGN KEY (conversation_id, revision_no)
    REFERENCES conversation_revisions(conversation_id, revision_no)
    ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS semantic_provenance (
  conversation_id TEXT NOT NULL,
  revision_no INTEGER NOT NULL,
  semantic_revision INTEGER NOT NULL,
  source_type TEXT NOT NULL,
  source_id TEXT NOT NULL,
  source_revision TEXT,
  source_fingerprint TEXT,
  details_json TEXT NOT NULL,
  PRIMARY KEY (
    conversation_id,
    revision_no,
    semantic_revision,
    source_type,
    source_id
  ),
  FOREIGN KEY (conversation_id, revision_no, semantic_revision)
    REFERENCES semantic_records(conversation_id, revision_no, semantic_revision)
    ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS methodology_snapshots (
  methodology_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  source_ref TEXT NOT NULL,
  source_revision TEXT,
  sha256 TEXT NOT NULL,
  relpath TEXT NOT NULL,
  captured_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_projects_status
  ON projects(status, canonical_relpath);
CREATE INDEX IF NOT EXISTS idx_conversations_project
  ON conversations(project_id);
CREATE INDEX IF NOT EXISTS idx_conversations_status
  ON conversations(status, completeness_state);
CREATE INDEX IF NOT EXISTS idx_conversations_last_checked
  ON conversations(last_checked_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_revisions_one_current
  ON conversation_revisions(conversation_id)
  WHERE is_current = 1;
CREATE INDEX IF NOT EXISTS idx_revisions_current
  ON conversation_revisions(conversation_id, is_current);
CREATE INDEX IF NOT EXISTS idx_revisions_hash
  ON conversation_revisions(raw_sha256);
CREATE INDEX IF NOT EXISTS idx_outputs_verifier
  ON conversation_outputs(verifier_state);
CREATE UNIQUE INDEX IF NOT EXISTS idx_assets_provider
  ON assets(provider_id)
  WHERE provider_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_assets_hash
  ON assets(sha256);
CREATE INDEX IF NOT EXISTS idx_project_sources_project
  ON project_sources(project_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_project_sources_provider
  ON project_sources(provider_id)
  WHERE provider_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_project_sources_hash
  ON project_sources(sha256);
CREATE INDEX IF NOT EXISTS idx_runs_status
  ON runs(status, started_at);
CREATE INDEX IF NOT EXISTS idx_run_items_status
  ON run_items(run_id, status);
CREATE INDEX IF NOT EXISTS idx_problems_open
  ON problems(state, severity, last_seen_at);
CREATE INDEX IF NOT EXISTS idx_collisions_path
  ON collisions(requested_relpath);
CREATE INDEX IF NOT EXISTS idx_verification_revision
  ON verification_results(conversation_id, revision_no);
CREATE INDEX IF NOT EXISTS idx_verification_state
  ON verification_results(state);
CREATE INDEX IF NOT EXISTS idx_transactions_state
  ON transactions(state, started_at);
CREATE INDEX IF NOT EXISTS idx_transactions_conversation
  ON transactions(conversation_id);
CREATE INDEX IF NOT EXISTS idx_change_ledger_commit
  ON change_ledger(commit_id);
CREATE INDEX IF NOT EXISTS idx_change_ledger_entity
  ON change_ledger(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_semantic_records_state
  ON semantic_records(state);
CREATE INDEX IF NOT EXISTS idx_semantic_records_source
  ON semantic_records(conversation_id, revision_no, source_raw_sha256);
CREATE INDEX IF NOT EXISTS idx_semantic_queue
  ON semantic_work_queue(state, priority DESC, detected_at);
CREATE INDEX IF NOT EXISTS idx_methodology_sha
  ON methodology_snapshots(sha256);

CREATE VIEW IF NOT EXISTS current_conversation_revisions AS
SELECT r.*
FROM conversation_revisions AS r
WHERE r.is_current = 1;

CREATE VIEW IF NOT EXISTS archive_hierarchy AS
SELECT
  'root:general' AS node_key,
  NULL AS parent_key,
  'root' AS node_type,
  '' AS canonical_id,
  'General' AS display_name,
  'General/' AS canonical_relpath,
  '0|000|General/' AS sort_key
UNION ALL
SELECT
  'conversation:' || c.conversation_id,
  'root:general',
  'conversation',
  c.conversation_id,
  c.display_title,
  c.canonical_relpath,
  '0|100|' || c.canonical_relpath || '|' || c.conversation_id
FROM conversations AS c
WHERE c.project_id IS NULL
UNION ALL
SELECT
  'root:projects',
  NULL,
  'root',
  '',
  'Projects',
  'Projects/',
  '1|000|Projects/'
UNION ALL
SELECT
  'project:' || p.project_id,
  'root:projects',
  'project',
  p.project_id,
  p.display_name,
  p.canonical_relpath,
  '1|100|' || p.canonical_relpath || '|0|' || p.project_id
FROM projects AS p
UNION ALL
SELECT
  'conversation:' || c.conversation_id,
  'project:' || c.project_id,
  'conversation',
  c.conversation_id,
  c.display_title,
  c.canonical_relpath,
  '1|100|' || p.canonical_relpath || '|1|' || c.canonical_relpath || '|' || c.conversation_id
FROM conversations AS c
JOIN projects AS p ON p.project_id = c.project_id
UNION ALL
SELECT
  'project-source:' || s.source_id,
  'project:' || s.project_id,
  'project-source',
  s.source_id,
  COALESCE(s.display_name, s.source_id),
  s.relpath,
  '1|100|' || p.canonical_relpath || '|2|' || s.relpath || '|' || s.source_id
FROM project_sources AS s
JOIN projects AS p ON p.project_id = s.project_id;
`;
