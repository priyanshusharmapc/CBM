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
│   ├── workflows/
│   │   └── ci.yml
│   └── ISSUE_TEMPLATE/
├── .node-version
├── .nvmrc
├── package.json
├── package-lock.json
├── tsconfig.json
├── vitest.config.ts
├── esbuild.config.mjs
├── scripts/
├── src/
│   ├── bootstrap/
│   ├── domain/
│   │   └── identity.ts
│   ├── interop/
│   │   └── archive-system/
│   ├── shared/
│   └── README.md
├── tests/
│   ├── unit/
│   ├── contract/
│   └── README.md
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

## Implementation layout

T001 initialized the source/build/test baseline. T002 added `src/interop/archive-system/` and `tests/contract/` for the self-describing Archive System contract. T003 added `src/domain/identity.ts` plus identity unit/contract tests. Additional planned module directories are created only when their owning tasks begin.

Current source still performs no provider acquisition, network request, archive filesystem write, SQLite mutation, or UI mutation.

## Generated artifacts

Generated build/release output must not become hand-edited source authority.

`dist/` remains ignored until release tooling intentionally publishes an artifact through a governed release flow.
