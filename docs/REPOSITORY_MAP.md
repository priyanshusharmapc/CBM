# Repository Map

## Current tracked structure

```text
.
├── README.md
├── AGENTS.md
├── STATUS.md
├── ROADMAP.md
├── CONTRIBUTING.md
├── GOVERNANCE.md
├── SECURITY.md
├── SUPPORT.md
├── CODE_OF_CONDUCT.md
├── LICENSE.md
├── CHANGELOG.md
├── .editorconfig
├── .gitattributes
├── .gitignore
├── .github/
│   ├── CODEOWNERS
│   ├── REPOSITORY_METADATA.md
│   ├── copilot-instructions.md
│   ├── pull_request_template.md
│   └── ISSUE_TEMPLATE/
└── docs/
    ├── README.md
    ├── ARCHITECTURE.md
    ├── DEVELOPMENT_LIFECYCLE.md
    ├── DRIVE_GITHUB_AUTHORITY.md
    ├── REPOSITORY_MAP.md
    ├── TESTING_STRATEGY.md
    ├── SECURITY_MODEL.md
    ├── RELEASE_PROCESS.md
    ├── REQUIREMENT_TRACEABILITY.md
    ├── AI_OPERATIONS.md
    ├── IMPLEMENTATION_READINESS.md
    └── adr/
```

## Planned source layout

Only after Checklist -> Tasks -> Analyze authorizes implementation:

```text
package.json
package-lock.json
tsconfig.json
esbuild.config.mjs
src/
tests/
scripts/
vendor/
dist/
```

See `README.md` for the planned module breakdown.

## Generated artifacts

Generated build/release output must not become hand-edited source authority.

`dist/` remains ignored until release tooling intentionally publishes an artifact through a governed release flow.
