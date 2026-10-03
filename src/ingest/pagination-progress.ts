export const PAGINATION_PROOF_SCHEMA_VERSION = 1 as const;

export type PaginationProofState =
  | "ACTIVE"
  | "COMPLETE"
  | "INCOMPLETE";

export type PaginationCompleteReason =
  | "SOURCE_EXHAUSTED";

export type PaginationIncompleteReason =
  | "REPEATED_CURSOR"
  | "CURSOR_CHAIN_MISMATCH"
  | "NON_PROGRESS"
  | "MALFORMED_PAGE"
  | "PAGE_BOUND_EXHAUSTED"
  | "BYTE_BOUND_EXHAUSTED"
  | "UNCERTAIN_TERMINATION"
  | "ABORTED";

export type PaginationTerminationReason =
  | PaginationCompleteReason
  | PaginationIncompleteReason
  | null;

export interface PaginationLimits {
  readonly maxPages: number;
  readonly maxBytes: number;
}

export interface PaginationPageObservation {
  readonly requestCursor: string | null;
  readonly nextCursor: string | null;
  readonly itemCount: number;
  /**
   * Number of newly discovered logical items on this page after the
   * caller's canonical identity/deduplication logic.
   *
   * A non-terminal page with zero newly discovered logical items is
   * non-progress even if the opaque provider cursor changes.
   */
  readonly newItemCount: number;
  readonly byteCount: number;
}

export interface PaginationPageEvidence {
  readonly pageNumber: number;
  readonly requestCursorPresent: boolean;
  readonly nextCursorPresent: boolean;
  readonly itemCount: number;
  readonly newItemCount: number;
  readonly byteCount: number;
  readonly cumulativeItems: number;
  readonly cumulativeNewItems: number;
  readonly cumulativeBytes: number;
}

export interface PaginationCursorCycleEvidence {
  readonly firstSeenAsRequestPage: number;
  readonly repeatedAsNextCursorPage: number;
}

export interface PaginationProof {
  readonly schemaVersion:
    typeof PAGINATION_PROOF_SCHEMA_VERSION;
  readonly state: PaginationProofState;
  readonly terminationReason:
    PaginationTerminationReason;
  readonly terminationDetail: string | null;
  readonly limits: PaginationLimits;
  readonly pagesObserved: number;
  readonly bytesObserved: number;
  readonly itemsObserved: number;
  readonly newItemsObserved: number;
  readonly distinctNonNullCursorsObserved: number;
  readonly terminalCursorObserved: boolean;
  readonly repeatedCursorDetected: boolean;
  readonly nonProgressDetected: boolean;
  readonly cursorCycle: PaginationCursorCycleEvidence | null;
  readonly pageEvidence: readonly PaginationPageEvidence[];
}

export class PaginationProofError extends Error {
  readonly code:
    | "INVALID_LIMIT"
    | "ALREADY_TERMINATED";

  constructor(
    code: PaginationProofError["code"],
    message: string,
  ) {
    super(message);
    this.name = "PaginationProofError";
    this.code = code;
  }
}

function positiveSafeInteger(
  value: number,
  label: string,
): number {
  if (
    !Number.isSafeInteger(value) ||
    value < 1
  ) {
    throw new PaginationProofError(
      "INVALID_LIMIT",
      label + " must be a positive safe integer",
    );
  }
  return value;
}

function validCount(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0
  );
}

function validCursor(
  value: unknown,
): value is string | null {
  return (
    value === null ||
    (typeof value === "string" &&
      value.length > 0)
  );
}

function cursorKey(value: string): string {
  return value;
}

export class PaginationProgressTracker {
  readonly #limits: PaginationLimits;
  readonly #pageEvidence: PaginationPageEvidence[] = [];
  readonly #requestCursorFirstSeenPage =
    new Map<string, number>();
  readonly #distinctCursors = new Set<string>();

  #state: PaginationProofState = "ACTIVE";
  #terminationReason:
    PaginationTerminationReason = null;
  #terminationDetail: string | null = null;
  #expectedRequestCursor: string | null;
  #pagesObserved = 0;
  #bytesObserved = 0;
  #itemsObserved = 0;
  #newItemsObserved = 0;
  #terminalCursorObserved = false;
  #repeatedCursorDetected = false;
  #nonProgressDetected = false;
  #cursorCycle:
    PaginationCursorCycleEvidence | null = null;

  constructor(
    limits: PaginationLimits,
    initialCursor: string | null = null,
  ) {
    this.#limits = Object.freeze({
      maxPages: positiveSafeInteger(
        limits.maxPages,
        "maxPages",
      ),
      maxBytes: positiveSafeInteger(
        limits.maxBytes,
        "maxBytes",
      ),
    });

    if (!validCursor(initialCursor)) {
      throw new PaginationProofError(
        "INVALID_LIMIT",
        "initialCursor must be null or non-empty string",
      );
    }

    this.#expectedRequestCursor = initialCursor;
    if (initialCursor !== null) {
      this.#distinctCursors.add(
        cursorKey(initialCursor),
      );
    }
  }

  get state(): PaginationProofState {
    return this.#state;
  }

  get expectedRequestCursor(): string | null {
    return this.#expectedRequestCursor;
  }

  observePage(
    observation: PaginationPageObservation,
  ): PaginationProof {
    this.#assertActive();

    if (
      !validCursor(observation.requestCursor) ||
      !validCursor(observation.nextCursor) ||
      !validCount(observation.itemCount) ||
      !validCount(observation.newItemCount) ||
      !validCount(observation.byteCount) ||
      observation.newItemCount >
        observation.itemCount
    ) {
      return this.#terminateIncomplete(
        "MALFORMED_PAGE",
        "page cursor/count fields are malformed",
      );
    }

    if (
      observation.requestCursor !==
      this.#expectedRequestCursor
    ) {
      return this.#terminateIncomplete(
        "CURSOR_CHAIN_MISMATCH",
        "page request cursor does not match the cursor expected from the prior page",
      );
    }

    const pageNumber = this.#pagesObserved + 1;

    if (observation.requestCursor !== null) {
      const key = cursorKey(
        observation.requestCursor,
      );
      this.#distinctCursors.add(key);
      if (
        !this.#requestCursorFirstSeenPage.has(key)
      ) {
        this.#requestCursorFirstSeenPage.set(
          key,
          pageNumber,
        );
      }
    }

    this.#pagesObserved = pageNumber;
    this.#bytesObserved += observation.byteCount;
    this.#itemsObserved += observation.itemCount;
    this.#newItemsObserved +=
      observation.newItemCount;

    this.#pageEvidence.push(
      Object.freeze({
        pageNumber,
        requestCursorPresent:
          observation.requestCursor !== null,
        nextCursorPresent:
          observation.nextCursor !== null,
        itemCount: observation.itemCount,
        newItemCount: observation.newItemCount,
        byteCount: observation.byteCount,
        cumulativeItems: this.#itemsObserved,
        cumulativeNewItems:
          this.#newItemsObserved,
        cumulativeBytes: this.#bytesObserved,
      }),
    );

    if (
      this.#pagesObserved > this.#limits.maxPages
    ) {
      return this.#terminateIncomplete(
        "PAGE_BOUND_EXHAUSTED",
        "observed page count exceeded the configured bound",
      );
    }

    if (
      this.#bytesObserved > this.#limits.maxBytes
    ) {
      return this.#terminateIncomplete(
        "BYTE_BOUND_EXHAUSTED",
        "observed byte count exceeded the configured bound",
      );
    }

    if (observation.nextCursor === null) {
      this.#terminalCursorObserved = true;
      this.#state = "COMPLETE";
      this.#terminationReason = "SOURCE_EXHAUSTED";
      this.#terminationDetail =
        "provider returned an explicit terminal cursor";
      this.#expectedRequestCursor = null;
      return this.proof();
    }

    const nextKey = cursorKey(
      observation.nextCursor,
    );
    this.#distinctCursors.add(nextKey);
    const firstSeen =
      this.#requestCursorFirstSeenPage.get(nextKey);
    if (firstSeen !== undefined) {
      this.#repeatedCursorDetected = true;
      this.#cursorCycle = Object.freeze({
        firstSeenAsRequestPage: firstSeen,
        repeatedAsNextCursorPage: pageNumber,
      });
      return this.#terminateIncomplete(
        "REPEATED_CURSOR",
        "next cursor repeats a cursor already used as a page request",
      );
    }

    if (observation.newItemCount === 0) {
      this.#nonProgressDetected = true;
      return this.#terminateIncomplete(
        "NON_PROGRESS",
        "non-terminal page produced no newly discovered logical items",
      );
    }

    if (
      this.#pagesObserved >=
      this.#limits.maxPages
    ) {
      return this.#terminateIncomplete(
        "PAGE_BOUND_EXHAUSTED",
        "another page is required but the configured page bound is exhausted",
      );
    }

    if (
      this.#bytesObserved >=
      this.#limits.maxBytes
    ) {
      return this.#terminateIncomplete(
        "BYTE_BOUND_EXHAUSTED",
        "another page is required but the configured byte bound is exhausted",
      );
    }

    this.#expectedRequestCursor =
      observation.nextCursor;
    return this.proof();
  }

  malformedPage(detail: string): PaginationProof {
    this.#assertActive();
    return this.#terminateIncomplete(
      "MALFORMED_PAGE",
      detail.trim().length > 0
        ? detail.trim()
        : "provider page is malformed",
    );
  }

  upstreamEndedWithoutTerminal(
    detail =
      "upstream ended without explicit pagination termination evidence",
  ): PaginationProof {
    this.#assertActive();
    return this.#terminateIncomplete(
      "UNCERTAIN_TERMINATION",
      detail,
    );
  }

  abort(
    detail = "pagination was aborted before terminal proof",
  ): PaginationProof {
    this.#assertActive();
    return this.#terminateIncomplete(
      "ABORTED",
      detail,
    );
  }

  proof(): PaginationProof {
    return Object.freeze({
      schemaVersion:
        PAGINATION_PROOF_SCHEMA_VERSION,
      state: this.#state,
      terminationReason: this.#terminationReason,
      terminationDetail: this.#terminationDetail,
      limits: this.#limits,
      pagesObserved: this.#pagesObserved,
      bytesObserved: this.#bytesObserved,
      itemsObserved: this.#itemsObserved,
      newItemsObserved: this.#newItemsObserved,
      distinctNonNullCursorsObserved:
        this.#distinctCursors.size,
      terminalCursorObserved:
        this.#terminalCursorObserved,
      repeatedCursorDetected:
        this.#repeatedCursorDetected,
      nonProgressDetected:
        this.#nonProgressDetected,
      cursorCycle: this.#cursorCycle,
      pageEvidence: Object.freeze([
        ...this.#pageEvidence,
      ]),
    });
  }

  #assertActive(): void {
    if (this.#state !== "ACTIVE") {
      throw new PaginationProofError(
        "ALREADY_TERMINATED",
        "pagination proof is already terminated",
      );
    }
  }

  #terminateIncomplete(
    reason: PaginationIncompleteReason,
    detail: string,
  ): PaginationProof {
    this.#state = "INCOMPLETE";
    this.#terminationReason = reason;
    this.#terminationDetail =
      detail.trim().length > 0
        ? detail.trim()
        : reason;
    return this.proof();
  }
}

export function paginationTerminationProven(
  proof: PaginationProof,
): boolean {
  return (
    proof.state === "COMPLETE" &&
    proof.terminationReason ===
      "SOURCE_EXHAUSTED" &&
    proof.terminalCursorObserved
  );
}
