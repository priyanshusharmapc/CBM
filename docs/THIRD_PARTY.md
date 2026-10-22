# Third-party inventory

This inventory is for maintainers of ChatGPT Backup Manager. Versions are
locked by package-lock.json. Hosting, licensing, and public-distribution
requirements are outside this release definition; this file records where
each dependency is used and whether its shipped representation is an
intentionally inlined minified asset.

| Package | Version | Purpose | Product/test module(s) | Inlined minified asset |
|---|---:|---|---|---|
| @sqlite.org/sqlite-wasm | 3.53.4-build2 | SQLite runtime and WASM-backed Archive Index worker | src/index/sqlite-worker-entry.ts; src/index/sqlite-runtime.ts | No; SQLite WASM is a binary asset |
| @zip.js/zip.js | 2.23.0 | Independent DOCX/ZIP package reading and archive packaging | src/verify/docx-package-verifier.ts; src/render/archive-packaging.ts | No |
| docx | 9.8.1 | Direct structural WordprocessingML/DOCX generation | src/render/structural-docx.ts | No |
| docx-preview | 0.4.1 | Independent DOCX browser rendering/readability check | src/verify/docx-package-verifier.ts; tests/visual/readability.ts | No |
| dompurify | 3.4.16 | Sanitization for optional derived reader/share output | src/render/offline-reader.ts; src/application/optional-derived-production.ts | Yes: dist/purify.min.js is intentionally inlined |
| katex | 0.19.0 | Local math rendering for optional derived reader/share output | src/render/offline-reader.ts; src/application/optional-derived-production.ts | Yes: dist/katex.min.js and katex CSS are intentionally inlined; fonts are binary assets |
| mammoth | 1.13.0 | Independent semantic DOCX extraction | src/verify/docx-package-verifier.ts; scripts/t049-cross-reader.mjs | No |
| mdast-util-from-markdown | 2.0.3 | Markdown AST parsing for DOCX and source verification | src/render/docx-markdown.ts; src/verify/core-source-output-verifier.ts | No |
| mdast-util-gfm | 3.1.0 | GFM AST extensions | src/render/docx-markdown.ts; src/verify/core-source-output-verifier.ts | No |
| micromark | 4.0.3 | Markdown/GFM parsing and offline-reader rendering | src/render/docx-markdown.ts; src/render/offline-reader.ts; src/verify/core-source-output-verifier.ts | No |
| micromark-extension-gfm | 3.0.0 | GFM syntax extensions | src/render/docx-markdown.ts; src/render/offline-reader.ts; tests/fixtures/round9 | No |
| remark-gfm | 4.0.1 | Independent GFM parsing in verifier paths | src/verify/markdown-fidelity-verifier.ts; src/verify/docx-package-verifier.ts | No |
| remark-parse | 11.0.0 | Independent Markdown parser | src/verify/markdown-fidelity-verifier.ts; src/verify/docx-package-verifier.ts | No |
| unified | 11.0.5 | Parser pipeline composition for verifier paths | src/verify/markdown-fidelity-verifier.ts; src/verify/docx-package-verifier.ts | No |
| pako | 1.0.11 | Transitive compression dependency retained by the ZIP stack; no direct product import | package-lock.json dependency graph | No |
| jszip | 3.10.2 | Test/fixture ZIP construction; not a production archive-authority dependency | tests/fixtures/round9; tests/unit/round9 | No; dev/test-only |

The independent ZIP/verifier paths intentionally retain separate libraries:
the DOCX verifier must not be implemented solely by the DOCX producer. The
producer and verifier dependencies are therefore not collapsed as accidental
duplicates.

Build-only and test-runner dependencies such as esbuild, TypeScript, Vitest,
Playwright, and fast-check are not shipped as product runtime libraries; they
remain pinned in package-lock.json for reproducible qualification.
