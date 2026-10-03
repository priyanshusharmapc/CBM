# Security Policy

## Project status

The project is pre-implementation and private.

No production release is currently supported.

## Sensitive data model

The future product may handle:

- private ChatGPT conversation text;
- attachments and Project Sources;
- timestamps and metadata;
- local filesystem paths;
- exported archives;
- provider identifiers;
- diagnostic logs.

Treat all archive content as sensitive by default.

## Repository rules

Never commit:

- passwords;
- access tokens;
- cookies;
- OAuth credentials;
- signed or temporary download URLs;
- personal ChatGPT exports;
- real conversation archives;
- unredacted private logs;
- local user-profile paths containing personal information.

Use synthetic fixtures only unless a narrowly scoped sanitized fixture has been explicitly approved.

## Product security principles

The implementation must preserve:

- local-first durable archive authority;
- explicit path traversal protection;
- output sanitization;
- secret/redaction scanning;
- archive hash/integrity verification;
- separation between deterministic acceptance and AI semantics;
- sanitized troubleshooting bundles;
- no silent network dependency for archive-critical behavior.

## Live acquisition

No live automated/programmatic ChatGPT extraction may be enabled merely because a mechanism is technically possible.

The exact service surface must have a documented permitted basis under the applicable agreement or explicit authorization.

Do not bypass rate limits, authentication, protective measures or platform restrictions.

## Reporting a vulnerability

Because this repository is private, report vulnerabilities directly to the repository owner or another authorized private channel.

Do not include sensitive user data in an issue body.

If an issue is used, include only the minimum sanitized reproduction information required to route the report.

## Response expectations

Security fixes should prioritize:

1. preventing further exposure or corruption;
2. preserving forensic evidence safely;
3. restoring deterministic archive integrity;
4. adding a regression test;
5. documenting the root cause and affected requirements.
