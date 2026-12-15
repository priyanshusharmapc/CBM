# 05 - CANONICAL - ChatGPT Backup Manager Conversation Outputs Content Fidelity Integrity and Conversion Verification Specification

Source: https://docs.google.com/document/d/1_BLt157K5-UxaLGE_LOytgW0AfnRu9Wgmo9QH9NnoXs
Drive ID: 1_BLt157K5-UxaLGE_LOytgW0AfnRu9Wgmo9QH9NnoXs
Snapshot: 2026-10-12; native revision recorded in SOURCES.json.
Amended: 2026-11-28 (Output Set v2, owner decision). Section 43 is authoritative for the output set; conflicting earlier passages were corrected in place. Later on 2026-11-28 the owner approved the final Conversation.docx design (section 43.7), and sections 43.6 and 43.9 were aligned with the implementation.

R0 - SEMANTIC IDENTITY TITLE
CHATGPT BACKUP MANAGER CONVERSATION OUTPUTS, CONTENT FIDELITY, INTEGRITY, AND CONVERSION VERIFICATION SPECIFICATION
SPECIFICATION DOMAINS: Archive Protocol and Data Contracts; Testing, Verification, and Qualification
Raw JSON, Normalized JSON, Markdown, DOCX, Hashing, and Independent Source-to-Derivative Qualification

COMPACT METADATA
Artifact Type: Data Transformation / Verification Engineering Specification
Canonical Status: Working Canonical Baseline
Scope: Conversation representations, deterministic transformations, content integrity, output fidelity, and verification
Parent Index: ChatGPT Backup Manager Greenfield Canonical Specification Set
Source Lineage: Current user output requirements; official/accepted raw conversation JSON methodology; legacy output behavior as evidence; Navigator/LLM Archiver conversion-verification, deterministic-index, semantic-sidecar and AI-handoff concepts where explicitly adopted; ecosystem exporter/rendering research recorded in the Research Intake source register
Adoption Boundary: Navigator/LLM Archiver concepts are adopted selectively for conversion verification, deterministic indexing, source-bound semantic sidecars, manifests and AI handoff. Project-specific Navigator ontology/interpretive layers and unrelated graph systems are not copied wholesale.

R1 - COMPRESSED CANONICAL INDEX
Output set (Output Set v2, owner decision 2026-11-28; section 43 is authoritative): five per-conversation outputs plus one archive-level reader.
Authoritative conversation evidence: Raw Conversation.json. It stores the exact accepted source bytes whenever the source provides them.
Normalized machine representation: Normalized Conversation.json. It is self-contained and published as a versioned schema.
Reading copies: Conversation.md and Conversation.docx. They are light, clean and noise-free. Turns are the only numbering, and the only metadata is one small header line.
Complete readable record: Conversation - Full Fidelity.md. It shows every meaningful event, both Message and Turn numbers, and an appendix of alternate branches.
Retired: Conversation - Full Fidelity.docx is no longer produced.
Archive-level reader: the Offline Reader is generated once per archive, not per conversation. It is derived and never authority.
Branch policy: Raw and Normalized JSON preserve the complete tree. The reading copies follow the provider-designated current path. Full Fidelity follows that path and appends the alternate branches.
Transformation path: accepted raw -> deterministic normalization -> canonical active-path selection -> reading-copy and Full Fidelity renderers -> independent semantic and visual verification.
Integrity: SHA-256 baseline for accepted files and critical metadata.
Verification: raw structure checks, normalized identity/order/content checks, Markdown fidelity, DOCX semantic fidelity, attachment/Source integrity, record/catalog agreement.
Navigator/LLM Archiver influence: source/generated reopen verification plus selected deterministic index/semantic-sidecar/manifest/AI-handoff principles adapted to this archive contract.
No summary/paraphrase: generated conversation transcripts preserve source content rather than rewriting it.
Reading quality: in the reading copies, absence of noise and visual polish are release requirements of equal rank with content fidelity. Decorative choices cannot cause content loss, and completeness does not excuse a materially poor reading experience.
Completion dependency: mandatory conversion verification failures block verified-complete state.

R2 - CANONICAL SINGLE-SENTENCE ESSENCE
Every accepted conversation preserves its exact source bytes as Raw JSON and a self-contained Normalized JSON. From those it generates two noise-free reading copies (Markdown and Word) of the current conversation path, plus one complete Full Fidelity Markdown record with alternate branches. Independent semantic and visual verification ensures that no output counts as successful merely because a file was written.

R3 - CANONICAL PARAGRAPH
The archive stores five outputs per conversation:
- Raw Conversation.json: the exact accepted source bytes.
- Normalized Conversation.json: deterministic, self-contained and schema-versioned.
- Conversation.md and Conversation.docx: the reading copies.
- Conversation - Full Fidelity.md: the complete readable record.

The reading copies show the conversation as a person saw it in ChatGPT. That means the title, one small header line, the user's prompts and the visible replies, with turn numbers only. Images, attachments, documents, citations and math appear in their human form. Everything section 43.5 defines as noise is left out.

Full Fidelity additionally exposes:
- every semantically meaningful event: tool calls and results, execution, searches, source-exposed reasoning data, Deep Research activity, artifacts, multimodal and system events, and explicit unknown blocks;
- identifiers, timestamps and a complete verbatim Prompt Index;
- the alternate branches as an appendix.

Raw and Normalized keep the complete tree.

Derived outputs come from the normalized model, never from the live ChatGPT DOM. Integrity, semantic fidelity and visual quality are distinct gates. An archive-level Offline Reader gives local browsing and search. It is derived, disposable and never authority.

R4 - ONE-PAGE MENTAL MODEL
Representation ladder:
Accepted source response (exact bytes)
  -> independent structural validator
  -> Raw Conversation.json (exact bytes)
  -> complete self-contained Normalized Conversation.json + canonical active-path designation
     -> reading-copy renderers: Conversation.md, Conversation.docx
     -> Full Fidelity renderer: Conversation - Full Fidelity.md (+ alternate-branch appendix)
  -> integrity hashes
  -> per-record manifest
  -> independent verifier
Archive level: Offline Reader (derived, disposable, regenerated after runs).

Authority:
Raw Conversation.json = highest stored conversation evidence.
Normalized Conversation.json = complete deterministic normalized branch/tree plus canonical active-path designation.
Reading copies = noise-free readable projections of the canonical active path.
Full Fidelity Markdown = complete readable projection of the canonical active path plus the alternate branches.

Verification has two dimensions:
Integrity: bytes/files are present and hashes match.
Fidelity: generated content still represents the same conversation and message sequence.

Branch rule:
Raw and Normalized JSON preserve the complete tree.
The reading copies render the provider-designated current path.
Full Fidelity renders that path and then an "Other versions" appendix.

Navigator / LLM Archiver selective adaptation:
Independent conversion verification, deterministic indexing, source-bound semantic sidecars, manifests, AI/harness handoff, and source revision/fingerprint semantics are adopted only where explicitly governed by this product's Archive Contract. The full Navigator ontology, claim graph, interpretive knowledge system, and unrelated retrieval architecture are not imported.

R5 - CANONICAL DEEP INDEX
1. Representation hierarchy
2. Accepted raw source classes
3. Raw conversation structural validation
4. Active-path extraction
5. Branch preservation
6. Normalized JSON contract
7. Markdown contract
8. DOCX contract
9. DOCX visual and semantic requirements
10. Attachment references
11. Project Source relationship to conversation outputs
12. SHA-256 integrity
13. Canonical JSON hashing rules
14. Per-record manifest
15. Conversation conversion verifier
16. Raw-to-normalized verification
17. Raw/normalized-to-Markdown verification
18. Raw/normalized-to-DOCX verification
19. Pass, warn, fail semantics
20. Conversation verification report
21. Archive-level verification interaction
22. External manually recovered input
23. Suspicious replacement candidates
24. Deterministic fixtures
25. LLM Archiver scope boundary
26. Local terminology registry
27. Output acceptance criteria
43. Output Set v2: authoritative output cards, noise definition, Offline Reader

R6 - FULL CANONICAL ARTIFACT

1. REPRESENTATION HIERARCHY
The archive stores five required current representations for an accepted conversation (section 43 is authoritative):

Raw Conversation.json
Exact accepted source bytes; the authoritative stored conversation evidence.

Normalized Conversation.json
Self-contained, schema-versioned deterministic machine representation of the complete tree and active path.

Conversation.md
Reading copy: noise-free Markdown of the canonical active path.

Conversation.docx
Reading copy: noise-free, beautified Word document of the canonical active path.

Conversation - Full Fidelity.md
Complete readable record of the canonical active path, with every semantically meaningful technical/source event, plus an appendix of alternate branches.

Conversation - Full Fidelity.docx is retired (section 43.1).

2. RAW JSON AUTHORITY
Raw JSON is the highest-authority stored representation when it comes from an accepted source. Live acquisition stores the exact response bytes (section 43.3).

Accepted source types may include:
- a permitted browser conversation-detail source;
- official OpenAI account export conversation data;
- externally recovered raw JSON that passes archive validation;
- a future migration tool with explicit source preservation.

Source type is recorded for audit.

3. RAW BYTE VS RAW OBJECT
When exact response bytes are available and preserved, hash the exact raw bytes.

When only a parsed object is available from a trusted producer, distinguish:
- original_byte_hash unavailable;
- canonical_object_hash available.

Do not falsely label canonical serialization as the original byte stream.

4. RAW STRUCTURAL VALIDATION
Before accepted use, validate:
- conversation ID;
- mapping/tree object;
- current_node;
- current_node present in mapping;
- active parent chain resolves;
- no active-path cycle;
- message structures parse;
- source object identifies the expected conversation;
- Project relation does not contradict known identity;
- required fields exist according to source class.

5. ACTIVE PATH EXTRACTION
For ChatGPT mapping-style conversations:
- start at current_node;
- traverse parent links toward root;
- detect missing parent/cycle;
- reverse to chronological active path.

The normalization algorithm is independently testable.

6. BRANCH PRESERVATION
The full raw mapping/tree remains in Raw Conversation.json.

Normalized data preserves the full normalized branch/tree; standard and Full Fidelity Markdown/DOCX follow the provider-designated current active path.

No separate branch-annex artifact is required. Alternate branches are rendered as the "Other versions" appendix of Conversation - Full Fidelity.md (section 43.9); the reading copies stay on the active path.

Alternative branch inspection is supported as a derived Offline Reader/branch view while the canonical human-readable transcript remains the provider-designated current active path.

7. NORMALIZED JSON PURPOSE
Normalized Conversation.json creates a stable machine-facing representation independent of raw provider schema complexity and preserves the complete normalized branch/tree plus the canonical active-path designation.

It should contain:
- normalized schema version;
- conversation ID;
- title;
- Project ID/name if applicable;
- created/updated values where available;
- accepted raw hash/reference;
- active-path message count;
- ordered messages;
- attachment references;
- relevant source flags.

8. NORMALIZED MESSAGE MODEL
Each message should preserve where available:
- node ID;
- message ID;
- role;
- author identity/name;
- timestamp;
- model slug;
- content type;
- normalized content;
- attachment references;
- tool/content metadata required to faithfully interpret visible transcript content.

Provider-internal metadata with no archival/user value may be retained only in raw.

9. CONTENT NORMALIZATION
Normalization may standardize:
- newlines;
- content-part framing;
- role names;
- empty nonmessage nodes;
- safe attachment-reference representation.

Normalization must not summarize, paraphrase, or silently drop visible message content.

10. MARKDOWN PURPOSE
Markdown is the portable readable transcript.

It is intended for:
- plain-text archival reading;
- search;
- version/diff use;
- AI ingestion;
- downstream conversion.

11. MARKDOWN STRUCTURE
Suggested semantic structure:
Title
Conversation Metadata
Messages in active-path order

Each message shows:
- role;
- timestamp when available;
- model when useful/available;
- content;
- attachment references.

The exact presentation is finalized during renderer planning.

12. MARKDOWN FIDELITY
Markdown must preserve normalized textual content.

Allowed transformation examples:
- renderer line wrapping;
- Markdown escaping;
- fenced code block syntax;
- stable heading syntax.

Not allowed:
- rewriting prose;
- shortening message content;
- replacing code with descriptions;
- silently dropping assistant/user content.

13. DOCX PURPOSE
DOCX is the polished readable archival form.

It must support:
- comfortable long-form reading;
- sharing/printing;
- clear role separation;
- readable code;
- readable tables/lists;
- useful attachment references.

14. DOCX SOURCE
DOCX is generated from the normalized conversation model.

Do not scrape currently rendered ChatGPT page HTML as the canonical DOCX source.

15. DOCX PRESENTATION
Target characteristics:
- clear conversation title;
- compact metadata;
- distinct message role treatment;
- consistent typography;
- appropriate paragraph spacing;
- code block differentiation;
- tables within page width;
- long text wraps;
- hyperlinks/reference text readable;
- page breaks that do not routinely strand role headings from content.

Exact fonts/style details remain plan/renderer decisions.

16. DOCX SEMANTIC FIDELITY
Styling never justifies missing content.

DOCX semantic verifier must recover/check:
- correct conversation identity;
- message count;
- message order;
- role labels;
- text content;
- code content;
- required metadata;
- attachment references.

17. LLM ARCHIVER VERIFICATION IDEA
Independent conversion verification was the first directly adopted Navigator/LLM Archiver idea. Later governed architecture also selectively adopts deterministic indexing, source-bound semantic sidecars, manifests, AI/harness handoff, and source revision/fingerprint semantics where the Backup Manager Archive Contract explicitly owns them.

Concept:
reopen source
-> reopen generated output
-> compare expected semantic content
-> report pass/warn/fail.

For this project, apply the idea specifically to generated Markdown and DOCX.

Do not import the full Navigator/LLM Archiver ontology, claim/provenance graph, branch-annex pipeline, interpretive knowledge system, or unrelated retrieval architecture. Selectively adopted indexing and semantic-sidecar mechanisms remain governed by the Backup Manager's own Archive Contract and SQLite ownership model.

18. INDEPENDENCE OF VERIFIER
The verifier should not merely call the same renderer and compare output to itself.

Independent checks may use:
- separate active-path extraction;
- canonical message-content digests;
- parsed Markdown message sections;
- DOCX XML/text extraction;
- identity/message sequence assertions.

Shared schemas are allowed.
Blind self-confirmation is not.

19. RAW TO NORMALIZED VERIFICATION
Verify:
- same conversation ID;
- independent active-path node sequence;
- same ordered visible message set;
- same canonical textual content;
- attachment reference reconciliation;
- source hash link.

20. MARKDOWN VERIFICATION
Reopen Conversation.md and Conversation - Full Fidelity.md as required.

Verify:
- expected title/identity;
- message count;
- role sequence;
- canonical message text in order;
- code content;
- attachment references;
- no unexplained omitted messages.

21. DOCX VERIFICATION
Reopen Conversation.docx with an independent semantic extractor.

Verify:
- expected title/identity;
- message count;
- role sequence;
- canonical text content;
- code content;
- attachment references;
- required metadata.

Binary DOCX equality is not required because package metadata may vary.

22. DOCX VISUAL QA
Semantic correctness is necessary but does not prove readability.

Representative DOCX samples are rendered to PDF/images in qualification.

Inspect:
- clipping;
- table overflow;
- long code blocks;
- page breaks;
- role clarity;
- attachment links;
- Unicode;
- very long messages.

23. ATTACHMENT INTEGRITY
For accepted downloaded attachments record:
- canonical attachment identity;
- relative path;
- size;
- MIME when available;
- SHA-256;
- parent conversation/message relation.

24. PROJECT SOURCES
Project Sources are not transformed into conversation Markdown/DOCX by default.

They are archived as source files with identity/integrity metadata.

Conversation outputs can reference relevant Sources only when that relation exists in accepted source data or the archive contract.

25. SHA-256 BASELINE
Compute SHA-256 for accepted files:
raw JSON
normalized JSON
Markdown
DOCX
attachments
Project Sources
critical record/contract manifests according to contract.

26. SAME-SIZE CORRUPTION
File size alone is not integrity.

Hash verification must detect same-size corruption.

27. CANONICAL JSON SERIALIZATION
Where a deterministic object hash is needed, define:
- UTF-8;
- key ordering/canonicalization;
- newline;
- numeric/string representation policy;
- volatile-field exclusion;
- schema version.

This rule is frozen in the archive contract.

28. PER-RECORD MANIFEST
_record.json links:
- canonical identity;
- raw hash;
- generated file paths;
- generated file hashes;
- renderer versions;
- verification status;
- message count;
- attachment inventory.

29. PASS/WARN/FAIL
PASS:
mandatory semantic and integrity checks succeed.

WARN:
allowed nonsemantic presentation issue or explicitly tolerated optional anomaly.

FAIL:
identity mismatch, missing required output, missing message content, order mismatch, unreadable DOCX, hash mismatch, parse failure, broken mandatory attachment relation, or other semantic/integrity violation.

30. CONVERSION REPORT
Generate human-readable and machine-readable results.

Include:
- records checked;
- pass;
- warn;
- fail;
- issue categories;
- per-conversation result;
- Markdown result;
- DOCX result;
- raw/normalized result;
- attachment status.

31. RUN COMPLETION DEPENDENCY
A mandatory conversion-verification FAIL prevents a clean verified-complete run for that object.

The run review and forensic log both expose the failure.

32. EXTERNAL MANUAL RECOVERY
If an external harness receives manually recovered raw conversation JSON:
- validate raw;
- normalize;
- generate Markdown;
- generate DOCX;
- hash;
- verify;
- write record manifest;
- only then commit accepted state.

33. SUSPICIOUS REPLACEMENT
If a remote candidate appears truncated/divergent:
- do not overwrite accepted raw;
- store candidate according to rejected/protected contract;
- record hash and comparison reason;
- keep accepted generated outputs current until a replacement is accepted.

34. DETERMINISTIC FIXTURES
Qualification corpus must include:
- plain text;
- long thread;
- branch-rich thread;
- regenerated responses;
- attachments;
- Project conversation;
- Unicode;
- code;
- tables/lists;
- duplicate title;
- very long title;
- malformed mapping;
- external recovered raw input.

35. LOCAL TERMINOLOGY REGISTRY
Raw Conversation: source-faithful accepted JSON representation.
Normalized Conversation: deterministic machine projection of the complete normalized branch/tree plus the canonical active-path designation.
Conversion Verification: independent source-to-derived fidelity check.
Semantic DOCX Extraction: parse-based recovery of DOCX conversation content used for verification.
Integrity Verification: file hash/presence validation.
Fidelity Verification: proof that generated content still represents accepted conversation content.
Active Path: current-node ancestry ordered chronologically.

36. OUTPUT ACCEPTANCE
A conversation is output-qualified only when Raw Conversation.json is valid and durable, Normalized Conversation.json has correct identity/order/tree and active-path designation, the reading copies (Conversation.md, Conversation.docx) and Conversation - Full Fidelity.md all exist, integrity checks pass, and independent conversion verification finds no mandatory content loss or identity mismatch.


37. TARGETED NAVIGATOR / INDEXING PROJECT VERIFICATION FINDINGS

Research source inspected:
Personal / Navigator / navigator version 1.0, described by its own README as a forensic conversation and document vault and successor to the Indexing Project.

Inspected verification evidence:
- NAV.AUD.CONVERSION - Conversion verification
- EB08 - Conversion artifacts are audited
- conversion_verification.md

Concrete transferable verification mechanics:
- verify every expected generated artifact exists for the manifest/record row;
- reopen source and generated outputs instead of trusting successful writes;
- compare discovered/source message or record counts with rendered counts;
- check multiple representative source regions, including opening and trailing content, rather than relying on only one leading prefix;
- distinguish readable-output fidelity from raw round-trip fidelity;
- fail when material expected evidence coverage is lost;
- summarize results explicitly as pass, warn, or fail.

Observed research evidence at inspection time:
- manifest outputs: 1,703;
- verified rows: 1,703;
- pass: 1,703;
- warn: 0;
- fail: 0.

Adoption for this product:
These mechanics strengthen the existing independent conversion-verification requirement. For ChatGPT Backup Manager, they apply to the chain:
accepted raw JSON
-> independently validated normalized JSON
-> Markdown
-> DOCX.

The verifier must therefore test both artifact integrity and semantic/content fidelity. It must not merely regenerate the same output with the same renderer and compare the renderer to itself.

Current selective-adoption boundary:
- no wholesale Navigator/LLM Archiver knowledge-index or ontology architecture;
- no claim graph or ontology;
- no independent competing semantic-sidecar authority; source-bound R0-R4 semantic projections are permitted only under the Archive Contract and SQLite ownership model;
- no branch-annex pipeline;
- no unrelated retrieval architecture.

38. TRACEABILITY BINDING

Stable requirements owned or supported by this specification are registered in:
08 - CANONICAL - ChatGPT Backup Manager Spec Kit Traceability and Stable Requirement Registry

Key IDs:
REQ-OUT-001 through REQ-OUT-008
REQ-VERIFY-001 through REQ-VERIFY-007
REQ-INT-001 through REQ-INT-006

A future implementation plan and task list must cite these IDs rather than reconstructing the output contract from code.

39. ECOSYSTEM-RESEARCH OUTPUT ARCHITECTURE ADDENDUM - 2026-10-03

Authority source:
07 Research Intake sections 30-49 and 08 Traceability Registry sections 14-17.

39.1 Renderer isolation
The authoritative transformation chain is:
accepted source -> normalized typed conversation model -> output renderer -> independent verifier.

Markdown and DOCX renderers MUST NOT use the live ChatGPT DOM as archival source truth. DOM-derived content may enter only through an explicitly classified fallback/manual-recovery source and cannot become verified-complete without source-completeness proof.

39.2 Typed normalized content
The normalized model must preserve explicit content types when the accepted source provides them, including:
- text;
- code;
- execution output;
- file attachments;
- images;
- audio and transcription;
- video/realtime media references;
- citations/content references;
- grouped source/search results;
- tool calls/results;
- Canvas/Text Doc/artifact content or references;
- Deep Research content;
- provider-exposed reasoning/reasoning-recap metadata;
- allowed hidden/transient/system metadata.

A renderer may simplify presentation but may not erase the typed source record.

39.3 Canonical Markdown profile
Markdown remains a required deterministic output.

Required behavior:
- stable document header/metadata treatment;
- deterministic message-role sections;
- CommonMark/GFM-compatible output where applicable;
- fenced code with language identifiers when available;
- dynamic fence length/marker selection so code content is unchanged;
- explicit tables;
- links and citations;
- math source preserved using stable LaTeX/MathJax-compatible delimiters when source provides math;
- attachments/artifacts represented with stable labels and canonical relative references where available;
- unresolved citations represented as diagnostics, not fabricated URLs;
- unsupported content represented visibly with type/identity rather than omitted.

Optional presentation profiles may add YAML frontmatter, table of contents, or alternate citation presentation, but they are projections of the same normalized content.

Independent Markdown verification must parse/lint/round-trip-check generated output through a path distinct from the serializer.

39.4 Canonical DOCX profile
DOCX remains a required well-formatted output.

Canonical DOCX generation must construct real structured OOXML/WordprocessingML-compatible document content. An HTML altChunk/MHT embedding approach is not acceptable as the authoritative renderer because cross-reader support is insufficient.

Required presentation:
- document title and metadata;
- clear user/assistant/tool role separation;
- headings and paragraphs;
- ordered/unordered lists;
- code blocks with monospaced styling and language label where available;
- tables;
- ordinary hyperlinks and citation/source sections;
- images and attachments where directly renderable;
- artifact/unsupported-object placeholders with stable identity and source reference;
- page breaks/spacing suitable for long conversations;
- readable typography and long-document structure.

Preferred planning candidate from research:
dolanmiu/docx or equivalent direct OOXML library.

DOCX verification must not stop at successful Blob/file creation. It must reopen/inspect package structure and verify content fidelity, then run compatibility/readability checks against the supported Microsoft Word-compatible path and, where feasible, LibreOffice and Google Docs import/view behavior.

39.5 Deep Research and citations
Deep Research and citation-rich conversations must preserve structured source identity when exposed in accepted source.
Citation presentation may vary by renderer profile, but citation source identity cannot be invented or silently removed.

When sandbox restrictions prevent automatic capture from a recovery source, manual user-provided recovery content may be accepted only through the existing external/manual recovery contract with provenance and completeness state.

39.6 Redacted Share Copy
A Redacted Share Copy is an OPTIONAL derived output.

Rules:
- generated from accepted canonical content;
- never replaces canonical raw/normalized/Markdown/DOCX;
- uses deterministic credential-pattern redaction plus a redaction count/report;
- warns that redaction is heuristic and may miss private information;
- receives its own manifest/provenance/integrity record;
- user can review before sharing.

39.7 Offline Archive Reader
A self-contained Offline Archive Reader is an OPTIONAL derived artifact, not a required per-conversation representation.

It may provide:
- local full-text search;
- project grouping;
- long-conversation outline/jump navigation;
- attachment/content-type indicators;
- branch timeline/navigation;
- local image/file access;
- print/PDF convenience.

Rules:
- consumes canonical archive contract;
- no remote server dependency;
- archive-critical dependencies bundled locally;
- rendered HTML sanitized;
- cache/index disposable and reproducible;
- search/index data never becomes evidence authority;
- deleting reader state cannot delete canonical archive objects.

39.8 Packaging
If a ZIP/package is generated, packaging must be bounded-memory or streaming where practical.
The accepted local archive does not depend on a single giant in-memory ZIP succeeding.

39.9 Filename and path presentation
Renderer filenames and derived package names must:
- be deterministic from canonical identity/title rules;
- preserve Unicode where supported;
- sanitize illegal/reserved local filesystem names;
- resolve collisions through the Archive Path Planner;
- never use presentation filename as canonical object identity.

40. RESEARCH-DRIVEN CONVERSION ACCEPTANCE TESTS

Mandatory new cases:
1. long virtualized conversation where live DOM contains only a suffix;
2. code block containing triple backticks and longer fence collisions;
3. GFM table with alignment;
4. inline and display math;
5. duplicate and unresolved citations;
6. multiple attachments and non-renderable artifact;
7. Deep Research source list;
8. provider-exposed reasoning summary/tool trace;
9. Canvas/Text Doc artifact;
10. multimodal image/audio reference;
11. Unicode and reserved filename cases;
12. DOCX opened/inspected independently from the renderer;
13. source marked PARTIAL but renderer otherwise succeeds;
14. optional share-copy redaction;
15. optional reader index deletion/rebuild.

A renderer cannot turn a PARTIAL/UNKNOWN source into verified-complete output merely by producing syntactically valid files.

41. SECOND-PASS OUTPUT / VERIFICATION DELTAS - 2026-10-03

41.1 Markdown identity-safe transformations
Second-pass source review reinforces:
- message deduplication uses stable message identity/order, never content-prefix heuristics;
- citation normalization may change presentation but not invent source destinations;
- math/citation cleanup transformations must not rewrite inline code or fenced code;
- Mermaid content is preserved as source/code content. Reader/render profiles may render it visually, but canonical Markdown must not destructively rewrite diagram semantics merely for one downstream renderer.

41.2 Deep Research multi-surface fidelity
When accepted source exposes a Deep Research report plus separately mounted source/activity panels, normalized content and conversion verification treat them as distinct structured regions. A renderer cannot claim complete Deep Research fidelity after capturing only the report body while omitting available source/activity structures.

41.3 Independent DOCX verifier implementation
The existing independent-verification rule is strengthened:
- DOCX generator and primary DOCX parser/verifier are different implementations;
- raw OOXML package checks independently validate package/part structure;
- semantic readback compares headings, paragraphs, lists, tables, links, images and text/message counts where supported;
- cross-reader smoke remains required where feasible.

Planning candidates:
- generation: dolanmiu/docx or equivalent direct OOXML library;
- independent browser rendering/inspection: docx-preview/docxjs;
- independent semantic extraction: Mammoth or equivalent;
- raw OPC/OOXML package inspection through separate code.

A successful generator/Blob/file write is never sufficient conversion evidence.

42. CANONICAL HUMAN-READABLE CONVERSATION PRESENTATION

42.1 Canonical branch
Human-readable Markdown and DOCX follow the provider-designated current active conversation path.

Do not define canonical branch by "newest timestamp" alone when the source exposes an explicit active/current node or equivalent branch selector.

Raw Conversation.json preserves complete source tree/branch evidence.
Normalized Conversation.json preserves complete normalized branch/tree structure plus the canonical active path.
Standard and Full Fidelity human-readable outputs follow the canonical active path by default.
Alternative branches may be exposed in the read-only Offline Reader or another explicitly derived view without contaminating the canonical transcript.

42.2 Turn Number and Message Number
Human-readable serialization uses two concepts. "Turn" replaces the earlier term "Exchange" in all human-readable output:
- Turn Number: logical conversational turn grouping (one visible user prompt and what follows it). The reading copies show Turn Numbers only; Full Fidelity shows both.
- Message Number: unique sequential number for each actual source message on the canonical path.

Normal case:
Turn 001
Message 001 - User
Message 002 - Assistant

Consecutive same-role source messages do not create synthetic blank messages.

Example:
Turn 003
Message 005 - User
Message 006 - User
Message 007 - Assistant

Both user messages may belong to Turn 003 while retaining unique Message Numbers.

Do not use odd/even parity as a correctness invariant. Roles come from source data.

42.3 Prompt Index
Conversation - Full Fidelity.md begins with:
- exact conversation title;
- compact conversation metadata;
- Prompt Index;
- transcript.

The reading copies have no Prompt Index; they show each prompt verbatim in place (sections 43.6-43.7).

The Prompt Index contains every canonical-path user prompt in full and verbatim.

Forbidden Prompt Index behavior:
- summarization;
- first-line-only preview;
- first N words;
- first N characters;
- keyword extraction;
- ellipsis;
- LLM shortening;
- heuristic shortening.

A five-thousand-word prompt remains five thousand words in the Prompt Index and appears again in the transcript body.

The index uses deterministic navigation:
- Markdown anchors linking to the corresponding Turn/User Message.
- The reading-copy DOCX carries one bookmark per turn for navigation (section 43.7).

Completeness outranks index compactness.

42.4 Standard readable profile (reading copies)
Required files:
Conversation.md
Conversation.docx

The reading copies contain the complete canonical-path conversation as a person saw it in ChatGPT, without noise. Section 43.5 defines noise; sections 43.6 and 43.7 define the two cards.

They include as present:
- user messages, verbatim;
- assistant responses;
- code that is part of the reply text;
- tables;
- lists;
- math/formulas (native equations in DOCX);
- links;
- citations, as compact numbered sources;
- Deep Research report content and sources;
- images and media references;
- attachments, as small cards with original names;
- Canvas/Text Docs/artifacts as titled sections;
- tool-produced images and files at their position;
- one small header line: date, turn count, model, Project.

Timestamps other than the header date, identifiers, tool protocol, internal flags and raw low-level objects are omitted. They remain in Raw/Normalized JSON and in Full Fidelity.

42.5 Full Fidelity profile
Required file:
Conversation - Full Fidelity.md
(Conversation - Full Fidelity.docx is retired; section 43.1.)

Full Fidelity means every semantically meaningful conversation event represented by the accepted source/normalized model in source order.

It includes standard-readable content plus as present:
- timestamps;
- tool calls;
- tool results;
- execution output;
- searches;
- provider-exposed reasoning/thinking data present in accepted source;
- Deep Research activity/source structures;
- Canvas/artifact metadata/content;
- multimodal references;
- system/source-backed conversational events;
- unknown content blocks with explicit type/fallback representation;
- the "Other versions" appendix of alternate branches (section 43.9).

Full Fidelity is not required to reproduce every low-level Raw JSON flag, arbitrary document/node ID, cache hint, or implementation bookkeeping field as prose. Raw Conversation.json remains the complete source-faithful evidence surface.

42.6 Timestamp policy
Timestamps are meaningful archival context.

Where source timestamps exist, preserve them in normalized data and render them in Full Fidelity (one line per message). The reading copies show only one short conversation date in the header line.

Do not fabricate missing timestamps.

42.7 Deep Research policy
Deep Research is first-class answer content, not optional technical telemetry.

Both standard and Full Fidelity outputs preserve as present:
- complete research report/body;
- headings;
- tables;
- code;
- citations;
- source links;
- source lists;
- relevant structured research content.

Full Fidelity additionally preserves technical/search/activity structures exposed by accepted source.

Ordering follows the source/conversation sequence. Do not arbitrarily regroup research events merely to simplify rendering.

A Deep Research output is incomplete if the report body was captured but available required source/activity structures were silently lost.

42.8 Attachment/file references
Conversation attachment bytes live under Attachments/.

Human-readable outputs refer to attachments using readable labels and stable relative archive links where the renderer supports them.

Physical filename (section 43.8):
<sanitized original filename>, with " (2)", " (3)" before the extension when two distinct attachments would collide, and "Generated image N.<ext>" / "Generated file N.<ext>" for unnamed tool output. The earlier "attachment_" prefix is retired for newly stored attachments.

Original filename and source/provider identity remain preserved in normalized metadata/SQLite.

42.9 Markdown visual/readability contract
Markdown source must be clean and intentionally authored rather than a raw serializer dump.

Requirements:
- strong semantic heading hierarchy;
- clear title/metadata area;
- readable Prompt Index (Full Fidelity);
- predictable Turn/Message headings;
- deliberate whitespace;
- deterministic separators only where they improve navigation;
- valid code fences;
- readable tables;
- stable math/citation syntax;
- relative attachment/source links;
- no accidental wall-of-text caused by renderer implementation.

Rendered Markdown is visually qualified using the product's standard local Markdown/Offline Reader profile.

42.10 DOCX visual/readability contract
DOCX is a polished long-form reading artifact, not merely a valid OOXML package.

The style system must deliberately control:
- page margins;
- title treatment;
- metadata treatment;
- internal navigation (one bookmark per turn);
- turn hierarchy and prompt bubbles;
- User/Assistant differentiation;
- timestamp styling;
- body typography;
- line/paragraph spacing;
- lists;
- code typography;
- tables;
- citation/source sections;
- attachment/artifact callouts;
- headings;
- page breaks;
- headers/footers where useful;
- long-document behavior.

The layout must remain readable for extremely long prompts and very long conversations.

42.11 Visual qualification is mandatory
Semantic verification and visual verification are separate release gates.

Suite A repeatedly:
1. selects/generates representative source conversations;
2. generates the reading copies (Markdown, DOCX) and Full Fidelity Markdown;
3. renders Markdown and DOCX locally;
4. captures rendered screenshots/pages;
5. inspects those renders with the model;
6. records visual/readability defects;
7. adjusts renderer/style rules;
8. regenerates;
9. repeats until acceptance criteria pass.

The visual corpus includes:
- hundreds of prompts;
- extremely long prompts;
- short prompts;
- long assistant answers;
- code;
- nested lists;
- equations;
- wide/long tables;
- citations;
- Deep Research;
- attachments/images;
- tool activity;
- consecutive user messages;
- timestamps;
- Full Fidelity technical blocks.

Representative real conversation sources may be copied read-only from the Navigator/LLM Conversations corpus into the test workspace. Tests never mutate the source corpus.

42.12 Non-truncation invariant
No renderer may truncate accepted user or assistant conversational text for convenience.

This specifically includes the complete Prompt Index. Large output size is not permission to summarize or omit source text.

42.13 Independent fidelity
A visually attractive output fails if content is incomplete.
A semantically complete output fails visual qualification if materially difficult to read/navigate.

Both conditions must pass before release.

42.14 Regenerate current outputs from every accepted Raw change
Whenever Raw Conversation.json advances to a newly accepted revision, all current derived representations are regenerated from scratch from that accepted source through the normalized model. This includes Normalized Conversation.json, Conversation.md, Conversation.docx, Conversation - Full Fidelity.md, and their hashes/verification records. A retired Conversation - Full Fidelity.docx is deleted at the same time. Current derivatives are replaceable projections; historical derivative copies are not retained by default.

The replacement derivative set becomes current only after generation and required independent verification succeed. Until then, the previously accepted derivative set remains the current readable projection. Historical accepted Raw revisions remain the reconstructable evidence source for older derivative states. They are co-located with the owning conversation under Revisions/Revision <NNNN>/ while the current accepted Raw Conversation.json remains at the conversation-folder root. Rejected candidate evidence is kept separately under Revisions/Rejected Candidates/ and is never confused with accepted revision history.

42.15 Attachment output identity is immutable and non-versioned
Attachments are not revisioned alongside conversation Raw revisions. A stable provider attachment/file ID identifies one logical attachment object regardless of filename similarity. Distinct IDs remain distinct even when names are identical. Accepted attachment bytes are stored once per logical identity, referenced by current/historical conversation revisions as needed, and verified with hash/provenance metadata. Unexpected byte/hash drift for the same provider ID is reported as an integrity anomaly rather than silently replacing the accepted attachment or creating a normal revision series.


43. CONVERSATION OUTPUT SET V2 - AUTHORITATIVE OUTPUT CARDS (OWNER DECISION 2026-11-28)

Authority: this section governs the per-conversation output set. Where any earlier text in this specification conflicts with it, this section prevails. The earlier text has been corrected in place where the conflict was direct. Stable requirements: REQ-OUT-019 to REQ-OUT-022, REQ-OUT-024, REQ-OUT-026, REQ-OUT-027 (amended) and REQ-OUT-028 to REQ-OUT-036 (new) in the 08 registry.

43.1 The set

| Output | Role | Branch scope | Primary reader |
| --- | --- | --- | --- |
| Raw Conversation.json | Exact source evidence | Complete tree | Restore, re-processing, audit |
| Normalized Conversation.json | Self-contained machine model | Complete tree + active path | Tools, AI, verifiers |
| Conversation.md | Reading copy | Current path | People, notes apps, search, AI ingestion |
| Conversation.docx | Reading copy | Current path | People: reading, printing, sharing |
| Conversation - Full Fidelity.md | Complete readable record | Current path + alternate-branch appendix | Audit, debugging, power users |

Archive level, once per archive: the Offline Reader (43.9).

Retired: Conversation - Full Fidelity.docx is not produced, not optional and not verified. Older archives may still contain it. Such a file is tolerated as an inert legacy artifact, never treated as an output of the current set, and deleted when that conversation's derivatives are next regenerated.

43.2 Rules shared by all five outputs
- They are generated deterministically from the accepted Raw source through the normalized model. The live page DOM is never a source.
- Accepted user or assistant text is never truncated, summarized, paraphrased or fabricated. Absent values are omitted or null, never invented.
- Unicode is preserved. Line endings are normalized to LF in derived text outputs and never altered in Raw.
- Every output set records an output format version in the index and in _record.json. When the product's output format version is newer than a conversation's, the conversation's derivatives are regenerated locally from its accepted Raw. No provider request is made and no new conversation revision is created. This happens when that conversation is next processed, or for the whole archive through an explicit local "Refresh outputs" action.
- Attachment and image references use the stored file's archive-relative path (43.8).

43.3 Card: Raw Conversation.json
Purpose: the exact source evidence and the restore point of the backup.
Content:
- Live acquisition stores the exact response body bytes of the accepted conversation-detail response. Those bytes are not re-serialized, key-sorted, re-indented or re-encoded, and no BOM is added (byteAuthority "original-bytes"; originalByteSha256 = stored SHA-256).
- Official export and other multi-conversation sources store the conversation's exact source text when it can be isolated losslessly. Otherwise they store the canonical serialization of the source object, labelled byteAuthority "canonical-object". The label is never omitted or overstated.
- The file contains nothing added by the product: no wrapper and no product metadata. Product metadata lives in the index and _record.json.
Strictness: before acceptance the bytes must decode as UTF-8 and parse as one JSON object. That object must pass every check in section 4 (identity, mapping, current node, resolvable acyclic active path, parseable messages). A candidate that fails is never repaired or partially accepted; it is kept under Revisions/Rejected Candidates/ with the reason. Equality for incremental comparison is structural (parsed-object equivalence), so byte-level formatting differences alone never create a revision.
Retention: the latest three accepted revisions (REQ-DATA-013).
Acceptance tests: for a live fixture, the stored bytes equal the served body byte for byte, and both hashes match; malformed, truncated, non-UTF-8 and wrong-identity bodies are rejected and preserved as rejected candidates.

43.4 Card: Normalized Conversation.json (schema 2)
Purpose: one self-contained, provider-independent machine representation. A consumer must understand the conversation from this file alone, without reading Raw or the index.
Envelope (top level, always present; values null when unknown):
- schema: "chatgpt-backup-manager/normalized-conversation"; schemaVersion: "2.0.0".
- conversationId.
- conversation: title; project {id, name} or null; gizmo {id, type} or null for custom-GPT chats; createdAt and updatedAt as {source, iso} (source = the provider value unchanged; iso = derived UTC ISO-8601, or null); flags {archived, starred, pinned}; models (distinct resolved model slugs used on the active path, in first-use order); source {kind, sourceRef, rawSha256, byteAuthority}; currentNodeId; activePath (ordered list of {nodeId, messageId, messageNumber, turnNumber}); counts {treeNodes, messages, activePathMessages, turns, alternateBranches, attachments}.
- messages: every message node of the complete tree, in deterministic order, each in the typed normalized message model (section 39.2 content kinds). Tree linkage (parent, children), source role, author, timestamps, model slug, status, recipient/channel and visibility flags are retained on each message.
- attachments: one entry per logical attachment {providerId, originalName, displayName, kind ("file", "image" or "generated-image"), mimeType, byteSize, sha256, archivePath, messageIds}. byteSize and sha256 are filled from the stored bytes when stored, so this file, the index and _record.json agree.
- nonMessageObjects.
- sourceExtras: provider fields with archival value not otherwise modelled.
Excluded: product pipeline state (task codes, emission flags, verification status, verifier versions). That belongs in _record.json, _verification.json and the index.
Serialization: UTF-8 canonical JSON (section 27) for deterministic hashing.
Published schema: Archive System/schemas/normalized-conversation.schema.json (JSON Schema 2020-12), generated with the archive contract.
Versioning: semantic versioning. Adding a field is a minor change and readers ignore unknown fields; removing or changing the meaning of a field is a major change. Schema 2 is additive over schema 1: every schema 1 field keeps its meaning.

43.5 Noise (definition and catalogue)
Definition: noise is any rendered element that makes a reading copy worse to look at or to read. That covers anything a person would not see in the ChatGPT conversation view by default, and anything that costs the reader attention without carrying conversation meaning. Noise is never deleted from the archive. It remains in Raw and Normalized JSON, and categories N1 to N3 remain visible in Full Fidelity.

The reading copies exclude every category below. Each category has fixtures in the qualification corpus, and the Markdown and DOCX verifiers fail a reading copy that contains a catalogued noise pattern.

N1 Hidden-by-default activity: reasoning and thinking data; tool calls and tool results; code the assistant ran (code-interpreter input) and its text output; search and browse activity; memory/bio updates; file-search retrieval text and instructions; system and developer messages; messages the provider marks visually hidden (custom instructions, injected context); model-editable context. Kept despite N1: images, charts and files a tool produced are shown at their position as images or attachment cards. Canvas/text documents and Deep Research reports with their sources are kept.
N2 Empty and placeholder content: empty or whitespace-only messages; provider status payloads that are bare JSON objects (for example {"skipped_mainline":true}); "no content" stubs. A message with no visible content after filtering is omitted entirely.
N3 Raw provider markup: directive syntax (for example ":::writing{…}" … ":::"), canvas/textdoc tool JSON, citation tokens and private-use marker characters, entity and image placeholders. Each is converted to its human form: a titled document section, a numbered source link or an inline name. Where no human form exists, it is removed.
N4 Identifiers and bookkeeping: conversation, message, node and provider IDs; hashes; MIME types; byte counts except the one readable size on an attachment card; timestamps except the single header date; message numbers (turn numbers only); build, engine and version information; notices about omitted content; internal task or contract codes.
N5 Presentation artifacts: escaping that is not needed to prevent unintended formatting; duplicated labels; repeated or decorative separators; stray HTML; changes to the source's line structure.
N6 Unreadable file references: file names carrying product prefixes or provider file IDs where a readable name exists (43.8).

43.6 Card: Conversation.md (reading copy)
Purpose: a light, clean, portable copy for reading, notes apps, search and AI ingestion.
Structure:
  # <Title>
  *<date> · <N> turns · <model> · Project: <Project name>*      (one italic line; parts omitted when unknown)
  ## You · <turn number>
  <the user's prompt, verbatim; attachment cards; uploaded images>
  **ChatGPT**   (or the custom GPT's name when the source names it)
  <the visible reply>
  ## You · <next turn number>
  ...
Rules:
- A turn is one visible user prompt and everything visible after it until the next visible user prompt. Consecutive visible user messages in one turn share one "You · N" heading. Turn numbers run 1..N with no gaps and are identical in Conversation.docx and Full Fidelity.
- The model is the resolved model slug of the replies, shown with "gpt" upper-cased (for example "GPT-6"); with several models, "GPT-6, GPT-6-mini". A provider placeholder such as "auto" is never shown.
- User prompts are verbatim. Characters are escaped only where they would otherwise create formatting the user did not see in ChatGPT.
- Reply Markdown is kept. Reply headings are demoted by two levels (H1 -> H3, clamped at H6) so the document outline stays title > turns > reply sections.
- An attachment card is one line: *Attachment:* [original name](relative path) · <type label> · <readable size>. Images (uploaded or generated) appear inline as ![name](relative path), with no metadata line; a generated image is followed by one small italic note "Generated by ChatGPT" (after its caption when there is one).
- Canvas/text documents appear as a section headed by the document title, followed by the document content.
- Citations appear as compact numbered links, followed by a small italic "Sources" label and a numbered list at the end of the message. Unresolved citations are dropped from the reading copy and kept in Full Fidelity.
- Math stays as LaTeX in $…$ and $$…$$ delimiters, unchanged.
- No horizontal rules, Prompt Index, metadata block, IDs or notices.

43.7 Card: Conversation.docx (reading copy)
Purpose: the beautified copy for reading, printing and sharing. The owner approved this design on 2026-11-28 ("Signature with title band"). It is the only design: there are no alternative layouts or layout settings.

Page and type:
- A4 portrait, 2 cm margins.
- Body: Calibri 11 pt, line spacing 1.2, near-black text (#1F2328). The accent colour is ChatGPT green (#10A37F).
- Footer: one small grey centred line (8 pt): "<Title> · n / N". No running header.

Title band (top of page 1):
- A full-width pale green panel (#EEF7F2) with a thick green left edge.
- Line 1: "CHATGPT · <MODEL>" in small, letter-spaced green capitals (the model part is omitted when unknown).
- Line 2: the title (26 pt bold, deep green #0F3D2E). It is the document's Heading 1.
- Line 3: one small grey-green line (9 pt) with the date, "<N> turns" and "Project: <name>" when present. The model is not repeated here.
- No metadata box, IDs or build information.

Turns:
- Each turn starts with a centred, small, letter-spaced green marker "— TURN N —". The marker is a Heading 2, so Word's Navigation Pane lists the title and every turn, with the reply's own headings nested under each turn. It carries the bookmark "turn-N".
- "● You": a small right-aligned label (green dot, bold name). The label carries no number.
- The prompt: a right-aligned soft green bubble (#E7F5EE), 70 % of the text width, with comfortable padding. A long prompt (more than 18 lines or 1,200 characters) uses the full text width so a pasted document stays readable.
- Inside the bubble, files and images come first, then the prompt text, verbatim with its line breaks. A file is one line: a small grey "Attachment" label, the original file name in bold (linked to the stored file), then a grey "TYPE · size". Uploaded images appear inline, scaled to the bubble.
- "● ChatGPT · <model>": a small left-aligned label (green dot, bold name, grey model). It carries no number.
- The reply: plain full-width body text, with no panel, bar or border.
- About 26 pt of space separates the bubble from the reply label, and turns are separated by the space before the next turn marker.

Numbers: the reading copy shows turn numbers only, once per turn, in the turn marker. It shows no message numbers (Full Fidelity has them; the reading copy omits hidden messages, so its own message count could not match).

No Contents list and no Prompt Index: navigation is the Navigation Pane (turn headings) and the turn bookmarks.

Content rendering:
- Reply headings are demoted as in section 43.6 and use a restrained size scale. When a reply has three or more top-level sections, a thin grey rule separates them.
- Real Word lists.
- Tables: thin green-grey borders (#CFE3DA), a pale green header row, light zebra striping, and widths kept within the text width.
- Block quotes: a green left bar on a very pale green panel.
- Code: monospaced (Consolas 9.5 pt) on a light grey panel, with a small language tag and light syntax colouring. Inline code is lightly shaded.
- Links are blue and underlined.
- Emoji use Segoe UI Emoji.
- Generated and reply images are inline, scaled to at most three quarters of the text width. Generated images carry a small grey italic note "Generated by ChatGPT" (after the caption when there is one).
- Canvas documents are a titled section.
- Citations are superscript numbers with a small "Sources" list per message.

Math: native Word equations (OMML) built from the LaTeX source, with display math centred on its own line and inline math in the text run. If a formula cannot be converted, its LaTeX source appears in Cambria Math italic, and the verification report records a warning for that formula.

Pagination:
- The turn marker and the "You" label stay on the same page as the bubble's first line.
- A prompt of 15 lines or fewer is not split across pages.
- Long prompts and replies flow across pages like ordinary text.
- Short code blocks (15 lines or fewer) and table rows are not split across pages.

Document properties: title = conversation title; subject = "ChatGPT conversation"; creator = "ChatGPT Backup Manager". The file is reproducible: the same input produces the same bytes.

Compatibility: the layout uses only standard Word features (tables for the band and bubbles, paragraph shading, headings, bookmarks, OMML). It is checked in Microsoft Word and LibreOffice.

43.8 Attachments and file names
- Stored attachment and image files keep their original file name, sanitized for the local file system.
- When two distinct attachments of one conversation would share a name, the later one gets " (2)", " (3)" and so on before the extension. The provider ID, never the name, is the identity.
- A tool-generated image or file without an original name is stored as "Generated image N.<ext>" or "Generated file N.<ext>" (N in order of appearance).
- Names already allocated in an existing archive are not renamed; the rule applies to newly stored attachments.
- The reading copies display the original name; Full Fidelity additionally shows the stored path, provider ID, MIME type, byte size and SHA-256.

43.9 Card: Conversation - Full Fidelity.md (complete readable record)
Purpose: everything semantically meaningful, readable without tools.
Header: title; then a "Conversation details" section with one compact list:
- conversation ID;
- Project and custom GPT when present;
- models;
- created and updated (one line each: local date-time with UTC offset; the raw provider values stay in JSON);
- archived, starred and pinned;
- source kind and Raw byte authority;
- Raw SHA-256;
- product build;
- counts (messages, turns, alternate branches).
Prompt Index: every active-path user prompt, verbatim and in full, each headed "Turn <t> · Message <m>" with the message number linked to its message.
Transcript: every active-path message in source order, including all N1 to N3 content in labelled form. Each message has the heading "Message <m>" (an anchor target) followed by one metadata line: "Turn <t> · <speaker> · <time> · edited <time> (only when updated differs) · <model> · ID <message ID>". Messages before the first visible prompt read "Before first turn". Message numbers run 1..M over the active path, and Turn numbers equal the reading copies'.
Attachments: name, stored path, type, size, SHA-256 and provider ID.
Appendix "Other versions": for every point on the active path where the tree branches, each alternative branch is listed in order under a heading "Branch <b> · <edited prompt | regenerated reply> after Message <m>" (or "at the start of the conversation"). Its messages use the same message format, numbered "Branch <b> · <k>". A conversation without branches omits the appendix.
Excluded: product build internals (serializer, renderer or verifier codes, generator notes) and raw provider epoch values.

43.10 Offline Reader (archive level)
- Location: Derived/Offline Reader/index.html, with its assets beside it. It is generated automatically after each run that changed the archive, can be regenerated from the Archive tab, and can be switched off in Settings (default: on).
- It opens from the local disk (file://) with no server and no network.
- The index page carries the conversation list and search data. Each conversation's content is a separate data file loaded on demand, so the reader stays fast for archives of thousands of conversations. Each run rewrites only changed conversations' files.
- Each conversation shows the reading-copy view by default, with math rendered. A toggle reveals the Full Fidelity view, including alternate branches.
- It is derived and disposable: deleting it never affects the archive, and it is never evidence or authority.

43.11 Acceptance
A conversation's output set is accepted only when:
- all five outputs exist;
- their hashes are recorded;
- the independent verifiers pass: Raw byte authority and structure; Normalized envelope and schema; Markdown fidelity for both Markdown outputs, including the noise catalogue for the reading copy; DOCX package and semantic fidelity, including turn order, prompts, attachments, images and the equation fallback count;
- the visual qualification corpus renders the reading copies to the 43.6 and 43.7 cards.
