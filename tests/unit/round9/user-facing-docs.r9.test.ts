import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { describeProjectSourceReadDisposition } from "../../../src/application/production-completion.js";
import { HUMAN_DOCUMENTS } from "../../../src/interop/archive-system/human-documents.js";

describe("Round 9 release-hardening user-facing disclosures", () => {
  it("keeps generated Archive System documents free of internal task and owner-release labels", () => {
    const archiveDocuments = Object.values(HUMAN_DOCUMENTS).join("\n");
    const readme = readFileSync(
      new URL("../../../README.md", import.meta.url),
      "utf8",
    );

    for (const text of [archiveDocuments, readme]) {
      expect(text).not.toMatch(/\bT\d{3}\b/u);
      expect(text).not.toMatch(/\bREQ-[A-Z]+-[0-9]+\b/u);
      expect(text).not.toMatch(/owner directive/iu);
      expect(text).not.toMatch(/\bREADY\b/u);
    }
  });

  it("labels a refused Project Source retained from an earlier verified run", () => {
    expect(
      describeProjectSourceReadDisposition({
        displayName: "requirements.pdf",
        providerRead: "refused",
        retainedVerified: true,
      }),
    ).toBe(
      'Project Source "requirements.pdf" was refused in the current run; it was verified in an earlier run and the retained local bytes were reverified.',
    );
  });
});
