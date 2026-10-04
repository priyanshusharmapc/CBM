# ADR-0023: Bounded off-main-thread local processing workers

Status: Accepted

## Context

T057 implements the Plan's cross-cutting local processing worker layer with secondary traceability to REQ-API-002, REQ-UI-002, REQ-TEST-004, and REQ-RSCH-004.

The frozen Plan separates three concurrency domains:

- provider-facing work is scheduler-controlled and conservative;
- SQLite/index work uses its own dedicated worker and exactly one archive writer;
- deterministic local processing may use a small bounded worker pool.

The Plan selects 2 local deterministic processing workers by default and caps the supported configurable range at 4 until measurement and requalification justify a higher limit.

T057 must keep CPU-heavy local work away from the foreground manager without creating a new archive authority or bypassing transaction, index, or verifier ownership.

## Decision

### Worker-pool bounds

The local processing pool defaults to exactly 2 workers.

Configuration may select an integer from 1 through 4. Values outside that range fail closed. The implementation does not automatically scale above 4 based on hardware concurrency because the Plan requires measurement before a higher supported bound is claimed.

### Separate concurrency domains

The local processing pool is not the SQLite worker.

The official SQLite WASM runtime remains on the dedicated T011 worker and index mutation remains under its canonical transaction/index boundaries.

Provider-facing requests and remote acquisition never execute in the local processing pool. The scheduler remains the owner of that lane.

### Work classes

The protocol defines these local work classes:

- normalization;
- hashing;
- rendering;
- asset processing;
- other safe local processing.

T057 provides concrete SHA-256 and T015 conversation-normalization operations. Rendering and additional asset-processing handlers remain owned by their later implementation tasks. Declaring the work class does not falsely claim those renderers already exist.

### Non-authoritative results

Worker output is returned to the canonical caller as local processing evidence.

The worker pool cannot:

- commit a T006 transaction;
- mutate the T011 SQLite/index authority;
- establish independent-verifier authority;
- establish accepted archive authority;
- execute provider acquisition.

The canonical caller must still apply the ordinary transaction/index/verifier boundaries before a result can affect accepted state.

### Cancellation

Task state is explicit:

- QUEUED;
- RUNNING;
- SUCCEEDED;
- FAILED;
- CANCELLED.

Queued cancellation removes the work before dispatch.

A running JavaScript Worker executing a CPU-bound task may not service a cooperative cancel message until the task yields. Therefore cancellation of RUNNING work terminates that Worker and creates a replacement Worker before later queued work is dispatched.

This makes cancellation observable and bounded without depending on task-specific cooperative polling.

### Failure isolation

A Worker runtime error or message-deserialization error marks only its active task FAILED. The failed Worker is terminated and replaced so independent queued work may continue.

Pool disposal marks queued/running work CANCELLED and terminates every Worker.

### Byte transfer

Binary tasks copy caller-owned bytes into a transferable ArrayBuffer. The worker receives transferable data without detaching or mutating the caller's original Uint8Array.

### Build and security boundary

The local processing worker is bundled separately as:

`dist/local-processing-worker.js`

The scaffold gate requires this bundle and rejects provider/network primitives in it.

The existing userscript and SQLite-worker build outputs remain separate.

## Consequences

- CPU-heavy local work can leave the foreground manager without increasing provider concurrency;
- the supported concurrency claim remains conservative and Plan-bound;
- SQLite and provider-request ownership stay unambiguous;
- cancellation can stop a non-yielding worker task by terminating its Worker;
- one worker crash does not poison later independent work;
- worker results cannot directly mutate canonical archive state;
- later renderer/asset tasks can add safe handlers without changing the pool's authority model.

## Boundaries

T057 does not:

- implement the foreground manager UI;
- implement renderer algorithms owned by later tasks;
- implement provider acquisition or retry scheduling;
- implement SQLite writes inside the local pool;
- implement T052 cross-process archive locking;
- implement T022 manual Resume;
- change any stable product requirement.

## Validation

Qualification must prove:

- default concurrency is 2;
- configured concurrency is bounded to 1 through 4;
- dispatch never exceeds the configured bound;
- queued cancellation never dispatches;
- running cancellation terminates/replaces the Worker;
- AbortSignal cancellation reaches canonical CANCELLED task state;
- Worker failure reaches FAILED task state and independent later work continues on a replacement;
- SHA-256 executes in the worker session;
- T015 normalization executes in the worker session and retains the hidden-reasoning prohibition;
- binary transfer leaves caller-owned bytes intact;
- the generated Archive Contract exposes the same worker boundary;
- the local worker bundle contains no provider/network primitive;
- repository typecheck, full tests, deterministic build, and scaffold verification pass.

Live automated/programmatic ChatGPT acquisition remains disabled.
