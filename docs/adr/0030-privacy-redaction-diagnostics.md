# ADR-0030: Privacy redaction and sanitized diagnostics

Status: Accepted

## Context

T029 implements REQ-LOG-008, REQ-SEC-001, REQ-SEC-003, and REQ-SEC-005 on top of the T028 forensic logging core and T027 settings/runtime baseline.

Forensic evidence must remain useful enough to diagnose failures without turning the log into a second copy of private conversation content or credentials. Support bundles need an even stricter boundary because they are explicitly intended to be moved outside the archive for troubleshooting. Share-copy redaction must never be confused with canonical mutation or automatic authorization to disclose data.

## Decision

### Mandatory pre-persistence privacy transform

The canonical T028 forensic logger always applies T029 privacy sanitization immediately before persistence.

If a caller supplies an additional payload transform, that transform runs first and the mandatory privacy sanitizer runs last. A caller therefore cannot bypass privacy merely by supplying a custom transform that reintroduces a token or body.

The privacy layer redacts or removes:

- Authorization and proxy-authorization credentials;
- bearer/API/access/refresh/session/JWT secrets;
- cookies and set-cookie values;
- provider/API keys and equivalent credential-shaped values;
- signed URL userinfo and credential query values;
- AWS X-Amz credential/signature/security-token values and equivalent signed URL fields.

### Routine body duplication

Diagnostic fields classified as request/response/conversation/message/raw bodies are not copied into forensic payloads.

They are replaced with a deterministic structural summary containing:

- a redacted marker;
- original byte size;
- SHA-256 of the body representation.

This preserves useful size/correlation evidence without duplicating the private body.

### Sanitized Compatibility/Troubleshooting Bundle

The default support bundle is content-free.

It may contain:

- product, Archive Contract, archive schema, and semantic schema versions;
- coarse browser family, browser major version, and platform family;
- coarse userscript-manager family and major version;
- boolean capability observations;
- sanitized endpoint shapes;
- status/error class metrics;
- pagination, verification, logger and aggregate-count diagnostics;
- keyed pseudonymous correlation tokens.

It excludes:

- conversation bodies;
- titles;
- filenames;
- raw account/workspace/conversation/project identifiers;
- profile email;
- tokens, cookies, signed URL credential values, and equivalent credentials;
- raw private response bodies;
- full filesystem paths;
- the full high-entropy user-agent string.

Arbitrary diagnostic payloads are passed through a stricter privacy profile before inclusion. Body fields become content summaries; title/filename/full-path/profile-email/raw-ID fields are omitted; credentials are redacted.

### Pseudonymous correlation

Raw identifiers are converted to keyed SHA-256 pseudonyms.

The pseudonym key is supplied locally to the bundle generator, must be at least 16 characters, and is never emitted in the bundle. The same scope/raw-ID pair under one key produces the same pseudonym for local correlation; different IDs or a different key produce different pseudonyms.

Unknown public hosts are similarly pseudonymized. OpenAI/ChatGPT public hosts may remain literal. Local/private hosts collapse to a non-identifying private-host class.

### Endpoint shapes

Endpoint diagnostics contain only:

- HTTP method;
- sanitized host classification;
- static path shape with unknown/dynamic segments replaced by placeholders;
- query parameter names only;
- status and error classes.

Query parameter values are never included.

### Environment coarsening

The bundle derives only browser family, browser major version, platform family, userscript-manager family, and userscript-manager major version. The raw user-agent string and full userscript-manager version are not emitted.

### Share-copy redaction

A share copy is derived output only.

The share-copy API records:

- source SHA-256;
- derived redacted SHA-256;
- redaction findings;
- reviewRequired = true;
- automaticShareAllowed = false;
- canonicalMutationAllowed = false.

Creating a share copy cannot modify canonical archive artifacts. Redaction is an aid to review, not a substitute for human review.

### Persistence and authority

T029 creates no second privacy database and no new canonical archive authority.

The forensic log stores only the already-sanitized payload. Troubleshooting bundles and share copies are derived outputs. Canonical Raw, Normalized, Markdown, DOCX, assets, revisions, SQLite accepted state, and integrity evidence are not rewritten by T029.

## Consequences

- required forensic logging can remain enabled without persisting routine secret/body duplication;
- later UI/export work has one content-free support-bundle API;
- support diagnostics retain useful coarse compatibility and failure information;
- pseudonymous correlation remains possible without raw IDs;
- custom forensic payload transforms cannot bypass the final privacy scrub;
- share-copy output is reviewable and non-authoritative;
- privacy behavior is independently testable with synthetic secret fixtures.

## Boundaries

T029 does not:

- authorize sharing merely because redaction ran;
- claim generic redaction can prove all sensitive information is removed;
- mutate canonical artifacts;
- introduce network/provider acquisition;
- enable live automated/programmatic ChatGPT acquisition;
- implement T030 completion reports.

## Validation

Qualification proves:

- secret-pattern fixtures remove Authorization, bearer, API/session/JWT/cookie credentials;
- signed URL fixtures remove credential values including AWS X-Amz fields;
- routine body fields persist only size/hash summaries;
- T028 persists sanitized payload bytes by default;
- a custom T028 transform cannot bypass the final privacy layer;
- the default troubleshooting bundle excludes synthetic bodies, titles, filenames, raw IDs, emails, full paths, raw user-agent text and credentials;
- endpoint query values never appear in support bundles;
- raw IDs correlate only through keyed pseudonyms;
- pseudonym keys are never emitted;
- share-copy generation leaves source text unchanged and remains review-required/non-canonical;
- Archive System machine and human contracts publish the same T029 boundary.
