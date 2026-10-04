# Security Model

## Trust assumptions

The future product processes sensitive local archive data and potentially provider-supplied structured content.

Assume:

- source content may be malformed;
- filenames may be hostile;
- HTML/Markdown content may contain active payloads;
- signed URLs may expose temporary credentials;
- logs may accidentally capture sensitive identifiers;
- crashes may occur mid-write.

## Core controls

### Filesystem
- sanitize and bound paths;
- reject traversal;
- operate under a user-selected archive root;
- stage before accepted promotion;
- verify hashes after write;
- preserve prior recoverable state.

### Content
- sanitize source-derived HTML;
- no remote scripts/fonts required by Offline Reader;
- Offline Reader HTML is sanitized with bundled DOMPurify and is not archive authority;
- Redacted Share Copy redaction is heuristic and does not authorize sharing;
- do not execute archive content;
- preserve unknown content without guessing semantics.

### Secrets
- redact tokens/cookies/signed URL query data;
- avoid logging full private paths;
- keep support bundles content-free by default;
- scan troubleshooting packages before marking safe-to-share.

### Concurrency
- same-origin browser coordination;
- archive-visible lease;
- optimistic base-hash compare-and-swap;
- no stale producer may silently clobber newer accepted state.

### AI boundary
LLMs may derive semantic projections but cannot decide deterministic archive acceptance/replacement safety.

### Provider boundary
No authentication/rate-limit/protective-measure bypass.

A technical acquisition path is not permission.

## Security verification

Future tests should cover:

- path traversal;
- sanitization;
- secret-pattern redaction;
- signed URL stripping;
- support-bundle privacy;
- asset identity anomalies;
- concurrent writer races;
- corrupted SQLite/output packages;
- crash recovery.
