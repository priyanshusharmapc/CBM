import {
  describe,
  expect,
  it,
} from "vitest";

import {
  allRequiredVerificationPassed,
  verifyCandidateDerivatives,
} from "../../src/application/downstream-regeneration.js";
import {
  createOfficialExportFileMapSource,
  ingestOfficialOpenAiExport,
} from "../../src/ingest/official-export.js";
import {
  assessOfficialExportIngestion,
} from "../../src/ingest/source-trust.js";
import {
  buildRawNormalizedBaseline,
} from "../../src/render/raw-normalized-baseline.js";

function fixture(): string {
  return JSON.stringify([
    {
      id: "entrypoint-conv",
      conversation_id:
        "entrypoint-conv",
      title:
        "Production entrypoint import",
      create_time:
        1_700_000_000,
      update_time:
        1_700_000_010,
      current_node:
        "assistant",
      mapping: {
        root: {
          id: "root",
          message: null,
          parent: null,
          children: ["user"],
        },
        user: {
          id: "user",
          parent: "root",
          children: ["assistant"],
          message: {
            id: "msg-user",
            author: {
              role: "user",
              metadata: {},
            },
            create_time:
              1_700_000_000,
            content: {
              content_type:
                "multimodal_text",
              parts: [
                "Hello",
                {
                  content_type:
                    "file_attachment",
                  asset_pointer:
                    "file-service://asset-1",
                  name: "note.txt",
                  mime_type:
                    "text/plain",
                },
              ],
            },
          },
        },
        assistant: {
          id: "assistant",
          parent: "user",
          children: [],
          message: {
            id: "msg-assistant",
            author: {
              role:
                "assistant",
              metadata: {},
            },
            create_time:
              1_700_000_010,
            content: {
              content_type:
                "text",
              parts: ["Hi"],
            },
          },
        },
      },
    },
  ]);
}

describe(
  "production canonical admission verification",
  () => {
    it(
      "accepts the resolved-attachment official-export fixture through T038 T039 T040",
      async () => {
        const source =
          createOfficialExportFileMapSource(
            {
              "conversations.json":
                fixture(),
              "files/asset-1.txt":
                "attachment payload",
            },
            {
              kind:
                "extracted-folder",
              sourceRef:
                "production-verifier-fixture",
            },
          );
        try {
          const result =
            await ingestOfficialOpenAiExport(
              source,
            );
          expect(
            result.candidates,
          ).toHaveLength(1);
          const candidate =
            result.candidates[0]!;
          const assessment =
            assessOfficialExportIngestion(
              result,
            );
          expect(
            assessment,
          ).toMatchObject({
            trustClass:
              "structured-complete",
            completenessState:
              "COMPLETE",
          });

          const baseline =
            await buildRawNormalizedBaseline(
              {
                raw: {
                  authority:
                    "canonical-object",
                  value:
                    candidate.rawSource,
                },
                normalized:
                  candidate.normalized,
              },
            );
          const bundle =
            await verifyCandidateDerivatives(
              baseline,
              {
                trustClass:
                  assessment.trustClass,
                completenessState:
                  assessment
                    .completenessState,
                paginationProof:
                  null,
              },
            );

          if (
            !allRequiredVerificationPassed(
              bundle,
            )
          ) {
            const diagnostic = {
              core: {
                disposition:
                  bundle.core
                    .disposition,
                nonPass:
                  bundle.core.checks
                    .filter(
                      (check) =>
                        check.disposition !==
                        "pass",
                    ),
              },
              markdown: {
                disposition:
                  bundle.markdown
                    .disposition,
                nonPass:
                  bundle.markdown.checks
                    .filter(
                      (check) =>
                        check.disposition !==
                        "pass",
                    ),
              },
              docx: {
                disposition:
                  bundle.docx
                    .disposition,
                nonPass:
                  bundle.docx.checks
                    .filter(
                      (check) =>
                        check.disposition !==
                        "pass",
                    ),
              },
            };
            throw new Error(
              "production verifier fixture rejected:\n" +
                JSON.stringify(
                  diagnostic,
                  null,
                  2,
                ),
            );
          }

          expect(
            bundle.core
              .disposition,
          ).toBe("pass");
          expect(
            bundle.markdown
              .disposition,
          ).toBe("pass");
          expect(
            bundle.docx
              .disposition,
          ).toBe("pass");
        } finally {
          await source.close();
        }
      },
    );
  },
);
