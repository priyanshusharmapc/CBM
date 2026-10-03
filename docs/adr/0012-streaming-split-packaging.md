# ADR-0012: Streaming Zip64 packaging and split-volume manifest protocol

Status: Accepted

## Context

T010 implements REQ-ARCH-016, REQ-INT-008, and REQ-INT-012. Packaging is a portable derived output, not canonical persistence. The Plan selects pinned `@zip.js/zip.js` because it supports streams, Zip64, incremental writing, and split ZIP output.

The implementation must not construct a whole large archive or package in RAM, and a packaging interruption must not downgrade or invalidate an already accepted canonical filesystem archive.

## Decision

Packaging is explicitly opt-in and off by default.

T010 uses `ZipWriter` over `SplitDataWriter`. Source files are exposed as bounded `ReadableStream<Uint8Array>` adapters over the T056 archive filesystem. Output disks are drained directly into T056 bounded filesystem writes. The default maximum split part is 2 GiB.

All packages use one volume-set protocol. Small output naturally produces one part; larger output produces multiple parts. Parts are written under:

`Packages/<package-id>/volume-<NNNN>.zip.part`

A completed package writes:

`Packages/<package-id>/package-manifest.json`

only after zip closure and output drain have succeeded.

The manifest records:

- source archive generation;
- package creation time and package ID;
- source path -> package entry mapping;
- pinned zip.js library/version identity;
- Zip64 capability;
- configured maximum part size;
- contiguous ordered part numbers and paths;
- each part's final byte size and streaming SHA-256;
- local reassembly instructions using zip.js `SplitDataReader`.

Package-volume SHA-256 is computed incrementally over bounded reads. No complete volume needs to be loaded into memory for hashing.

Verification rejects:

- a PARTIAL manifest;
- zero volumes;
- missing part numbers;
- duplicate part paths;
- missing files;
- byte-size mismatch;
- SHA-256 mismatch;
- a part larger than the declared maximum;
- reassembly order that disagrees with the volume metadata.

If package generation fails, T010 waits for already-open derived output sinks to settle, preserves whatever part evidence exists, and best-effort writes `package-manifest.partial.json`. It does not delete or mutate source archive files, SQLite accepted state, revision history, or transaction state.

Package IDs and output paths are non-overwriting. A new run must use a new package ID rather than silently replacing a prior package.

## Consequences

- single and multi-volume packages share one verification/reassembly protocol;
- the package workflow can report COMPLETE or PARTIAL independently of canonical backup completion;
- missing/conflicting volume sets fail visibly;
- package generation remains safely repeatable from canonical archive data;
- T042-T045 can later project package state without redefining persistence semantics.

## Boundaries

T010 does not:

- make package files canonical archive authority;
- implement package UI;
- implement remote/provider acquisition;
- implement output release qualification;
- replace T056 path/capability safety;
- implement T057 off-main-thread worker orchestration.

## Validation

Qualification covers disabled-by-default behavior, one-volume packages, forced small split-volume packages, zip.js split re-open/readback, ordered volume verification, missing/changed-part failure, interruption/partial evidence without source mutation, bounded filesystem chunks, and known SHA-256 vectors.

Live automated/programmatic ChatGPT acquisition remains disabled.
