import {
  CURRENT_LIVE_ACQUISITION_RELEASE_GATE,
} from "../../compliance/live-acquisition.js";
import { OUTPUT_FORMAT_VERSION } from "../../domain/output-format-version.js";

const LIVE_ACQUISITION_IMPLEMENTATION_STATEMENT =
  CURRENT_LIVE_ACQUISITION_RELEASE_GATE
    .implementationEnabled &&
  CURRENT_LIVE_ACQUISITION_RELEASE_GATE
    .permissionMintingAvailable
    ? "The signed-in live adapter is implemented and live-provider permission minting is available only for explicit foreground user Run or Resume intent."
    : "The signed-in live adapter is not currently available for provider acquisition.";

const LIVE_ACQUISITION_RELEASE_STATEMENT =
  "The active lifecycle status is " +
  CURRENT_LIVE_ACQUISITION_RELEASE_GATE
    .releaseStatus +
  ".";

const PUBLIC_TASK_LABELS: Readonly<Record<string, string>> =
  Object.freeze({
    T003: "canonical identity",
    T004: "path planning",
    T005: "collision resolution",
    T006: "conversation transaction",
    T007: "revision ledger",
    T008: "retention",
    T009: "attachment identity",
    T010: "packaging",
    T011: "Archive Index",
    T012: "semantic work",
    T013: "external harness",
    T014: "inventory reconciliation",
    T015: "normalization",
    T016: "canonical ingestion",
    T017: "source trust",
    T018: "candidate comparison",
    T019: "pagination",
    T020: "problem registry",
    T021: "workflow orchestration",
    T022: "manual resume",
    T023: "request scheduling",
    T024: "request timing",
    T025: "retry and cooldown policy",
    T026: "live-acquisition compliance",
    T027: "settings",
    T028: "forensic logging",
    T029: "privacy redaction",
    T030: "completion evaluation",
    T031: "raw/normalized baseline",
    T032: "Markdown rendering",
    T033: "DOCX rendering",
    T034: "human-readable paths",
    T035: "fidelity events",
    T036: "offline reader and share copies",
    T038: "core verification",
    T039: "Markdown verification",
    T040: "DOCX verification",
    T042: "operational manager",
    T052: "writer coordination",
    T056: "filesystem safety",
    T057: "local processing",
  });

function sanitizePublicHumanDocument(
  content: string,
): string {
  return content
    .replace(
      /\bT\d{3}\b/gu,
      (taskId) =>
        PUBLIC_TASK_LABELS[taskId] ??
        "the archive contract",
    )
    .replace(/owner directive/giu, "release authorization")
    .replace(/\bREADY\b/gu, "release-ready");
}

function sanitizePublicHumanDocuments<
  T extends Record<string, string>,
>(documents: T): { readonly [K in keyof T]: string } {
  return Object.freeze(
    Object.fromEntries(
      Object.entries(documents).map(
        ([path, content]) => [
          path,
          sanitizePublicHumanDocument(content),
        ],
      ),
    ),
  ) as { readonly [K in keyof T]: string };
}

const HUMAN_DOCUMENTS_SOURCE = {
  "Archive System/START HERE.md": `# ChatGPT Backup Manager Archive System

Contract version: 1.0.0

This archive is self-describing. Start here, then read the machine contract before writing anything.

## Authority

Accepted archive files under this archive root plus \`Index/Archive Index.sqlite\` are durable authority. Browser-private IndexedDB, OPFS, localStorage, cached directory handles, and UI state are convenience only.

Deterministic archive facts are owned by the Backup Manager or another contract-conforming deterministic producer. Revision-bound R0-R4 semantic content is owned by an authorized harness/LLM within its allocated fields. Producer identity does not create stronger or weaker accepted archive authority.

## Required read order for a fresh harness

1. \`Archive System/archive-contract.json\`
2. \`Archive System/archive-schema.json\`
3. \`Archive System/source-register.json\`
4. \`Archive System/source-lineage.json\`
5. \`Archive System/Archive Contract.md\`
6. \`Archive System/SQLite and Index Contract.md\`
7. \`Archive System/R0-R4 Semantic Guide.md\`
8. \`Archive System/Derivation and Source Binding.md\`
9. \`Archive System/Harness Read Write Protocol.md\`
10. \`Archive System/Incremental Safety and Revision Contract.md\`
11. \`Archive System/Verification Recovery and Collision Guide.md\`
12. \`Archive System/Source Methodologies.md\`
13. \`Archive System/Source Register.md\`

## Non-negotiable safety rules

- Never replace accepted state before deterministic staging, comparison, required generation, independent verification, and promotion succeed.
- Never use LLM judgment to decide archive replacement safety.
- Never write R0-R4 against a different revision or source fingerprint.
- Never mutate deterministic fields through a semantic write.
- Treat an older semantic projection as historical, not as permission to mutate current deterministic state.
- Reject mutation when the archive contract, schema catalog, semantic schema, or external-harness protocol version is unsupported.
- Harness-produced accepted state uses the ordinary paths and SQLite schema; no foreign-record namespace or special import branch exists.
- ${LIVE_ACQUISITION_IMPLEMENTATION_STATEMENT} Default CI and unattended qualification remain fixture/mock based under the separate T026 compliance boundary.
`,

  "Archive System/Archive Contract.md": `# Archive Contract

Version: 1.0.0

The archive is a producer-neutral local contract. Authority comes from accepted files, stable identity, source binding, schemas, provenance, deterministic safety rules, and independent verification.

## Root layout

- \`General/\`
- \`Projects/\`
- \`Archive System/\`
- \`Index/Archive Index.sqlite\`
- \`_integrity/\`
- \`_issues/\`
- \`_logs/\`
- \`_transactions/\`
- \`BACKUP_COMPLETE.json\`

Current conversation folders contain the five Output Set v2 files (Raw JSON, Normalized JSON, the reading copies Conversation.md and Conversation.docx, and Full Fidelity Markdown), optional Attachments, and conversation-local Revisions. A legacy \`Conversation - Full Fidelity.docx\` may remain in an older folder; it is inert and is deleted when that conversation's outputs are regenerated. The archive also carries one archive-level, derived Offline Reader under \`Derived/Offline Reader/\`, outside every conversation folder.

## Supported inventory scope

Supported conversation scan scopes are General, Projects, Starred, and Archived. Project metadata, Project Sources, and conversation attachments are part of the supported inventory model.

The same conversation may be observed in more than one scan scope. Scope membership is not identity. Reconciliation deduplicates by the T003 canonical conversation identity and preserves every observed scope rather than creating duplicate logical conversations. A Project conversation observed again in Starred or Archived remains the same conversation identity.

Project metadata is preserved as source metadata rather than promoted into identity. Project Sources deduplicate by canonical Project Source identity. Conversation attachments use the T009 immutable logical asset identity, so same-name attachments with distinct logical IDs remain distinct while repeated observations of the same logical asset collapse.

The inventory projection reports active, starred, and archived observations independently. Active means the canonical conversation was observed in the General or Projects active listing during that inventory pass; it is not inferred as the logical inverse of Archived. Conflicting Project relationships are preserved as explicit reconciliation conflicts rather than guessed away.

ChatGPT Library is disabled in the current contract. Library observations are excluded and reported as LIBRARY_DISABLED; they never enter the supported conversation/project/source/attachment inventory unless a future explicit requirements decision changes the contract.

## Top-level workflow orchestration

T021 exposes four top-level workflow modes: Full Export, Incremental Sync, Current Thread, and Recovery.

They are mode adapters over one canonical conversation-object engine, not four archive implementations. Every selected conversation is normalized into the same object request with the same Archive System authority, T014 canonical inventory identity, T018 deterministic comparison boundary, T006 conversation transaction boundary, required deterministic output roles, canonical SQLite/index semantics, independent verification requirement, and reporting shape.

Full Export and Incremental Sync use reconciled inventory selection and deduplicate by canonical conversation identity rather than scan scope membership. Current Thread is a one-conversation selection over the same engine and may not reduce output quality or skip the ordinary verification/output contract. Recovery may begin from filesystem-first conversation state, but it does not gain special acceptance authority and cannot bypass ordinary source validation, T018 comparison, or T006 promotion rules.

Each conversation remains an independent commit unit. A failed object does not retroactively roll back a prior committed object. Mode-specific archive authorities, namespaces, alternate SQLite authorities, or reduced-quality Current Thread outputs are forbidden.

T021 reports per-object outcomes and reconciled counts, but it does not declare the product's final completion headline. T030 remains the authority for multi-axis terminal completion classification, so a finished orchestration loop cannot by itself claim Verified complete.

## Local processing workers

T057 provides a separate bounded local-processing Worker lane for CPU-heavy deterministic work that can safely leave the foreground manager. The Plan default is exactly 2 local processing workers. User/configuration may select 1 through 4; values outside that range fail closed until measurement and requalification authorize a different bound.

The local-processing lane is distinct from the dedicated SQLite worker. SQLite/index mutation never runs inside this pool. Provider-facing requests and remote acquisition also never run inside this pool; the scheduler remains their owner.

The worker layer currently exposes local SHA-256 and T015 conversation normalization, and its work-class contract reserves normalization, hashing, rendering, asset processing, and other safe local processing for compatible handlers as their owning tasks land. A worker result is evidence returned to the canonical caller, not accepted archive authority.

Local worker tasks expose QUEUED, RUNNING, SUCCEEDED, FAILED, and CANCELLED state. Queued cancellation never dispatches work. Cancelling a running CPU task terminates that Worker and replaces it before later work. Worker errors propagate as FAILED task state and the pool replaces the failed Worker so independent queued work can continue.

The pool cannot commit T006 transactions, mutate T011 SQLite/index state, establish verifier authority, or bypass canonical acceptance boundaries. Local worker bundles are separately built and scaffold-verified to contain no provider/network primitives.

## Manual Resume

T022 detects resumable T021 run state from the canonical SQLite \`runs\` and \`run_items\` evidence after startup or reload. Detection is read-only. It preserves the prior run ID, mode, scope JSON, settings fingerprint, archive generation lineage, per-conversation attempts/status/commit IDs, current archive health, and completed/failed/pending counts.

Startup or reload never authorizes provider/remote acquisition merely because a resumable run exists. The startup projection is always \`BLOCKED_UNTIL_EXPLICIT_USER_ACTION\`.

Remote Resume authorization requires an explicit foreground-user Resume interaction bound to the same run ID. The authorization preserves that prior run as its lineage, preserves already-safe local state, is marked neither scheduled nor automatic, and is valid only while archive health is acceptable.

Scheduled automatic remote acquisition is outside the baseline. Automatic remote Resume after browser/process restart is prohibited. Background, startup, reload, scheduled, or automatic origins cannot mint the manual authorization.

The authorization is only the user-action gate for later request admission. T023 remains the owner of the central remote Request Scheduler. T022 itself introduces no provider/network adapter and cannot bypass the live-acquisition compliance gate.

## Central remote Request Scheduler

T023 is the single admission point for every permitted provider-facing inventory, conversation-detail/page, attachment-file, Project Source file, or other provider-read request. The Plan concurrency bound is exactly one active provider-facing request at a time.

Every executing remote adapter must receive and validate the runtime-branded central scheduler admission context. A queued task has no provider authority before admission. Scheduler snapshots/events expose queued, running, terminal state, admission order, and the maximum observed running count so qualification can prove that provider acquisition did not bypass central admission.

Cancellation is conservative. If a running provider executor is asked to cancel, the scheduler aborts its signal but keeps the sole provider slot occupied until that executor actually settles. An adapter that ignores AbortSignal therefore cannot create hidden overlap with the next request.

T057 local deterministic processing is a physically/logically separate lane. Local hashing/normalization/rendering-compatible work does not consume the remote provider slot and may continue while remote work waits in the scheduler queue.

T022 manual Resume authorization remains an independent user-intent prerequisite where a resumable run is involved; possessing scheduler access cannot manufacture that authorization. T024 owns minimum spacing, jitter, and phase-aware timeout/cancellation policy. T025 owns Retry-After interpretation, 429/global cooldown, bounded retry budgets, and deferred retryable-5xx timing. T026 owns only the separate live-acquisition compliance boundary.

${LIVE_ACQUISITION_RELEASE_STATEMENT} T023 automated qualification remains fixture-based, while the shipped signed-in live adapter is available only behind explicit foreground user action.

## Request pacing, jitter, adaptive slowdown, and phase timeouts

T024 extends the T023 central scheduler. Timing cannot be bypassed by calling a separate wrapper.

The Plan default ordinary provider start-to-start spacing is 2000 ms plus a uniformly selected integer jitter in the inclusive range 0 through 1000 ms. The first admitted request does not wait for an artificial predecessor. Every later request uses the most recent provider start time, the configured minimum spacing, one injected RNG sample, and any bounded adaptive-slowdown increment.

Tests inject the clock, timer port, and RNG so the exact start schedule is reproducible. Production uses the same policy with the system clock/timers and a normal RNG.

Adaptive slowdown is conservative and separate from Retry-After/global cooldown. A failed request, a timed-out request, or a successful request consuming at least 80 percent of its phase timeout increments one slowdown level, capped at four. Each level adds one configured minimum-spacing unit. A fast success decays one level. Manual cancellation does not increase slowdown. T024 does not interpret HTTP 429, Retry-After, or retry budgets; T025 owns that completed retry/cooldown policy.

Request phases are finite and settings-bound. Inventory and generic provider reads use the inventory timeout, conversation detail/page reads use the conversation timeout, and attachment/Project Source file reads use the file timeout. Plan defaults are 90 seconds, 180 seconds, and 300 seconds respectively. T027 is the only settings authority for these values and for spacing/jitter.

Timeout is terminal to the caller immediately: the request result rejects with explicit timeout state and the AbortSignal is triggered. If the underlying provider executor ignores cancellation, T023 safety still wins: the sole physical provider slot remains occupied until that executor actually settles. A queued request therefore cannot overlap a timed-out but still physically running provider operation.

Scheduler snapshots and events expose pacing waits, selected jitter, adaptive slowdown, phase timeout, timeout requests, caller terminal state, and physical running occupancy. This permits deterministic proof that configured bounds are respected and every caller-facing request has a finite lifecycle.

${LIVE_ACQUISITION_RELEASE_STATEMENT} T024 automated qualification uses synthetic scheduler permissions and fake clocks; owner-authorized manual live qualification is separately allowed.

## Live-acquisition compliance boundary

T026 retains the narrow ban-risk boundary while the owner directive restores the product's signed-in live backup capability. The old interpretation that the main userscript must contain no live client is superseded.

Provider reads require explicit foreground user Run or Resume intent. Default CI and unattended agent qualification remain fixture/mock based and do not hit a personal account. When the owner explicitly authorizes it, manual qualification against the owner's signed-in ChatGPT session is allowed.

Authentication bypass, CAPTCHA bypass, rate-limit bypass, anti-abuse bypass, and other protective-measure bypass remain forbidden. T023/T024/T025 pacing, timeout, Retry-After, cooldown, cancellation, and conservative single-provider-slot behavior remain mandatory for the live adapter.

${LIVE_ACQUISITION_IMPLEMENTATION_STATEMENT} ${LIVE_ACQUISITION_RELEASE_STATEMENT} Official export/manual/recovery remains a fallback and cannot substitute for signed-in-path qualification in a future READY decision.

## Forensic logging and logger health

T028 defines the mandatory forensic logging core under \`_logs/<run-id>/\`.

\`Run Summary.md\` is the logical human-readable front of the run log. It begins with important run outcome, logger health, durable/indexed counts, segment count, attempt count, known loss/truncation, and integrity continuity. It is a projection of the structured evidence, not an independent authority.

The detailed event stream is ordered NDJSON in \`events-0001.ndjson\`, \`events-0002.ndjson\`, and later contiguous segments. The default rotation limit is 64 MiB per segment. \`run-manifest.json\` records the ordered segment list, byte sizes, SHA-256 hashes, event counts, first/last sequence ranges, chained continuity hashes, immutable attempt history, logger health, loss counters, and final flush evidence.

Structured event categories cover run, UI, API, acquisition, processing, filesystem, catalog, verification, error, and logger lifecycle evidence. Every event distinguishes source occurrence time from capture time and persistence time. A total run-level capture sequence preserves order even when one event is later lost during persistence; such loss is disclosed as a sequence gap rather than silently renumbered.

Logger health is HEALTHY, DEGRADED, or FAILED. Pre-initialization loss, oversized-event truncation, event persistence failure, manifest/index persistence failure, and final flush failure are explicitly counted. A persistence/index/flush problem cannot be hidden behind a successful run outcome. Recoverable evidence loss degrades logger health; irreconcilable final evidence loss fails it.

Run attempts are append-only evidence. Resume or retry creates a new immutable attempt record with its own attempt ID, number, reason, start time, and first assigned sequence while preserving prior attempts and the single run-level event sequence.

Finalization is quiescent: the logger stops accepting new events, waits for already captured events to settle, rescans durable segments, and reconciles last assigned sequence, durable event count, indexed event count, segment hashes/ranges, and integrity continuity before the run log can be called finalized. The final summary and manifest are durably safe-replaced and independently re-read/verified.

The T011 run row binds \`summary_relpath\` and \`forensic_manifest_relpath\` to the canonical T028 artifacts. Detailed events remain archive-visible NDJSON evidence rather than a second substantive SQLite log database.

T028 exposes a payload transformation hook so T029 can apply privacy/redaction policy before persistence. T028 itself does not define redaction rules; T029 owns that policy boundary.

## Privacy redaction and sanitized diagnostics

T029 applies privacy policy before forensic event payloads are persisted. Authorization headers, bearer/API/session/JWT secrets, cookies, signed URL credentials including AWS X-Amz credential material, and equivalent credential-shaped values are redacted. Routine diagnostic body fields are replaced by structural summaries containing byte size and SHA-256 rather than duplicating private conversation or provider-response content.

The default Compatibility/Troubleshooting Bundle is content-free. It may contain product/contract/schema versions, coarse browser and userscript-manager information, boolean capability observations, sanitized endpoint shapes, status/error classes, pagination/verification/logger diagnostics, safe aggregate counts, and keyed pseudonymous correlation tokens. It excludes conversation bodies, titles, filenames, raw account/workspace/conversation/project identifiers, profile email, tokens, cookies, signed URL credentials, raw private response bodies, full filesystem paths, and the full high-entropy user-agent string.

Endpoint diagnostics retain method, safe/public host classification, static path shape, query parameter names, and status/error classes. Dynamic/private path segments and unknown hostnames are reduced to shape or pseudonymous correlation. Query parameter values are never included in the troubleshooting bundle.

Share-copy redaction is derived output only. A redacted share copy records source and derived hashes, remains review-required, is never automatically share-authorized, and cannot modify canonical archive artifacts. Redaction does not substitute for user review.

T029 does not create a second privacy authority in SQLite, does not rewrite canonical Raw or derived archive artifacts, and does not enable live provider acquisition.

T036 generates the optional Redacted Share Copy from accepted Markdown artifacts through the T029 redactor. The copy is derived and non-canonical. Its report states that redaction is heuristic and incomplete and may miss private information. It does not replace Raw, Normalized, Markdown, or DOCX and does not upgrade canonical completeness. The Offline Reader (spec 05 section 43.10) is archive-level, not per conversation. It lives at \`Derived/Offline Reader/index.html\` with its assets beside it, is generated automatically after each run that changed the archive (and can be regenerated from the Archive tab), and can be switched off in Settings; the default is on. It opens from the local disk (\`file://\`) with no server and no network. The index page carries the conversation list and the search data; each conversation's content is a separate data file, \`Derived/Offline Reader/data/c-<32 hex>.js\`, loaded only when that conversation is first opened, so the reader stays fast for archives of thousands of conversations. Each conversation shows the reading-copy view by default with math rendered, and a toggle reveals the Full Fidelity view including alternate branches. A run rewrites only the data files whose bytes changed. Switching the reader off stops automatic generation only; it neither rewrites nor deletes an existing reader. The reader is a read-only static view over accepted artifacts and canonical conversation and project identities. It bundles DOMPurify and KaTeX locally, does not require a CDN, and cannot back up, sync, resolve collisions, or edit SQLite. It is derived and disposable: deleting the reader never deletes canonical archive objects or changes completeness. Its search cache is disposable. Deleting that cache does not delete canonical archive objects. Reader HTML is not a canonical transcript and does not change the rule that no canonical HTML artifact is emitted. No PDF file is emitted. The offline Reader itself performs no live acquisition.


## Settings integrity and runtime binding

T027 defines one versioned settings authority for every setting exposed to the operator. Every exposed setting has a typed schema, default, constraints, visible control/current-value descriptor, persistence rule, reload restoration rule, actual runtime consumer, migration behavior, and reset-to-default behavior.

The canonical settings envelope uses schema version 1 under the browser-local key \`chatgpt-backup-manager.settings\`. Browser-local settings persistence is convenience/runtime configuration, not accepted archive authority. Run records may preserve a settings fingerprint as provenance, but the archive cannot infer accepted conversation truth from browser settings state.

Settings schema version 0 migrates forward to version 1. Unknown/dead keys are dropped during migration. Invalid/corrupt or future-version persisted settings fail safely to effective defaults without overwriting the original persisted evidence merely to hide the incompatibility.

The control surface exposes the current effective runtime value, not only the last user-entered text. Changing a mutable control persists the value; reconstructing the settings store after reload restores that value; building runtime settings then yields the same value to the declared consumer. Reset restores the schema default.

Controls that would contradict fixed product safety invariants are visible but read-only. Provider request concurrency remains exactly one because T023 owns that invariant. Raw JSON, Normalized JSON, Markdown, DOCX, SHA-256 integrity, required forensic logging, path-profile authority, and rejected-candidate preservation are likewise not exposed as misleading mutable switches in the current baseline.

Mutable acquisition policy includes scan scopes, minimum spacing, jitter maximum, bounded retry counts/late rounds, and finite phase timeout values. T024 and T025 consume those scheduler/retry policy settings. These settings cannot override the T026 live-acquisition compliance gate. Local processing concurrency is bound to the T057 supported range of one through four workers. Selection behavior, post-run verification, logging projection, density, log-pane sizing, auto-scroll, and reduced-motion values have explicit runtime-policy consumers rather than UI-only storage.

T027 exposes semantic control descriptors so the required control/current-value contract is testable before the foreground manager exists. T042 owns rendering those same descriptors into the final visible manager. T027 does not create a competing UI implementation.

Dead, UI-only, behaviorless, or hidden contradictory settings are not allowed. A setting is not considered exposed unless its schema definition and runtime binding both exist.

## Normalized rich-content model

\`Normalized Conversation.json\` is the canonical deterministic rich-content projection of accepted provider-exposed source data. It does not replace Raw evidence.

Normalized message content uses explicit typed blocks for text, code, execution output, file attachments, images, audio/transcription, video or realtime-media references, citations/references, search/source groups, tool calls/results, Canvas/Text Docs/artifacts, Deep Research content, provider-exposed reasoning summaries, and explicit unknown provider content.

Provider-exposed Canvas/Text Docs/artifacts and other non-message objects remain explicit conversation-level non-message objects. They are not silently flattened into message text.

Citations preserve provider-exposed title, URL, and source identity. A reference with neither URL nor source identity must retain an unresolved-reference diagnostic; the normalizer never fabricates a destination.

Unknown/future provider content, roles, asset categories, fields, and non-message object types are preserved as explicit raw/unknown/other evidence when safely representable. Unsupported or non-JSON/cyclic evidence fails conservatively instead of being recursively treated as understood semantics or silently discarded.

Provider-exposed reasoning summaries/metadata may be preserved as typed blocks. Hidden/private chain-of-thought is not an acquisition, extraction, normalization, rendering, or verification target.

Source extras remain JSON-compatible raw evidence alongside typed normalized fields so later provider additions can survive without being promoted into guessed semantics.

## Raw and normalized output baseline

Each accepted conversation has five current outputs (Output Set v2, contract 1.2.0): \`Raw Conversation.json\`, \`Normalized Conversation.json\`, the reading copies \`Conversation.md\` and \`Conversation.docx\`, and the complete record \`Conversation - Full Fidelity.md\`. \`Conversation - Full Fidelity.docx\` is retired; an older archive may still contain one, which is inert and is deleted when that conversation's outputs are next regenerated. No HTML is emitted.

\`Raw Conversation.json\` is the highest stored conversation evidence. When the producer supplies the original UTF-8 bytes, those bytes are stored and hashed unchanged. Their SHA-256 is the original byte hash. A separate canonical object hash is recorded and is not labeled as the original byte stream. When only a parsed object is available, the archive stores canonical JSON and leaves the original byte hash unavailable. The record labels the stored bytes with a byte authority, \`original-bytes\` (live acquisition stores the exact response body, not re-serialized, key-sorted, re-indented or re-encoded, with no BOM and nothing added by the product) or \`canonical-object\` (the canonical serialization of the source object, used when the exact source text cannot be isolated losslessly). The label is never omitted or overstated, and the Normalized envelope repeats it. Before acceptance the bytes must decode as UTF-8 and parse as one JSON object that passes the identity, mapping, current-node and active-path checks; a candidate that fails is never repaired or partially accepted and is kept under \`Revisions/Rejected Candidates/\`. Equality for incremental comparison is structural, so byte-level formatting differences alone never create a revision.

\`Normalized Conversation.json\` is deterministic T015 normalized JSON. It reopens through the T015 parser. The complete raw mapping/tree, including nodes that are not on the provider-designated active path and nodes without messages, is preserved in normalized \`sourceExtras.branchTree\`. No separate branch-annex file is emitted.

Schema 2 (spec 05 section 43.4) adds an envelope on that model: schema identity \`chatgpt-backup-manager/normalized-conversation\`, schemaVersion \`2.0.0\`, a conversation header (title, Project, custom GPT, created and updated as source value plus derived UTC ISO, flags, models, source kind and reference, Raw SHA-256 and byte authority, current node, counts), the active path with the reading copies' message and turn numbers, and one attachment record per logical attachment (provider ID, original name, display name, kind, MIME type, byte size, SHA-256, archive-relative path and the messages that use it; byte size and SHA-256 come from the stored bytes when stored, so the file, the index and \`_record.json\` agree). Product pipeline state is not stored in the file. Schema versioning is semantic: adding a field is a minor change that readers ignore, and removing a field or changing its meaning is a major change; schema 2 is additive over schema 1. The independent verifier recomputes the envelope from the messages and the Raw bytes rather than trusting it. The JSON Schema is \`Archive System/schemas/normalized-conversation.schema.json\` (JSON Schema 2020-12).

\`_record.json\` records conversation identity, raw and normalized paths, SHA-256 hashes, byte lengths, branch/tree evidence, message and active-path counts, the attachment inventory known to the normalized model, and \`outputFormatVersion\`. Same-size corruption changes the SHA-256. The record does not claim independent verification; that remains T038.

The product output format version is ${String(OUTPUT_FORMAT_VERSION)}, the single constant \`OUTPUT_FORMAT_VERSION\` in \`src/domain/output-format-version.ts\`. It changes when the reading copy, Full Fidelity, Normalized, or Raw format changes. Every output set records that version in the Archive Index (\`conversations.output_format_version\` and the current \`conversation_revisions\` row) and in \`_record.json\`. A missing version, or a lower one, means the derivatives are regenerated locally from the accepted Raw, with no provider request and no new conversation revision. That happens when the conversation is next processed, or for the whole archive through the Archive tab's Refresh outputs action. A legacy \`Conversation - Full Fidelity.docx\` is deleted as part of that regeneration and is never an output of the current set.

A conversation transaction requires the raw, normalized, standard Markdown, standard DOCX and Full Fidelity Markdown roles. The Markdown outputs are \`text/markdown\`; the DOCX reading copy is \`application/vnd.openxmlformats-officedocument.wordprocessingml.document\`, produced by dolanmiu/docx 9.8.1 (MIT) as direct structural OOXML with native Office Math equations. HTML is never emitted or converted.

The reading copies render the provider-designated current path without noise: the title, one small header line (date, turn count, model, Project), and turns numbered 1..N with the verbatim prompt and the visible reply. Hidden-by-default activity (reasoning, tool calls and results, executed code and its output, search activity, hidden context), placeholders, provider markup, identifiers and timestamps are left out of the reading copies and remain in Raw, Normalized and Full Fidelity. Full Fidelity shows every semantically meaningful event with Message and Turn numbers, a verbatim Prompt Index, and an "Other versions" appendix of alternate branches. Independent verification reopens every output and recomputes SHA-256; producer success is never verification. The verifiers check the Raw byte authority label against the stored bytes, the Normalized envelope against the messages and the Raw bytes, and fail a reading copy that contains catalogued noise (spec 05 section 43.5, N1 to N6), shows a wrong attachment type or readable size, drops or moves a visible prompt or reply, or does not number its turns 1..N without gaps identically to the other reading copy and Full Fidelity; they check Full Fidelity's message numbers, turn numbers and "Other versions" appendix.

## Official OpenAI export ingestion

T016 accepts only user-supplied export material: a ZIP, an already extracted folder, or directly supplied conversation JSON. The adapter performs no provider network request and does not invoke live ChatGPT acquisition.

The conversation source may be \`conversations.json\` or numbered conversation JSON shards. Shards are processed one at a time under configured byte/count bounds. ZIP input is read through random-access zip.js entry access with strict filename/ambiguity/integrity checks; the adapter does not eagerly extract the full archive into memory.

The supplied input is fingerprinted with SHA-256. ZIP blobs are hashed incrementally in bounded chunks. Extracted folders use a deterministic manifest fingerprint over sorted entry paths, byte sizes and per-entry SHA-256 values.

Every official-export conversation must expose a non-empty source/canonical conversation ID. Mapping trees preserve all reachable and orphaned message-bearing nodes in deterministic graph order rather than keeping only the current branch. Provider message roles and T015 typed rich content are normalized without changing canonical identity. Unknown top-level/source content remains raw evidence rather than being silently discarded or guessed.

Related export files remain a lazy asset catalog. Provider asset pointers resolve to matching export entries when deterministic; missing or ambiguous matches produce diagnostics instead of network fetches or invented locations.

T016 emits the same source-neutral canonical ingestion candidate used by other accepted producers. Raw provider evidence and producer provenance may differ by source, but canonical identity, normalized deterministic content, asset relationships and verifier semantics share one boundary. The T016 verifier checks identity binding, Raw and Normalized hashes, and Normalized JSON readback before later acceptance work can rely on the candidate.

T016 does not assign the formal structured-complete/partial/manual/DOM/unknown trust classes. T017 owns that classification and the rule that partial or recovery inputs cannot claim clean verified-complete status. T018 separately owns deterministic candidate acceptance, anti-downgrade and replacement decisions.

## Source trust, completeness, and recovery

Every ingestion source is explicitly classified as one of: structured-complete, structured-partial, DOM-fallback, manual-recovery, or unknown. The durable source record stores both the trust class and a completeness state of COMPLETE, PARTIAL, or UNKNOWN.

A structured source may be called structured-complete only when parser termination is proven, conversation mapping is closed, required referenced material is accounted for, the canonical candidate validates, and no unsupported material prevents a complete claim. Canonical validation alone does not make an output verified-complete; independent verification evidence is also required.

A renderer cannot upgrade PARTIAL or UNKNOWN acquisition into COMPLETE. A visually successful DOM capture cannot become archival authority merely because rendering succeeded.

DOM-fallback and manual-recovery are recovery inputs. They remain visibly PARTIAL even after canonical candidate validation and independent verification. Passing those checks only makes the recovery input eligible to enter the ordinary T018 deterministic acceptance path. T017 never directly promotes recovery input, bypasses the T006 transaction, or changes accepted state.

Unknown sources remain UNKNOWN and are not eligible for acceptance until they can be classified under a supported structured or recovery class.

Source trust/completeness plus evidence IDs and diagnostics are persisted in the canonical SQLite ingest_sources table. If a recovery candidate is later accepted by the ordinary deterministic path, the accepted revision continues to carry its source class/completeness rather than being relabeled as structured-complete.

## Path planning

General conversations live under \`General/<Conversation Title>/\`. Project conversations live under \`Projects/<Project Name>/Conversations/<Conversation Title>/\`. Project-level files use \`Project Attachments/\` and \`Project Sources/\`.

Filesystem-forbidden title characters become spaces, repeated whitespace collapses, leading/trailing whitespace is trimmed, trailing dots/spaces are removed, and Windows reserved or empty segments receive only a minimal deterministic safe fallback. Exact original names remain metadata.

Newly stored conversation attachment filenames keep the sanitized original file name. There is no product prefix and no provider ID in the name. Two distinct attachments of one conversation that would share a name are stored as \`name (2).ext\`, \`name (3).ext\`, and so on. A tool-generated image or file with no original name is stored as \`Generated image N.ext\` or \`Generated file N.ext\`. The provider ID, never the name, is the identity. Names already allocated, including the historical \`attachment_\` prefix, are not renamed and stay readable. Project-level attachment filenames keep the \`project_attachment_\` prefix. Project Source filenames are unchanged: section 43.8 does not settle them.

The path planner budgets all required descendants before committing a Project/conversation folder name, including current deterministic outputs, attachment filenames, retained revision history, rejected-candidate history, Project Sources, and collision suffix headroom. A path is invalid if only the core conversation file fits.

The same canonical identity at an established path is an update, not a collision. A true unrelated collision exposes an exact ten-second decision window. Safe manual choices and the timeout path are non-overwriting \`Version N\` derivatives that must still fit the path budget. If unanswered at expiry, use the smallest safe free \`Version N\`.

## Optional portable packaging

Normal archive operation writes and verifies the canonical filesystem tree directly. ZIP/package output is an explicit derived action and is off by default; it never becomes archive authority.

T010 streams archive entries through pinned \`@zip.js/zip.js\` with Zip64 capability and split-volume output rather than materializing the complete package in memory. The default maximum part size is 2 GiB. A package is stored under \`Packages/<package-id>/\`; whether it uses one part or many, \`package-manifest.json\` records the source archive generation, entry mapping, ordered parts, per-part byte sizes and streaming SHA-256 hashes, declared maximum part size, and local reassembly instructions using zip.js \`SplitDataReader\`.

A COMPLETE volume set verifies only when part numbers and manifest order are contiguous and unique and every required part exists with the declared byte size and SHA-256. Missing, changed, duplicated, reordered, or conflicting parts fail visibly. Interrupted packaging leaves only derived partial-package evidence and cannot change canonical archive files or SQLite accepted state.

## Filesystem capability

Full-directory archive operation is capability-gated. The archive root is a user-selected writable directory. A directory picker only makes the environment eligible; full-directory support is claimed only after create/write/close/readback/remove semantics qualify successfully.

All adapter paths are canonical archive-relative forward-slash paths. Absolute paths, backslashes, empty segments, dot segments, parent traversal, and NUL bytes are rejected before handle traversal.

Reads and writes are chunk-bounded. Cached directory handles and other browser-private state are convenience only and never archive authority.

Safe replacement stages new bytes before target mutation. If an accepted target exists, a verified \`.prev\` snapshot is created before destructive overwrite. Staged and recovery evidence remain until the caller completes independent verification/transaction closure. Promotion and recovery copies are read back and compared before success is reported.

## Ownership

Deterministic owner fields include canonical identity, relative paths, hashes, accepted revisions, completeness state, transactions, run/problem/collision state, verification, and semantic work cues.

Semantic owner fields include R0-R4 content and allocated semantic provenance bound to an exact accepted revision and source fingerprint.

Neither owner may silently overwrite the other owner's fields.

## Acceptance

Accepted state is an information lower bound. Unsafe candidates cannot silently destroy or regress already accepted information.

T018 deterministic candidate classes are: identical, strict continuation, safe enrichment, valid repair, stale/truncated, wrong identity, divergent, and uncertain.

Only strict continuation, safe enrichment, and valid repair are replacement-eligible classes. Identical is a deterministic skip and creates no accepted revision. Stale/truncated, wrong identity, divergent, and uncertain preserve the current accepted state.

Comparison uses canonical identity, Raw/Normalized hashes, source fingerprints, normalized message/block structure, accepted asset relationships, source trust/completeness, and explicit discovery/termination evidence. No LLM semantic judgment participates.

Timestamps and cursors may optimize discovery, but they are never sufficient proof of identity, equivalence, continuation, enrichment, repair, or safe replacement. A newer-looking timestamp cannot override deterministic evidence that accepted content is missing or changed.

Strict continuation requires all accepted message evidence to remain preserved while new message identities are added. Safe enrichment requires accepted normalized evidence to remain monotonic while deterministic metadata/content/assets are added. Valid repair requires known accepted evidence to remain preserved while objectively improving a partial/recovery/unknown gap without changing accepted known content.

Missing accepted messages/assets, structural count regression, or source trust/completeness downgrade is stale/truncated. Canonical identity mismatch is wrong identity. Changed accepted known content or conflicting accepted asset metadata is divergent. Incomplete discovery, failed canonical validation, an ineligible source, or a changed candidate without sufficient monotonic proof is uncertain.

Remote disappearance never means local deletion. The accepted local object remains intact unless a separate explicit product requirement and deterministic deletion contract is ever introduced.

A safe T018 result only authorizes the candidate to proceed into the ordinary T006 staged verification/promotion transaction. T018 itself does not mutate accepted state. T007 records the resulting accepted increment/repair, unchanged check, or rejected-candidate evidence after the appropriate path closes.

## Pagination progress and termination proof

T019 requires every paginated inventory/detail/source chain to carry explicit progress and termination evidence.

Each page observation records page number, bytes, items, newly discovered logical items, whether request/next cursors are present, and cumulative totals. Opaque cursor values are used only at runtime for chain/cycle detection; raw cursor persistence is not required.

A pagination chain is COMPLETE only after an explicit terminal cursor is observed. A changing cursor alone is never proof of progress or completion.

The chain becomes INCOMPLETE when any of the following occurs:

- a next cursor repeats a cursor already used as a page request, including opaque multi-page cycles;
- the request cursor does not match the prior page's expected next cursor;
- a non-terminal page discovers zero new logical items;
- page/cursor/count fields are malformed;
- the configured page bound is exhausted while another page is required;
- the configured byte bound is exhausted while another page is required, or a page exceeds it;
- the upstream ends without explicit terminal proof;
- pagination is aborted before terminal proof.

An empty terminal page is valid because explicit source exhaustion is positive termination evidence. An INCOMPLETE pagination proof cannot support T017 structured-complete status and cannot override T018 anti-downgrade protection.
`,

  "Archive System/SQLite and Index Contract.md": `# SQLite and Index Contract

Canonical index path: \`Index/Archive Index.sqlite\`.

SQLite stores identity, relative paths, hashes, state, relationships, accepted revision metadata, runs, verification, hierarchy, work cues, and revision-bound semantic projections.

Raw/Normalized JSON, Markdown, DOCX, attachments, Project Sources, and substantive conversation bytes remain external archive files. SQLite is not the only surviving copy of conversation content.

The deterministic portion of the index is rebuildable from accepted archive files and manifests. Revision-bound semantic history is never silently erased by a deterministic rebuild.

The executable schema is \`Archive System/sql/archive-index-schema.sql\`, schema version 2. It adds nullable starred, archived, and pinned state columns through a forward-only migration while preserving existing rows. The browser implementation runs the official pinned SQLite WASM engine inside a dedicated Worker, imports/exports SQLite bytes, and keeps the canonical database file external at \`Index/Archive Index.sqlite\`. OPFS/browser-private persistence is not archive authority.

The \`archive_hierarchy\` view exposes stable parent keys, canonical identities, relative paths, and deterministic sort keys. JSONL, TSV, and Markdown projections are read-only reproducible views and never independent editable authorities.

The same SQLite contract applies to browser and external-harness producers. T006 owns transaction promotion/integration and T052 owns cross-process writer locking.
`,

  "Archive System/R0-R4 Semantic Guide.md": `# R0-R4 Semantic Guide

The full governing knowledge methodology defines R0-R6. ChatGPT Backup Manager allocates revision-bound semantic projections R0-R4 only.

- R0: Semantic Identity Title.
- R1: Compressed Canonical Index.
- R2: Canonical Single-Sentence Essence.
- R3: Canonical Paragraph.
- R4: One-Page Mental Model.

The deterministic exporter never invents these semantic levels.

Every accepted conversation revision exposes a semantic work slot bound to that exact revision and source fingerprint. Deterministic rebuild exposes missing slots without inventing semantic content, while a newly accepted changed revision queues PENDING work. If the newest accepted revision has no current semantics but an earlier accepted revision does, the operator projection reports LAGGING and exposes semantic_lag_increments as the difference between current accepted revision and latest semantically derived accepted revision. Earlier semantics remain historically valid for their own revisions.

Work states persisted in the queue are MISSING, PENDING, CLAIMED, CURRENT, STALE, FAILED, and BLOCKED. LAGGING is a deterministic read projection over accepted revision state plus the latest accepted semantic row. Semantic failure never invalidates deterministic archive acceptance.
`,

  "Archive System/Derivation and Source Binding.md": `# Derivation and Source Binding

A semantic derivation is valid only for the accepted conversation revision and source fingerprint it explicitly names.

Required semantic provenance includes target conversation identity, accepted revision, source fingerprint, producer/origin, schema version, derivation state, and timestamps/provenance sufficient to prove what source was described.

A semantic write is rejected when:

- the target conversation/revision does not exist;
- the source fingerprint does not match;
- the semantic schema is unsupported;
- provenance is missing;
- deterministic fields are modified or even supplied in the semantic write envelope;
- the R0-R4 payload does not satisfy the semantic schema;
- post-write validation/readback fails.

Accepted semantic writes create a monotonically increasing semantic revision for that accepted conversation revision. A write targeting the current accepted revision becomes CURRENT only after source-binding and post-write readback succeed. Earlier semantic revisions and semantics for older accepted revisions remain retrievable as STALE historical projections. FAILED/BLOCKED queue state is durable but never downgrades the deterministic accepted archive.

A newer accepted revision does not retroactively make older semantics false. It makes them historical and may create semantic lag.
`,

  "Archive System/Harness Read Write Protocol.md": `# Harness Read Write Protocol

A fresh harness starts from the archive root only. Prior chat context, browser-private state, and producer-specific hidden metadata are not required.

The language-neutral machine entrypoint is \`Archive System/external-harness-protocol.json\`. Its schema is \`Archive System/schemas/external-harness-protocol.schema.json\`.

## Bootstrap protocol

1. Parse \`archive-contract.json\` and refuse mutation when its version is unsupported.
2. Parse \`archive-schema.json\` and the executable SQLite schema.
3. Parse \`external-harness-protocol.json\` and verify every declared required artifact exists.
4. Parse \`source-register.json\` and \`source-lineage.json\`.
5. Open \`Index/Archive Index.sqlite\` and validate schema/contract state before write work.
6. Read archive write-coordination state before any deterministic or semantic mutation that the protocol marks as requiring it.
7. Resolve canonical identities, paths, accepted revisions, hashes, semantic work state, and ownership from ordinary archive files plus SQLite.

Unsupported contract, schema, or harness-protocol versions fail closed for mutation. Read-only inspection may continue only when it can be performed safely without guessing semantics.

## Producer-neutral operations

The protocol declares validate-archive, render-deterministic, plan-path, resolve-collision, update-index, update-integrity, write-semantic, and verify-output operations. Every operation declares its owner, required artifacts/contract sections, whether it requires writer coordination/base compare-and-swap, and whether it may mutate deterministic or semantic state.

Pure planning and read-only validation do not establish accepted state. Deterministic mutation uses the ordinary archive transaction. Semantic mutation uses only the guarded semantic envelope.

## Deterministic producer protocol

A harness acting as a deterministic producer is an equal contract-conforming participant, not a foreign import format.

Before accepted mutation it must:

1. verify supported contract/schema/protocol versions;
2. establish the applicable write coordination;
3. read the canonical SQLite base hash and current accepted Raw hash when present;
4. stage candidate files outside accepted paths;
5. apply deterministic comparison, path/collision, rendering, integrity, index and independent-verification rules;
6. progress the ordinary conversation transaction through PREPARED, STAGED, VERIFIED, INDEX_STAGED, PROMOTING and COMMITTED;
7. re-read base index/Raw state immediately before promotion and abort/reconcile on drift;
8. write ordinary transaction, verification, change-ledger and semantic-work-cue evidence;
9. leave the same ordinary accepted paths and SQLite rows that the browser producer would leave.

The browser later recognizes a harness-produced accepted state through the ordinary schema and paths. The browser recognizes this ordinary accepted state without a foreign-record namespace, special import branch, or producer-specific authority.

T052 supplies the concrete cross-tab/process lease implementation. Until that task is complete, no release claim may imply that concurrent browser/harness writers are fully coordinated merely because this protocol is present.

## Semantic write protocol

1. Resolve the exact conversation identity and accepted revision.
2. Verify the source fingerprint and accepted Raw binding from deterministic state.
3. Claim or otherwise follow the semantic work-state protocol.
4. Validate the semantic envelope against \`semantic-write.schema.json\`.
5. Write only R0-R4 and allocated semantic provenance fields.
6. Never supply or mutate deterministic identity, path, hash, revision, completeness, verification, run, transaction, collision, or semantic-work-cue fields.
7. Persist producer plus methodology/source/model provenance.
8. Re-read after write and verify the stored revision, fingerprint, Raw hash binding, semantic revision and state.

## Independent interoperability qualification

T013 qualification uses a harness implementation that does not call production archive-writer, path-planner, collision-resolver, transaction-writer, or semantic-writer code. The independent harness consumes only generated archive-root contracts/schemas plus the portable SQLite format, writes ordinary contract-conforming synthetic accepted state, and then the Backup Manager read/validation paths must recognize that state without a special foreign path.

Producer identity is provenance only. Contract conformance, source binding, transaction completion, and independent verification determine accepted authority.
`,

  "Archive System/Incremental Safety and Revision Contract.md": `# Incremental Safety and Revision Contract

The accepted revision is an information lower bound.

## Candidate classes

- identical: no material accepted-state change;
- strict continuation: all accepted content retained unchanged plus later appended source content;
- safe enrichment: accepted semantic content retained while missing additive metadata/assets/references/source fields are filled;
- valid repair: demonstrable prior deterministic defect corrected with repair evidence and no unauthorized semantic replacement;
- stale/truncated: older, incomplete, or structurally regressive;
- wrong identity: canonical object identity mismatch;
- divergent: accepted nonvolatile content changed without valid-repair evidence;
- uncertain: deterministic evidence cannot prove safety.

Only identical, strict continuation, safe enrichment, and valid repair are safe. Identical does not create a changed accepted revision.

## Revision and outcome ledger

SQLite keeps observation and acceptance accounting separate. \`sync_check_count\` advances for each qualifying check. \`accepted_revision_number\` advances only when a changed candidate is accepted. \`increment_count\` advances only with an accepted changed revision, including an accepted valid repair; \`repair_count\` additionally marks accepted repairs; and \`rejected_candidate_count\` advances only for non-promoted unsafe candidates. An unchanged check never increments accepted revision or increment counters.

Every accepted changed revision retains previous/current Raw hashes, previous/current structural counts, timestamps, run identity, deterministic classification, acceptance/repair reason, completeness state, and post-event metrics. Accepted evidence is tied to a COMMITTED conversation transaction and \`change_ledger\` row. Rejected candidates retain accepted/candidate hashes and structural counts, run identity, classification, rejection reason, completeness state, timestamp, and post-event metrics in durable rejected-candidate evidence. These records remain reconstructable after normal SQLite export/reload.

## Revision retention

Each conversation keeps the current accepted Raw JSON at the conversation root and up to two immediately prior accepted complete Raw revisions under \`Revisions/Revision <NNNN>/Raw Conversation.json\`. A matching \`revision-manifest.json\` preserves revision/hash/path retention evidence. Rejected/suspicious candidates remain under \`Revisions/Rejected Candidates/\` and never count toward the three-accepted-Raw window.

Before destructive promotion of a changed accepted candidate, T008 copies and verifies the prior accepted root Raw into its deterministic revision folder. If promotion is interrupted, that snapshot is left in place even when it creates extra safe history. A rollback never prunes accepted Raw history.

After COMMITTED, T008 may clean transaction \`.prev\` replacement evidence only after the retained prior Raw has been verified. Raw pruning is a separate finalization step. The oldest accepted Raw is eligible only after the newest accepted revision, all current derivatives, SQLite/index state, independent verification, completion/commit evidence, and a committed semantic-work cue are proven closed. Revision 4 therefore prunes Raw revision 1 only after closure; revision 5 prunes Raw revision 2 after closure. Aged-out \`revision-manifest.json\` and canonical SQLite revision-ledger metadata remain after Raw bytes are pruned.

Attachments do not use conversation-style revision chains. Stable provider attachment/file ID is the preferred immutable logical identity. Same filename with different provider IDs remains distinct. The same provider ID may be reused across accepted conversation revisions without re-downloading when accepted bytes are still present. Missing later retrieval never deletes previously accepted bytes. Same-ID hash/byte drift is an integrity anomaly and cannot overwrite the accepted object or become an ordinary attachment revision. When provider ID is unavailable, fallback identity is source-context-bound and includes conversation/source occurrence, normalized original filename, MIME type, byte size, and content SHA-256; transient/signed URLs and credentials are excluded. Physical byte deduplication is optional: distinct logical assets may resolve to one SHA-256-keyed object under \`Asset Store/SHA-256/\`, while logical identity, original name, provenance, media metadata, and conversation/revision relationships remain in SQLite.

Every accepted Raw change fully regenerates current deterministic derivatives instead of incrementally patching them.
`,

  "Archive System/Verification Recovery and Collision Guide.md": `# Verification Recovery and Collision Guide

## Verification

Producer success is not verified completion. Independent verification reopens source and generated outputs, checks required artifacts, compares counts, samples opening/middle/trailing regions as applicable, checks source completeness, and records PASS/WARN/FAIL.

A renderer cannot upgrade PARTIAL or UNKNOWN acquisition into verified complete.

## Recovery

Interruption before promotion leaves the prior accepted state authoritative or a deterministic recovery state. Each conversation is an independent commit unit; a later object failure cannot roll back an earlier committed conversation.

Persistent problems, including HTTP 500 history, remain visible after later recovery.

## Durable problem registry

T020 stores persistent problem state in the canonical SQLite problems table. One deterministic conversation/category problem identity accumulates cross-run history instead of replacing prior observations.

For conversation HTTP 5xx problems the durable detail retains conversation ID and title, General/Project context, Project identity/name when known, first/last occurrence, per-occurrence attempt number, affected run IDs, HTTP status/error/retry evidence, current archive path, recovery provenance, and append-only recovery history. The row may link to canonical run/conversation foreign keys when those rows exist, but source IDs remain in durable detail so a problem can be recorded before the conversation is accepted or after a linked run row is removed.

Recovery changes the current problem state to RECOVERED and disables retry eligibility, but it does not erase prior HTTP 5xx occurrences or change their first/last occurrence timestamps. A later failure reopens current state while preserving prior recovery events.

The observed official-mobile-app message-recovery behavior is recorded only as an empirical hypothesis. It is not protocol authority, does not authorize mobile spoofing, does not authorize private-protocol emulation, and cannot upgrade source completeness.

T056 provides filesystem-level \`.next\` staging and \`.prev\` recovery primitives. The prior accepted snapshot is verified before target overwrite. T006 retains replacement evidence through commit. T008 first materializes and verifies the prior accepted Raw under \`Revisions/Revision <NNNN>/\`, then after COMMITTED safely removes obsolete replacement \`.prev\` evidence. If retention or cleanup is interrupted, extra safe history is preferred over premature deletion. Promotion and recovery copies remain independently verified before success is reported.

T006 implements one independent transaction per conversation under \`_transactions/<commit-id>/\`. The durable states are PREPARED, STAGED, VERIFIED, INDEX_STAGED, PROMOTING, COMMITTED, ABORTED, and RECOVERY_REQUIRED.

Writer coordination and the accepted revision/Raw/index base must be positively observed before PREPARED is persisted. The six required current deterministic artifacts must then be staged before verification closure, the SQLite image must be staged before PROMOTING, writer coordination/base observation must be revalidated immediately before promotion, and commit evidence is durable before COMMITTED.

If interruption happens before PROMOTING, staged candidate evidence can be discarded without changing accepted state. If interruption happens during PROMOTING, deterministic recovery either proves every current artifact and SQLite target equals staged evidence and finishes COMMITTED, or restores the prior accepted state from retained recovery evidence. A later conversation/object failure cannot roll back, invalidate, or delete an earlier COMMITTED conversation.

T052 owns the concrete cross-tab/process lock/lease implementation behind T006's injected coordination guards.

## Collisions

A path occupied by the same canonical identity is an update, not a collision.

A true unrelated collision opens the frozen ten-second decision window. Present safe non-overwriting \`Version N\` choices. A manual choice is accepted only while the window is open and only if the path is still free. If unanswered at expiry, allocate the smallest safe free \`Version N\` path using current occupancy. The resolver never overwrites the unrelated object and fails closed when no safe suffix fits.\n\nEvery resolution emits a persistence-ready record containing requested path, resulting path, incoming/occupying identities, Version N, manual/timeout source, window timestamps, and the non-overwrite invariant. T011/T028 persist, index, and log that record. Final Results reports collision count, manually resolved count, automatically versioned count, and exact resulting paths.

## Locking

Cross-tab/process protection ultimately uses the planned archive-visible lease plus accepted-base-hash compare-and-swap semantics. T052 implements the executable lock mechanism.
`,

  "Archive System/Source Methodologies.md": `# Source Methodologies

This private archive bundles product-local adaptations of three governing knowledge methodologies so a fresh harness can understand the semantic contract without access to the user's private Knowledge Base:

1. Canonical Semantic Document Authoring - Work Philosophy & Standard.
2. Master File Table for AI-Readable Knowledge Bases methodology.
3. Master File Table Operating Contract.

The exact source identities/revisions and bundled paths are recorded in \`source-register.json\`.

These are product-local adaptations, not a claim that the private upstream documents are public or redistributable.

External implementation/research references are also source-registered. A research reference is not permission to copy code. Pin and verify license/provenance before direct reuse.
`,

  "Archive System/Source Register.md": `# Source Register

The machine-readable source register is \`Archive System/source-register.json\`.

Every entry records:

- source title;
- stable identity;
- source revision/fingerprint when applicable;
- original locator;
- bundled/local path when present;
- license/authority status;
- product-version relationship;
- disposition;
- whether an exact pin is required before reuse.

Bundled methodology adaptations are revision-bound to the private governing sources listed in the register.

Selected implementation references are version-bound to the exact npm dependency baseline where applicable. Other research references remain non-authoritative until explicitly adopted.
`,
} as const;

export const HUMAN_DOCUMENTS = sanitizePublicHumanDocuments(
  HUMAN_DOCUMENTS_SOURCE,
);

