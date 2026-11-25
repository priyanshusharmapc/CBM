import type { ArchiveSourceRegisterEntry } from "./model.js";

export const SOURCE_REGISTER_ENTRIES = [
  {
    id: "kb:canonical-semantic-document-authoring",
    title: "Canonical Semantic Document Authoring - Work Philosophy & Standard",
    kind: "internal-methodology",
    stableIdentity: "gdrive:1VlPvhtKTPxeZ5bX2DChHG3deLk9ReNZwoQBKAmDwoR8",
    sourceRevision:
      "AHj4eMTyR91oqv3atZON3GFHTjl6Y5fOgCjUA2baRXxzaAOPQ2bdsOjpp5k9Gc78QC-sK6tzWSNRJcogEZYLhOG3hwMbGsk4Xygk2La8fgY",
    sourceFingerprint: {
      scheme: "google-drive-revision",
      value:
        "AHj4eMTyR91oqv3atZON3GFHTjl6Y5fOgCjUA2baRXxzaAOPQ2bdsOjpp5k9Gc78QC-sK6tzWSNRJcogEZYLhOG3hwMbGsk4Xygk2La8fgY",
    },
    originalLocator:
      "https://docs.google.com/document/d/1VlPvhtKTPxeZ5bX2DChHG3deLk9ReNZwoQBKAmDwoR8/edit",
    bundledLocalPath:
      "Archive System/methodology/canonical-semantic-document-authoring.md",
    licenseAuthority:
      "Internal user-governed methodology source; private product-local adaptation.",
    productVersionRelation: "Archive Contract 1.0.0 methodology baseline",
    disposition: "bundled-adaptation",
    pinRequiredBeforeReuse: false,
  },
  {
    id: "kb:mft-methodology",
    title:
      "Master File Table for AI-Readable Knowledge Bases - How Physical Inventory and Semantic Resolution Make Large Knowledge Bases Searchable, Current, and Governable",
    kind: "internal-methodology",
    stableIdentity: "gdrive:1gwDUfmFMxSL4FUfxBeDP36MMQk36F-cc2i9m5e4PfzY",
    sourceRevision:
      "ANLCKQkgO2rxE0eH_CkxazlWaIILMZuQgZ0wbc5hQ37UnSP_bdzrH1jPmDRrUzgJWHdBBBSiCqVOLMHUUR7kpv28NWq0hB4MNZXeVJFgVDc",
    sourceFingerprint: {
      scheme: "google-drive-revision",
      value:
        "ANLCKQkgO2rxE0eH_CkxazlWaIILMZuQgZ0wbc5hQ37UnSP_bdzrH1jPmDRrUzgJWHdBBBSiCqVOLMHUUR7kpv28NWq0hB4MNZXeVJFgVDc",
    },
    originalLocator:
      "https://docs.google.com/document/d/1gwDUfmFMxSL4FUfxBeDP36MMQk36F-cc2i9m5e4PfzY/edit",
    bundledLocalPath:
      "Archive System/methodology/master-file-table-methodology.md",
    licenseAuthority:
      "Internal user-governed methodology source; private product-local adaptation.",
    productVersionRelation: "Archive Contract 1.0.0 methodology baseline",
    disposition: "bundled-adaptation",
    pinRequiredBeforeReuse: false,
  },
  {
    id: "kb:mft-operating-contract",
    title: "03 - Master File Table Operating Contract",
    kind: "internal-methodology",
    stableIdentity: "gdrive:11VUFvXOreYXaHUyTSneIIpvPP3X9fYg0NfWM5EuLlfE",
    sourceRevision:
      "ANLCKQmte7iIhGbHgUPhgzM5qXr2mUQLpp1wVNIIpXRqe8eZNzymkg1E0zquietK2HqwvfIyL_8oxIEMdY7GrEVYtVOhlnl1d6xp_UcYTRk",
    sourceFingerprint: {
      scheme: "google-drive-revision",
      value:
        "ANLCKQmte7iIhGbHgUPhgzM5qXr2mUQLpp1wVNIIpXRqe8eZNzymkg1E0zquietK2HqwvfIyL_8oxIEMdY7GrEVYtVOhlnl1d6xp_UcYTRk",
    },
    originalLocator:
      "https://docs.google.com/document/d/11VUFvXOreYXaHUyTSneIIpvPP3X9fYg0NfWM5EuLlfE/edit",
    bundledLocalPath:
      "Archive System/methodology/master-file-table-operating-contract.md",
    licenseAuthority:
      "Internal user-governed methodology source; private product-local adaptation.",
    productVersionRelation: "Archive Contract 1.0.0 methodology baseline",
    disposition: "bundled-adaptation",
    pinRequiredBeforeReuse: false,
  },
  {
    id: "github:github/spec-kit",
    title: "GitHub Spec Kit",
    kind: "external-methodology",
    stableIdentity: "github:github/spec-kit",
    sourceRevision: null,
    sourceFingerprint: {
      scheme: "locator",
      value: "https://github.com/github/spec-kit",
    },
    originalLocator: "https://github.com/github/spec-kit",
    bundledLocalPath: null,
    licenseAuthority:
      "External methodology reference; verify upstream license and pin a revision before direct reuse.",
    productVersionRelation: "Development lifecycle methodology reference",
    disposition: "methodology-reference",
    pinRequiredBeforeReuse: true,
  },
  {
    id: "npm:docx",
    title: "dolanmiu/docx",
    kind: "implementation-reference",
    stableIdentity: "github:dolanmiu/docx",
    sourceRevision: "npm:docx@9.8.1",
    sourceFingerprint: { scheme: "npm-version", value: "docx@9.8.1" },
    originalLocator: "https://github.com/dolanmiu/docx",
    bundledLocalPath: null,
    licenseAuthority: "Governed by pinned package and upstream repository license.",
    productVersionRelation: "T033 direct structural OOXML generator, npm docx@9.8.1, MIT",
    disposition: "implementation-reference",
    pinRequiredBeforeReuse: false,
  },
  {
    id: "npm:docx-preview",
    title: "docx-preview / docxjs",
    kind: "implementation-reference",
    stableIdentity: "github:VolodymyrBaydalka/docxjs",
    sourceRevision: "npm:docx-preview@0.4.1",
    sourceFingerprint: {
      scheme: "npm-version",
      value: "docx-preview@0.4.1",
    },
    originalLocator: "https://github.com/VolodymyrBaydalka/docxjs",
    bundledLocalPath: null,
    licenseAuthority: "Governed by pinned package and upstream repository license.",
    productVersionRelation: "Planned independent rendered DOCX verifier",
    disposition: "implementation-reference",
    pinRequiredBeforeReuse: false,
  },
  {
    id: "npm:mammoth",
    title: "Mammoth",
    kind: "implementation-reference",
    stableIdentity: "github:mwilliamson/mammoth.js",
    sourceRevision: "npm:mammoth@1.13.0",
    sourceFingerprint: {
      scheme: "npm-version",
      value: "mammoth@1.13.0",
    },
    originalLocator: "https://github.com/mwilliamson/mammoth.js",
    bundledLocalPath: null,
    licenseAuthority: "Governed by pinned package and upstream repository license.",
    productVersionRelation: "Planned independent semantic DOCX verifier",
    disposition: "implementation-reference",
    pinRequiredBeforeReuse: false,
  },
  {
    id: "npm:unified-remark",
    title: "unified / remark parser stack",
    kind: "implementation-reference",
    stableIdentity: "github:remarkjs/remark",
    sourceRevision: "npm:unified@11.0.5;remark-parse@11.0.0;remark-gfm@4.0.1",
    sourceFingerprint: {
      scheme: "npm-version",
      value: "unified@11.0.5|remark-parse@11.0.0|remark-gfm@4.0.1",
    },
    originalLocator: "https://github.com/remarkjs/remark",
    bundledLocalPath: null,
    licenseAuthority: "Governed by pinned packages and upstream repository licenses.",
    productVersionRelation: "Planned independent Markdown parser/verifier",
    disposition: "implementation-reference",
    pinRequiredBeforeReuse: false,
  },
  {
    id: "npm:zip-js",
    title: "zip.js",
    kind: "implementation-reference",
    stableIdentity: "github:gildas-lormeau/zip.js",
    sourceRevision: "npm:@zip.js/zip.js@2.23.0",
    sourceFingerprint: {
      scheme: "npm-version",
      value: "@zip.js/zip.js@2.23.0",
    },
    originalLocator: "https://github.com/gildas-lormeau/zip.js",
    bundledLocalPath: null,
    licenseAuthority: "Governed by pinned package and upstream repository license.",
    productVersionRelation: "Planned bounded-memory packaging implementation",
    disposition: "implementation-reference",
    pinRequiredBeforeReuse: false,
  },
  {
    id: "npm:dompurify",
    title: "DOMPurify",
    kind: "implementation-reference",
    stableIdentity: "github:cure53/DOMPurify",
    sourceRevision: "npm:dompurify@3.4.17",
    sourceFingerprint: {
      scheme: "npm-version",
      value: "dompurify@3.4.17",
    },
    originalLocator: "https://github.com/cure53/DOMPurify",
    bundledLocalPath: null,
    licenseAuthority: "Governed by pinned package and upstream repository license.",
    productVersionRelation: "Planned Offline Reader sanitization implementation",
    disposition: "implementation-reference",
    pinRequiredBeforeReuse: false,
  },
  {
    id: "npm:katex",
    title: "KaTeX",
    kind: "implementation-reference",
    stableIdentity: "github:KaTeX/KaTeX",
    sourceRevision: "npm:katex@0.19.0",
    sourceFingerprint: { scheme: "npm-version", value: "katex@0.19.0" },
    originalLocator: "https://github.com/KaTeX/KaTeX",
    bundledLocalPath: null,
    licenseAuthority: "Governed by pinned package and upstream repository license.",
    productVersionRelation: "Planned local Offline Reader math rendering",
    disposition: "implementation-reference",
    pinRequiredBeforeReuse: false,
  },
  {
    id: "npm:sqlite-wasm",
    title: "Official SQLite WASM",
    kind: "implementation-reference",
    stableIdentity: "npm:@sqlite.org/sqlite-wasm",
    sourceRevision: "npm:@sqlite.org/sqlite-wasm@3.53.4-build2",
    sourceFingerprint: {
      scheme: "npm-version",
      value: "@sqlite.org/sqlite-wasm@3.53.4-build2",
    },
    originalLocator: "https://sqlite.org/wasm",
    bundledLocalPath: null,
    licenseAuthority: "Governed by SQLite upstream terms and pinned package provenance.",
    productVersionRelation: "Canonical Archive Index engine",
    disposition: "implementation-reference",
    pinRequiredBeforeReuse: false,
  },
] as const satisfies readonly ArchiveSourceRegisterEntry[];
