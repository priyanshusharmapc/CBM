import { describe, expect, it } from "vitest";
import { problemContextForSelection, problemInputForExecution } from "../../../src/application/problem-projection.js";

const inv = { projects: [
  { identity: { id: "g-p-fake1" }, displayNames: ["  ", " Fake Project One "] },
  { identity: { id: "g-p-blank" }, displayNames: ["   "] },
] } as never;
const sel = (o: Record<string, unknown> = {}) => ({ conversationId: "conv-fake-1", displayTitles: ["Fake Title"], scopes: ["general"], projectIds: [], selectionOrigin: "inventory", archiveRelpath: "General/Fake Title", ...o }) as never;
const fail = (msg: string, code: string | null = null) => ({ kind: "engine-failure", selection: sel(), errorCode: code, errorName: "Error", errorMessage: msg }) as never;
const res = (r: Record<string, unknown>) => ({ kind: "engine-result", selection: sel(), result: { comparisonDisposition: "POORER", verificationState: "PASS", outputState: "OK", indexState: "OK", evidenceIds: ["ev-1"], ...r } }) as never;

describe("R8 problem-projection (verified output)", () => {
  it("builds exact contexts for general, project and ambiguous selections", () => {
    expect(problemContextForSelection(sel(), inv)).toEqual({ conversationId: "conv-fake-1", conversationTitle: "Fake Title", scope: "general", projectId: null, projectName: null, archiveRelpath: "General/Fake Title" });
    expect(problemContextForSelection(sel({ scopes: ["projects"], projectIds: ["g-p-fake1"], displayTitles: [] }), inv)).toEqual({ conversationId: "conv-fake-1", conversationTitle: "conv-fake-1", scope: "project", projectId: "g-p-fake1", projectName: "Fake Project One", archiveRelpath: "General/Fake Title" });
    expect(problemContextForSelection(sel({ scopes: ["projects"], projectIds: ["g-p-blank"] }), inv).scope).toBe(null);
    expect(problemContextForSelection(sel({ scopes: ["projects"], projectIds: ["g-p-fake1", "g-p-blank"] }), inv).scope).toBe(null);
    expect(problemContextForSelection(sel({ scopes: ["general"], projectIds: ["g-p-fake1"] }), inv).scope).toBe(null);
  });
  it.each([
    ["Attachment download failed", "attachment-failure"],
    ["project_source read failed", "project-source-failure"],
    ["HTTP 503 from upstream", "conversation-http-5xx"],
    ["network fetch failed", "conversation-source-failure"],
    ["DOCX render threw", "conversion-verification-failure"],
    ["sha256 mismatch", "integrity-failure"],
    ["validator rejected", "archive-verification-failure"],
    ["safe replace lost lease", "filesystem-issue"],
    ["completely unknown", "archive-verification-failure"],
  ])("classifies engine failure %j as %s", (msg, cat) => {
    const p = problemInputForExecution(fail(msg), "run-1", "2026-10-14T00:00:00.000Z", inv, 2)!;
    expect(p.category).toBe(cat);
    expect([p.severity, p.state, p.retryEligible, p.attemptNumber, p.errorCode, p.retryState, p.httpStatus]).toEqual(["ERROR", "OPEN", true, 2, "Error", "eligible-after-review", null]);
  });
  it("prefers errorCode over errorName", () => {
    expect(problemInputForExecution(fail("x", "E_FAKE"), "r", "t", inv, 1)!.errorCode).toBe("E_FAKE");
  });
  it("maps terminal dispositions exactly", () => {
    const at = (r: Record<string, unknown>) => problemInputForExecution(res(r), "run-1", "t0", inv, 1);
    expect(at({ terminalDisposition: "COMMITTED" })).toBe(null);
    expect(at({ terminalDisposition: "UNCHANGED" })).toBe(null);
    expect(at({ terminalDisposition: "SKIPPED" })).toBe(null);
    const rej = at({ terminalDisposition: "REJECTED" })!;
    expect([rej.category, rej.severity, rej.state, rej.retryEligible, rej.errorCode, rej.errorMessage, rej.retryState, rej.evidenceIds]).toEqual(["protected-rejected-candidate", "WARNING", "BLOCKED", false, "REJECTED", "Candidate rejected: comparison POORER; verification PASS", null, ["ev-1"]]);
    const un = at({ terminalDisposition: "UNAVAILABLE" })!;
    expect([un.category, un.severity, un.state, un.retryState, un.errorCode]).toEqual(["conversation-source-failure", "WARNING", "DEFERRED", "deferred", "UNAVAILABLE"]);
    expect(at({ terminalDisposition: "FAILED", verificationState: "FAIL" })!.category).toBe("archive-verification-failure");
    expect(at({ terminalDisposition: "FAILED", outputState: "FAILED" })!.category).toBe("conversion-verification-failure");
    const fs = at({ terminalDisposition: "FAILED" })!;
    expect([fs.category, fs.errorMessage]).toEqual(["filesystem-issue", "Canonical object failed: output OK; index OK; verification PASS"]);
  });
  it.each([0, -1, 1.5, Number.NaN])("rejects attempt number %s", (n) => {
    expect(() => problemInputForExecution(fail("x"), "r", "t", inv, n)).toThrow("attemptNumber must be a positive safe integer");
  });
});
