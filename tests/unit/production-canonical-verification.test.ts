import {
  describe,
  expect,
  it,
} from "vitest";

import * as productionCanonicalEngine from "../../src/application/production-canonical-engine.js";
import {
  normalizeProviderExposedConversation,
  serializeNormalizedConversation,
} from "../../src/domain/normalized-content.js";
import {
  sha256Bytes,
} from "../../src/shared/sha256.js";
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
      "reconstructs accepted comparison evidence from persisted Normalized bytes instead of re-running current Raw normalization",
      () => {
        const rawValue = {
          id: "persisted-evidence",
          conversation_id: "persisted-evidence",
          title: "Persisted Evidence",
          current_node: "assistant",
          mapping: {
            assistant: {
              id: "assistant",
              parent: null,
              children: [],
              message: {
                id: "m1",
                author: { role: "assistant" },
                content: {
                  content_type: "text",
                  parts: [
                    "RAW WOULD NORMALIZE TO THIS DIFFERENT TEXT",
                  ],
                },
              },
            },
          },
        };
        const rawBytes = new TextEncoder().encode(
          JSON.stringify(rawValue) + "\n",
        );
        const persistedNormalized =
          normalizeProviderExposedConversation({
            conversationId: "persisted-evidence",
            messages: [
              {
                messageId: "m1",
                sourceRole: "assistant",
                content: [
                  {
                    type: "text",
                    text: "PERSISTED NORMALIZED SEMANTICS",
                  },
                ],
              },
            ],
          });
        const normalizedText =
          serializeNormalizedConversation(
            persistedNormalized,
          ) + "\n";
        const normalizedBytes =
          new TextEncoder().encode(
            normalizedText,
          );
        const rawSha256 =
          sha256Bytes(rawBytes);
        const normalizedSha256 =
          sha256Bytes(normalizedBytes);
        const reconstruct = (
          productionCanonicalEngine as unknown as {
            reconstructAcceptedCandidateFromPersistedEvidence?: (
              input: Readonly<Record<string, unknown>>,
            ) => {
              readonly normalized: typeof persistedNormalized;
              readonly normalizedJson: string;
              readonly normalizedSha256: string;
              readonly rawSha256: string;
            };
          }
        ).reconstructAcceptedCandidateFromPersistedEvidence;

        expect(reconstruct).toBeTypeOf("function");
        const accepted = reconstruct!({
          state: {
            conversationId: "persisted-evidence",
            displayTitle: "Persisted Evidence",
            currentRawSha256: rawSha256,
            currentNormalizedSha256: normalizedSha256,
            sourceFingerprint: rawSha256,
            sourceObservedAt:
              "2026-10-01T00:00:00.000Z",
            rawRelpath:
              "General/Persisted Evidence/Raw Conversation.json",
          },
          rawBytes,
          normalizedBytes,
          acceptedAttachments: [],
        });

        expect(
          accepted.normalized.messages[0]?.content[0],
        ).toMatchObject({
          kind: "text",
          text: "PERSISTED NORMALIZED SEMANTICS",
        });
        expect(
          accepted.normalizedJson,
        ).toBe(normalizedText);
        expect(
          accepted.normalizedSha256,
        ).toBe(normalizedSha256);
        expect(accepted.rawSha256).toBe(rawSha256);
      },
    );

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
