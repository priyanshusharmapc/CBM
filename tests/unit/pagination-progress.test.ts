import { describe, expect, it } from "vitest";

import {
  PaginationProgressTracker,
  PaginationProofError,
  paginationTerminationProven,
} from "../../src/ingest/pagination-progress.js";

describe("T019 pagination progress and termination proofs", () => {
  it("proves normal multi-page termination only after explicit source exhaustion", () => {
    const tracker = new PaginationProgressTracker({
      maxPages: 10,
      maxBytes: 10_000,
    });

    expect(
      tracker.observePage({
        requestCursor: null,
        nextCursor: "opaque-A",
        itemCount: 3,
        newItemCount: 3,
        byteCount: 500,
      }),
    ).toMatchObject({
      state: "ACTIVE",
      pagesObserved: 1,
      bytesObserved: 500,
      itemsObserved: 3,
      newItemsObserved: 3,
      terminalCursorObserved: false,
    });

    expect(
      tracker.observePage({
        requestCursor: "opaque-A",
        nextCursor: "opaque-B",
        itemCount: 2,
        newItemCount: 2,
        byteCount: 400,
      }),
    ).toMatchObject({
      state: "ACTIVE",
      pagesObserved: 2,
      distinctNonNullCursorsObserved: 2,
    });

    const proof = tracker.observePage({
      requestCursor: "opaque-B",
      nextCursor: null,
      itemCount: 1,
      newItemCount: 1,
      byteCount: 200,
    });

    expect(proof).toMatchObject({
      state: "COMPLETE",
      terminationReason: "SOURCE_EXHAUSTED",
      pagesObserved: 3,
      bytesObserved: 1_100,
      itemsObserved: 6,
      newItemsObserved: 6,
      distinctNonNullCursorsObserved: 2,
      terminalCursorObserved: true,
      repeatedCursorDetected: false,
      nonProgressDetected: false,
    });
    expect(proof.pageEvidence).toHaveLength(3);
    expect(
      paginationTerminationProven(proof),
    ).toBe(true);
  });

  it("allows an empty terminal page because termination itself is positive evidence", () => {
    const tracker = new PaginationProgressTracker({
      maxPages: 3,
      maxBytes: 1_000,
    });

    tracker.observePage({
      requestCursor: null,
      nextCursor: "opaque-A",
      itemCount: 1,
      newItemCount: 1,
      byteCount: 100,
    });

    const proof = tracker.observePage({
      requestCursor: "opaque-A",
      nextCursor: null,
      itemCount: 0,
      newItemCount: 0,
      byteCount: 25,
    });

    expect(proof).toMatchObject({
      state: "COMPLETE",
      terminationReason: "SOURCE_EXHAUSTED",
      newItemsObserved: 1,
      terminalCursorObserved: true,
    });
  });

  it("detects opaque cursor cycles regardless of token meaning", () => {
    const tracker = new PaginationProgressTracker({
      maxPages: 10,
      maxBytes: 10_000,
    });

    tracker.observePage({
      requestCursor: null,
      nextCursor: "opaque-A",
      itemCount: 1,
      newItemCount: 1,
      byteCount: 100,
    });
    tracker.observePage({
      requestCursor: "opaque-A",
      nextCursor: "opaque-B",
      itemCount: 1,
      newItemCount: 1,
      byteCount: 100,
    });

    const proof = tracker.observePage({
      requestCursor: "opaque-B",
      nextCursor: "opaque-A",
      itemCount: 1,
      newItemCount: 1,
      byteCount: 100,
    });

    expect(proof).toMatchObject({
      state: "INCOMPLETE",
      terminationReason: "REPEATED_CURSOR",
      repeatedCursorDetected: true,
      terminalCursorObserved: false,
      cursorCycle: {
        firstSeenAsRequestPage: 2,
        repeatedAsNextCursorPage: 3,
      },
    });
    expect(
      paginationTerminationProven(proof),
    ).toBe(false);
  });

  it("fails non-terminal pages that make no logical progress even when the opaque cursor changes", () => {
    const tracker = new PaginationProgressTracker({
      maxPages: 10,
      maxBytes: 10_000,
    });

    const proof = tracker.observePage({
      requestCursor: null,
      nextCursor: "different-token",
      itemCount: 5,
      newItemCount: 0,
      byteCount: 600,
    });

    expect(proof).toMatchObject({
      state: "INCOMPLETE",
      terminationReason: "NON_PROGRESS",
      nonProgressDetected: true,
      itemsObserved: 5,
      newItemsObserved: 0,
    });
  });

  it("fails a request-cursor chain mismatch rather than silently stitching unrelated pages", () => {
    const tracker = new PaginationProgressTracker({
      maxPages: 10,
      maxBytes: 10_000,
    });

    tracker.observePage({
      requestCursor: null,
      nextCursor: "expected-next",
      itemCount: 2,
      newItemCount: 2,
      byteCount: 200,
    });

    const proof = tracker.observePage({
      requestCursor: "wrong-cursor",
      nextCursor: null,
      itemCount: 1,
      newItemCount: 1,
      byteCount: 100,
    });

    expect(proof).toMatchObject({
      state: "INCOMPLETE",
      terminationReason: "CURSOR_CHAIN_MISMATCH",
      pagesObserved: 1,
      terminalCursorObserved: false,
    });
  });

  it("fails malformed page fields as INCOMPLETE evidence", () => {
    const tracker = new PaginationProgressTracker({
      maxPages: 10,
      maxBytes: 10_000,
    });

    const proof = tracker.observePage({
      requestCursor: null,
      nextCursor: "next",
      itemCount: 1,
      newItemCount: 2,
      byteCount: 100,
    });

    expect(proof).toMatchObject({
      state: "INCOMPLETE",
      terminationReason: "MALFORMED_PAGE",
      pagesObserved: 0,
    });
  });

  it("fails when the page bound is exhausted before a terminal cursor", () => {
    const tracker = new PaginationProgressTracker({
      maxPages: 2,
      maxBytes: 10_000,
    });

    tracker.observePage({
      requestCursor: null,
      nextCursor: "page-2",
      itemCount: 1,
      newItemCount: 1,
      byteCount: 100,
    });

    const proof = tracker.observePage({
      requestCursor: "page-2",
      nextCursor: "page-3-needed",
      itemCount: 1,
      newItemCount: 1,
      byteCount: 100,
    });

    expect(proof).toMatchObject({
      state: "INCOMPLETE",
      terminationReason: "PAGE_BOUND_EXHAUSTED",
      pagesObserved: 2,
      bytesObserved: 200,
    });
  });

  it("fails when the byte bound is exhausted before a terminal cursor", () => {
    const tracker = new PaginationProgressTracker({
      maxPages: 10,
      maxBytes: 200,
    });

    const proof = tracker.observePage({
      requestCursor: null,
      nextCursor: "needs-another-page",
      itemCount: 2,
      newItemCount: 2,
      byteCount: 200,
    });

    expect(proof).toMatchObject({
      state: "INCOMPLETE",
      terminationReason: "BYTE_BOUND_EXHAUSTED",
      pagesObserved: 1,
      bytesObserved: 200,
    });
  });

  it("fails pages that exceed the byte bound even if they claim terminal exhaustion", () => {
    const tracker = new PaginationProgressTracker({
      maxPages: 10,
      maxBytes: 100,
    });

    const proof = tracker.observePage({
      requestCursor: null,
      nextCursor: null,
      itemCount: 1,
      newItemCount: 1,
      byteCount: 101,
    });

    expect(proof).toMatchObject({
      state: "INCOMPLETE",
      terminationReason: "BYTE_BOUND_EXHAUSTED",
      terminalCursorObserved: false,
    });
  });

  it("records explicit malformed, uncertain, and aborted termination without silent success", () => {
    const malformed = new PaginationProgressTracker({
      maxPages: 2,
      maxBytes: 100,
    }).malformedPage("missing items array");
    expect(malformed).toMatchObject({
      state: "INCOMPLETE",
      terminationReason: "MALFORMED_PAGE",
      terminationDetail: "missing items array",
    });

    const uncertain = new PaginationProgressTracker({
      maxPages: 2,
      maxBytes: 100,
    }).upstreamEndedWithoutTerminal();
    expect(uncertain).toMatchObject({
      state: "INCOMPLETE",
      terminationReason: "UNCERTAIN_TERMINATION",
    });

    const aborted = new PaginationProgressTracker({
      maxPages: 2,
      maxBytes: 100,
    }).abort("operator cancelled acquisition");
    expect(aborted).toMatchObject({
      state: "INCOMPLETE",
      terminationReason: "ABORTED",
      terminationDetail: "operator cancelled acquisition",
    });
  });

  it("rejects mutation after COMPLETE or INCOMPLETE termination", () => {
    const complete = new PaginationProgressTracker({
      maxPages: 2,
      maxBytes: 100,
    });
    complete.observePage({
      requestCursor: null,
      nextCursor: null,
      itemCount: 0,
      newItemCount: 0,
      byteCount: 1,
    });

    expect(() =>
      complete.observePage({
        requestCursor: null,
        nextCursor: null,
        itemCount: 0,
        newItemCount: 0,
        byteCount: 1,
      }),
    ).toThrowError(PaginationProofError);

    const incomplete = new PaginationProgressTracker({
      maxPages: 2,
      maxBytes: 100,
    });
    incomplete.abort();

    expect(() =>
      incomplete.malformedPage("late mutation"),
    ).toThrowError(PaginationProofError);
  });

  it("validates pagination limits before acquisition starts", () => {
    expect(
      () =>
        new PaginationProgressTracker({
          maxPages: 0,
          maxBytes: 100,
        }),
    ).toThrowError(PaginationProofError);

    expect(
      () =>
        new PaginationProgressTracker({
          maxPages: 1,
          maxBytes: 0,
        }),
    ).toThrowError(PaginationProofError);
  });
});
