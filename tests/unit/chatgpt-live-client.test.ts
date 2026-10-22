import { describe, expect, it } from "vitest";

import {
  ChatGptLiveClient,
  ChatGptLiveClientError,
} from "../../src/acquisition/chatgpt-live-client.js";
import {
  CentralRequestScheduler,
  createLiveChatGptRemoteRequestPermission,
} from "../../src/scheduler/request-scheduler.js";
import {
  REQUEST_TIMING_POLICY_VERSION,
  type RequestTimingPolicy,
} from "../../src/scheduler/request-timing.js";
import {
  authorizeManualResume,
  type ResumableRunSnapshot,
} from "../../src/application/manual-resume.js";
import type {
  PaginationProof,
} from "../../src/ingest/pagination-progress.js";

const IMMEDIATE_POLICY: RequestTimingPolicy =
  Object.freeze({
    version: REQUEST_TIMING_POLICY_VERSION,
    minimumStartSpacingMs: 0,
    jitterMaxMs: 0,
    phaseTimeouts: Object.freeze({
      inventoryMs: 60_000,
      conversationMs: 60_000,
      fileMs: 60_000,
    }),
    adaptiveSlowdownMaxLevel: 0,
    slowRequestFraction: 1,
  });

function scheduler(): CentralRequestScheduler {
  return new CentralRequestScheduler({
    timingPolicy: IMMEDIATE_POLICY,
    random: () => 0,
  });
}

function schedulerAt(
  nowIso: string,
): CentralRequestScheduler {
  const nowMs = Date.parse(nowIso);
  return new CentralRequestScheduler({
    timingPolicy: IMMEDIATE_POLICY,
    random: () => 0,
    timing: {
      nowMs: () => nowMs,
      nowIso: () => nowIso,
      setTimeout: (callback, delayMs) =>
        globalThis.setTimeout(callback, delayMs),
      clearTimeout: (handle) =>
        globalThis.clearTimeout(
          handle as ReturnType<typeof setTimeout>,
        ),
    },
  });
}

function jsonResponse(
  value: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(
    JSON.stringify(value),
    {
      status,
      headers: {
        "content-type":
          "application/json",
        ...headers,
      },
    },
  );
}

function detail(
  id: string,
): Record<string, unknown> {
  return {
    id,
    conversation_id: id,
    title: "Live " + id,
    create_time: 1_700_000_000,
    update_time: 1_700_000_010,
    current_node: "assistant",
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
            role: "assistant",
            metadata: {},
          },
          create_time:
            1_700_000_010,
          content: {
            content_type: "text",
            parts: ["Hi"],
          },
        },
      },
    },
  };
}

describe("signed-in ChatGPT live client", () => {
  it("uses a run-bound live permission, signed-in session, account headers, pagination, projects, and canonical detail conversion", async () => {
    const calls: Array<{
      readonly url: string;
      readonly headers: Headers;
      readonly credentials:
        RequestCredentials | undefined;
    }> = [];

    const fetchImpl: typeof fetch =
      async (
        input,
        init,
      ) => {
        const url =
          String(input);
        const headers =
          new Headers(init?.headers);
        calls.push({
          url,
          headers,
          credentials:
            init?.credentials,
        });

        if (
          url ===
          "/api/auth/session"
        ) {
          return jsonResponse({
            accessToken:
              "header.payload.signature",
          });
        }

        if (
          url.startsWith(
            "/backend-api/conversations?",
          )
        ) {
          const parsed =
            new URL(
              "https://chatgpt.test" +
                url,
            );
          const archived =
            parsed.searchParams.get(
              "is_archived",
            ) === "true";
          const starred =
            parsed.searchParams.get(
              "is_starred",
            ) === "true";
          const offset =
            Number(
              parsed.searchParams.get(
                "offset",
              ) ?? "0",
            );
          if (archived) {
            return jsonResponse({
              total: 1,
              items: [
                {
                  id: "archived-1",
                  title: "Archived",
                },
              ],
            });
          }
          if (starred) {
            return jsonResponse({
              total: 1,
              items: [
                {
                  id: "starred-1",
                  title: "Starred",
                },
              ],
            });
          }
          return jsonResponse({
            total: 2,
            items:
              offset === 0
                ? [
                    {
                      id: "general-1",
                      title: "General 1",
                    },
                  ]
                : [
                    {
                      id: "general-2",
                      title: "General 2",
                    },
                  ],
          });
        }

        if (
          url.startsWith(
            "/backend-api/gizmos/snorlax/sidebar?",
          )
        ) {
          return jsonResponse({
            items: [
              {
                id: "project-1",
                name: "Project One",
              },
            ],
            cursor: null,
          });
        }

        if (
          url.startsWith(
            "/backend-api/gizmos/project-1/conversations?",
          )
        ) {
          return jsonResponse({
            items: [
              {
                id: "project-conv-1",
                title:
                  "Project Conversation",
              },
            ],
            cursor: null,
          });
        }

        if (
          url ===
          "/backend-api/conversation/general-1"
        ) {
          return jsonResponse(
            detail("general-1"),
          );
        }

        throw new Error(
          "unexpected URL " + url,
        );
      };

    const requestScheduler =
      scheduler();
    const permission =
      createLiveChatGptRemoteRequestPermission({
        runId: "run-live-1",
        origin: "foreground-user",
      });
    const client =
      new ChatGptLiveClient({
        scheduler:
          requestScheduler,
        permission,
        fetchImpl,
        pageSize: 1,
      });

    await expect(
      client.session(),
    ).resolves.toMatchObject({
      authenticated: true,
    });

    const inventory =
      await client.inventory();
    expect(
      inventory.general.map(
        (item) => item.id,
      ),
    ).toEqual([
      "general-1",
      "general-2",
    ]);
    expect(
      inventory.archived.map(
        (item) => item.id,
      ),
    ).toEqual([
      "archived-1",
    ]);
    expect(
      inventory.archived[0]?.isArchived,
    ).toBe(true);
    expect(
      inventory.starred.map(
        (item) => item.id,
      ),
    ).toEqual([
      "starred-1",
    ]);
    expect(
      inventory.starred[0]?.isStarred,
    ).toBe(true);
    expect(
      inventory.projects.map(
        (item) => item.id,
      ),
    ).toEqual([
      "project-1",
    ]);
    expect(
      inventory.projectConversations
        .get("project-1")
        ?.map(
          (item) => item.id,
        ),
    ).toEqual([
      "project-conv-1",
    ]);
    expect(
      inventory.paginationProofs,
    ).toHaveLength(5);
    expect(
      inventory.paginationProofs.every(
        (proof) =>
          proof.state === "COMPLETE" &&
          proof.terminationReason ===
            "SOURCE_EXHAUSTED" &&
          proof.terminalCursorObserved,
      ),
    ).toBe(true);

    const candidate =
      await client.fetchCandidate(
        "general-1",
      );
    expect(
      candidate.identity.id,
    ).toBe("general-1");
    expect(
      candidate.producer.producerType,
    ).toBe("chatgpt-live-web");
    expect(
      candidate.normalized.messages,
    ).toHaveLength(2);
    expect(
      candidate.assetReferences,
    ).toEqual([
      expect.objectContaining({
        providerId: "asset-1",
        sourceEntryPath:
          "asset-1",
      }),
    ]);
    expect(
      candidate.diagnostics.some(
        (diagnostic) =>
          diagnostic.code ===
          "UNRESOLVED_ASSET_REFERENCE",
      ),
    ).toBe(false);

    const backendCalls =
      calls.filter((call) =>
        call.url.startsWith(
          "/backend-api/",
        ),
      );
    expect(
      backendCalls.length,
    ).toBeGreaterThan(0);
    for (
      const call of backendCalls
    ) {
      expect(
        call.headers.get(
          "authorization",
        ),
      ).toBe(
        "Bearer header.payload.signature",
      );
      expect(
        call.credentials,
      ).toBe("include");
    }

    expect(
      requestScheduler.snapshot()
        .maxObservedRunning,
    ).toBe(1);
    expect(
      requestScheduler.snapshot()
        .totalAdmissions,
    ).toBe(calls.length);
    requestScheduler.dispose();
  });

  it("discovers nested Project identity and attached Project Source files from the sidebar payload", async () => {
    const fetchImpl: typeof fetch =
      async (input) => {
        const url = String(input);
        if (url === "/api/auth/session") {
          return jsonResponse({
            accessToken: "project-source-token",
          });
        }
        if (
          url.startsWith(
            "/backend-api/gizmos/snorlax/sidebar?",
          )
        ) {
          return jsonResponse({
            items: [
              {
                gizmo: {
                  gizmo: {
                    id: "g-p-project-1",
                    display: {
                      name: "Project One",
                    },
                  },
                  files: [
                    {
                      file_id: "file-source-1",
                      name: "requirements.pdf",
                      type: "application/pdf",
                      size: 1234,
                    },
                  ],
                },
              },
            ],
            cursor: null,
          });
        }
        if (
          url.startsWith(
            "/backend-api/gizmos/g-p-project-1/conversations?",
          )
        ) {
          return jsonResponse({
            items: [],
            cursor: null,
          });
        }
        throw new Error(
          "unexpected URL " + url,
        );
      };

    const requestScheduler = scheduler();
    const client = new ChatGptLiveClient({
      scheduler: requestScheduler,
      permission:
        createLiveChatGptRemoteRequestPermission({
          runId: "run-project-source",
          origin: "foreground-user",
        }),
      fetchImpl,
    });

    const inventory =
      await client.inventory([
        "projects",
      ]);
    expect(inventory.projects).toEqual([
      expect.objectContaining({
        id: "g-p-project-1",
        name: "Project One",
        files: [
          {
            id: "file-source-1",
            name: "requirements.pdf",
            mimeType: "application/pdf",
            byteSize: 1234,
          },
        ],
      }),
    ]);
    requestScheduler.dispose();
  });

  it("rejects malformed general inventory envelopes before recording source exhaustion", async () => {
    const fetchImpl: typeof fetch =
      async (input) => {
        const url = String(input);
        if (url === "/api/auth/session") {
          return jsonResponse({ accessToken: "token" });
        }
        if (url.startsWith("/backend-api/conversations?")) {
          return jsonResponse({ error: "unexpected payload" });
        }
        throw new Error("unexpected URL " + url);
      };

    const requestScheduler = scheduler();
    const client = new ChatGptLiveClient({
      scheduler: requestScheduler,
      permission: createLiveChatGptRemoteRequestPermission({
        runId: "run-malformed-general",
        origin: "foreground-user",
      }),
      fetchImpl,
    });

    const proofs: PaginationProof[] = [];
    await expect(
      client.listGeneralConversations({}, proofs),
    ).rejects.toMatchObject({
      code: "INVALID_RESPONSE",
    });
    expect(proofs[0]).toMatchObject({
      state: "INCOMPLETE",
    });
    requestScheduler.dispose();
  });

  it("rejects malformed project conversation envelopes before recording source exhaustion", async () => {
    const fetchImpl: typeof fetch =
      async (input) => {
        const url = String(input);
        if (url === "/api/auth/session") {
          return jsonResponse({ accessToken: "token" });
        }
        if (url.startsWith("/backend-api/gizmos/project-1/conversations?")) {
          return jsonResponse({ error: "unexpected payload" });
        }
        throw new Error("unexpected URL " + url);
      };

    const requestScheduler = scheduler();
    const client = new ChatGptLiveClient({
      scheduler: requestScheduler,
      permission: createLiveChatGptRemoteRequestPermission({
        runId: "run-malformed-project",
        origin: "foreground-user",
      }),
      fetchImpl,
    });

    const proofs: PaginationProof[] = [];
    await expect(
      client.listProjectConversations("project-1", proofs),
    ).rejects.toMatchObject({
      code: "INVALID_RESPONSE",
    });
    expect(proofs[0]).toMatchObject({
      state: "INCOMPLETE",
    });
    requestScheduler.dispose();
  });

  it("fails closed when offset pagination returns a non-terminal page with no new logical items", async () => {
    const fetchImpl: typeof fetch =
      async (input) => {
        const url =
          String(input);
        if (
          url ===
          "/api/auth/session"
        ) {
          return jsonResponse({
            accessToken: "token",
          });
        }
        if (
          url.startsWith(
            "/backend-api/conversations?",
          )
        ) {
          const parsed =
            new URL(
              "https://chatgpt.test" +
                url,
            );
          const offset =
            Number(
              parsed.searchParams.get(
                "offset",
              ) ?? "0",
            );
          return jsonResponse({
            total: 2,
            items: [
              {
                id:
                  offset === 0
                    ? "duplicate-1"
                    : "duplicate-1",
                title: "Duplicate",
              },
            ],
          });
        }
        throw new Error(
          "unexpected URL " + url,
        );
      };

    const requestScheduler =
      scheduler();
    const client =
      new ChatGptLiveClient({
        scheduler:
          requestScheduler,
        permission:
          createLiveChatGptRemoteRequestPermission({
            runId:
              "run-pagination-non-progress",
            origin:
              "foreground-user",
          }),
        fetchImpl,
        pageSize: 1,
      });

    await expect(
      client.listGeneralConversations(),
    ).rejects.toMatchObject({
      code: "PAGINATION_LIMIT",
    });
    requestScheduler.dispose();
  });

  it("deduplicates concurrent initial session requests across inventory scopes", async () => {
    let sessionCalls = 0;
    const calls: string[] = [];
    const fetchImpl: typeof fetch =
      async (input) => {
        const url =
          String(input);
        calls.push(url);
        if (
          url ===
          "/api/auth/session"
        ) {
          sessionCalls += 1;
          return jsonResponse({
            accessToken:
              "shared-session-token",
          });
        }
        if (
          url.startsWith(
            "/backend-api/conversations?",
          )
        ) {
          return jsonResponse({
            total: 0,
            items: [],
          });
        }
        if (
          url.startsWith(
            "/backend-api/gizmos/snorlax/sidebar?",
          )
        ) {
          return jsonResponse({
            items: [],
            cursor: null,
          });
        }
        throw new Error(
          "unexpected URL " + url,
        );
      };

    const requestScheduler =
      scheduler();
    const client =
      new ChatGptLiveClient({
        scheduler:
          requestScheduler,
        permission:
          createLiveChatGptRemoteRequestPermission({
            runId:
              "run-concurrent-session",
            origin:
              "foreground-user",
          }),
        fetchImpl,
      });

    await client.inventory([
      "general",
      "archived",
      "starred",
      "projects",
    ]);

    expect(sessionCalls).toBe(1);
    expect(
      calls.filter(
        (url) =>
          url ===
          "/api/auth/session",
      ),
    ).toHaveLength(1);
    expect(
      requestScheduler.snapshot()
        .totalAdmissions,
    ).toBe(5);
    requestScheduler.dispose();
  });

  it("requests only the persisted inventory scopes selected for a scan", async () => {
    const calls: string[] = [];
    const fetchImpl: typeof fetch =
      async (input) => {
        const url = String(input);
        calls.push(url);
        if (url === "/api/auth/session") {
          return jsonResponse({
            accessToken: "token",
          });
        }
        if (
          url.startsWith(
            "/backend-api/conversations?",
          )
        ) {
          const parsed =
            new URL(
              "https://chatgpt.test" +
                url,
            );
          const starred =
            parsed.searchParams.get(
              "is_starred",
            ) === "true";
          return jsonResponse({
            total: 1,
            items: [
              {
                id: starred
                  ? "starred-only"
                  : "general-only",
                title: starred
                  ? "Starred"
                  : "General",
                is_starred: starred,
              },
            ],
          });
        }
        throw new Error(
          "unexpected URL " + url,
        );
      };

    const requestScheduler =
      scheduler();
    const client =
      new ChatGptLiveClient({
        scheduler:
          requestScheduler,
        permission:
          createLiveChatGptRemoteRequestPermission({
            runId:
              "run-scope-filter",
            origin:
              "foreground-user",
          }),
        fetchImpl,
      });

    const inventory =
      await client.inventory([
        "general",
        "starred",
      ]);
    expect(
      inventory.general.map(
        (item) => item.id,
      ),
    ).toEqual([
      "general-only",
    ]);
    expect(
      inventory.starred.map(
        (item) => item.id,
      ),
    ).toEqual([
      "starred-only",
    ]);
    expect(inventory.archived).toEqual([]);
    expect(inventory.projects).toEqual([]);
    expect(
      inventory.projectConversations.size,
    ).toBe(0);
    expect(
      calls.some((url) =>
        url.includes(
          "is_archived=true",
        ),
      ),
    ).toBe(false);
    expect(
      calls.some((url) =>
        url.includes(
          "/backend-api/gizmos/",
        ),
      ),
    ).toBe(false);
    requestScheduler.dispose();
  });

  it("refreshes the in-memory session once on 401 without exposing a bypass path", async () => {
    let sessionCalls = 0;
    let detailCalls = 0;
    const fetchImpl: typeof fetch =
      async (
        input,
      ) => {
        const url =
          String(input);
        if (
          url ===
          "/api/auth/session"
        ) {
          sessionCalls += 1;
          return jsonResponse({
            accessToken:
              "token-" +
              String(
                sessionCalls,
              ),
          });
        }
        if (
          url ===
          "/backend-api/conversation/conv-1"
        ) {
          detailCalls += 1;
          return detailCalls === 1
            ? jsonResponse(
                { error: "expired" },
                401,
              )
            : jsonResponse(
                detail("conv-1"),
              );
        }
        throw new Error(
          "unexpected URL " + url,
        );
      };

    const requestScheduler =
      scheduler();
    const client =
      new ChatGptLiveClient({
        scheduler:
          requestScheduler,
        permission:
          createLiveChatGptRemoteRequestPermission({
            runId:
              "run-auth-refresh",
            origin:
              "foreground-user",
          }),
        fetchImpl,
      });

    await expect(
      client.fetchConversation(
        "conv-1",
      ),
    ).resolves.toMatchObject({
      id: "conv-1",
    });
    expect(sessionCalls).toBe(2);
    expect(detailCalls).toBe(2);
    requestScheduler.dispose();
  });

  it("surfaces 429 and malformed detail as bounded typed failures", async () => {
    const requestScheduler =
      scheduler();
    let mode:
      "rate-limit" |
      "malformed" =
      "rate-limit";
    const fetchImpl: typeof fetch =
      async (input) => {
        const url =
          String(input);
        if (
          url ===
          "/api/auth/session"
        ) {
          return jsonResponse({
            accessToken: "token",
          });
        }
        if (mode === "rate-limit") {
          return jsonResponse(
            { error: "slow down" },
            429,
            {
              "retry-after": "3",
            },
          );
        }
        return jsonResponse({
          id: "conv-2",
          current_node:
            "assistant",
        });
      };

    const client =
      new ChatGptLiveClient({
        scheduler:
          requestScheduler,
        permission:
          createLiveChatGptRemoteRequestPermission({
            runId:
              "run-failures",
            origin:
              "foreground-user",
          }),
        fetchImpl,
      });

    await expect(
      client.fetchConversation(
        "conv-2",
      ),
    ).rejects.toMatchObject({
      code: "HTTP_ERROR",
      status: 429,
      retryAfter: "3",
    });

    mode = "malformed";
    await expect(
      client.fetchConversation(
        "conv-2",
      ),
    ).rejects.toBeInstanceOf(
      ChatGptLiveClientError,
    );
    await expect(
      client.fetchConversation(
        "conv-2",
      ),
    ).rejects.toMatchObject({
      code: "INVALID_RESPONSE",
    });

    requestScheduler.dispose();
  });

  it("forwards a branded explicit Manual Resume authorization into scheduler admission", async () => {
    const run: ResumableRunSnapshot =
      Object.freeze({
        schemaVersion: 1,
        runId: "run-live-resume",
        mode: "incremental-sync",
        runStatus: "RUNNING",
        startedAt:
          "2026-10-07T05:10:00.000Z",
        lastActivityAt:
          "2026-10-07T05:11:00.000Z",
        scopeJson:
          '{"selectedConversationIds":["conv-resume"]}',
        settingsFingerprint:
          "settings-resume",
        archiveBaseGeneration: 3,
        archiveFinalGeneration: null,
        summaryRelpath: null,
        forensicManifestRelpath: null,
        destination:
          "Disposable Resume",
        counts: {
          total: 1,
          completed: 0,
          failed: 0,
          pending: 1,
        },
        items: Object.freeze([
          Object.freeze({
            conversationId:
              "conv-resume",
            status: "PENDING",
            candidateClass: null,
            attemptCount: 0,
            errorCode: null,
            commitId: null,
            classification:
              "pending" as const,
          }),
        ]),
        archiveHealth: {
          valid: true,
          quickCheck: "ok",
          foreignKeyIssueCount: 0,
          foreignKeysEnabled: true,
          schemaVersion: 1,
          archiveStateCount: 1,
        },
        remoteAdmission:
          "BLOCKED_UNTIL_EXPLICIT_USER_ACTION",
        localSafeStatePreserved:
          true,
      });
    const authorization =
      authorizeManualResume(
        run,
        {
          action: "resume",
          origin:
            "foreground-user",
          runId: run.runId,
          interactionId:
            "resume-interaction-1",
          issuedAt:
            "2026-10-07T05:12:00.000Z",
        },
      );
    const requestScheduler =
      schedulerAt(
        "2026-10-07T05:13:30.000Z",
      );
    let called = 0;
    const client =
      new ChatGptLiveClient({
        scheduler:
          requestScheduler,
        permission:
          createLiveChatGptRemoteRequestPermission({
            runId: run.runId,
            origin:
              "foreground-user",
          }),
        resume: {
          runId: run.runId,
          authorization,
        },
        fetchImpl: async (
          input,
        ) => {
          called += 1;
          expect(
            String(input),
          ).toBe(
            "/api/auth/session",
          );
          return jsonResponse({
            accessToken: "token",
          });
        },
      });

    await expect(
      client.session(),
    ).resolves.toMatchObject({
      authenticated: true,
    });
    expect(called).toBe(1);
    expect(
      requestScheduler.snapshot()
        .succeeded,
    ).toBe(1);

    const secondAuthorization =
      authorizeManualResume(
        run,
        {
          action: "resume",
          origin:
            "foreground-user",
          runId: run.runId,
          interactionId:
            "resume-interaction-2",
          issuedAt:
            "2026-10-07T05:13:00.000Z",
        },
      );
    const secondClient =
      new ChatGptLiveClient({
        scheduler:
          requestScheduler,
        permission:
          createLiveChatGptRemoteRequestPermission({
            runId: run.runId,
            origin:
              "foreground-user",
          }),
        resume: {
          runId: run.runId,
          authorization:
            secondAuthorization,
        },
        fetchImpl: async (
          input,
        ) => {
          called += 1;
          expect(
            String(input),
          ).toBe(
            "/api/auth/session",
          );
          return jsonResponse({
            accessToken: "token",
          });
        },
      });

    await expect(
      secondClient.session(),
    ).resolves.toMatchObject({
      authenticated: true,
    });
    expect(called).toBe(2);
    expect(
      requestScheduler.snapshot()
        .succeeded,
    ).toBe(2);
    requestScheduler.dispose();
  });

  it("does not reclassify session establishment failure as a retryable inventory-page failure", async () => {
    let sessionCalls = 0;
    let nowMs = 0;
    const waits: number[] = [];
    const requestScheduler = scheduler();
    const client = new ChatGptLiveClient({
      scheduler: requestScheduler,
      permission:
        createLiveChatGptRemoteRequestPermission({
          runId: "run-session-failure-boundary",
          origin: "foreground-user",
        }),
      retryPolicy: Object.freeze({
        version: 1 as const,
        immediateRetryCount: 2,
        lateRetryRounds: 2,
        default429CooldownMs: 60_000,
        lateRetryDelayMs: 30_000,
      }),
      retryTiming: {
        nowMs: () => nowMs,
        nowIso: () =>
          new Date(nowMs).toISOString(),
        setTimeout: (callback, delayMs) => {
          waits.push(delayMs);
          nowMs += delayMs;
          queueMicrotask(callback);
          return Symbol("retry-wait");
        },
        clearTimeout: () => undefined,
      },
      fetchImpl: async (input) => {
        const url = String(input);
        if (url === "/api/auth/session") {
          sessionCalls += 1;
          return jsonResponse(
            { error: "session unavailable" },
            503,
          );
        }
        throw new Error(
          "inventory endpoint must not be reached when session establishment fails",
        );
      },
    });

    await expect(
      client.inventory(["general"]),
    ).rejects.toMatchObject({
      code: "HTTP_ERROR",
      status: 503,
      path: "/api/auth/session",
    });
    expect(sessionCalls).toBe(1);
    expect(waits).toEqual([]);
    requestScheduler.dispose();
  });

  it("does not reclassify session establishment failure as a retryable file failure", async () => {
    let sessionCalls = 0;
    let nowMs = 0;
    const waits: number[] = [];
    const requestScheduler = scheduler();
    const client = new ChatGptLiveClient({
      scheduler: requestScheduler,
      permission:
        createLiveChatGptRemoteRequestPermission({
          runId: "run-file-session-failure-boundary",
          origin: "foreground-user",
        }),
      retryPolicy: Object.freeze({
        version: 1 as const,
        immediateRetryCount: 2,
        lateRetryRounds: 2,
        default429CooldownMs: 60_000,
        lateRetryDelayMs: 30_000,
      }),
      retryTiming: {
        nowMs: () => nowMs,
        nowIso: () =>
          new Date(nowMs).toISOString(),
        setTimeout: (callback, delayMs) => {
          waits.push(delayMs);
          nowMs += delayMs;
          queueMicrotask(callback);
          return Symbol("retry-wait");
        },
        clearTimeout: () => undefined,
      },
      fetchImpl: async (input) => {
        const url = String(input);
        if (url === "/api/auth/session") {
          sessionCalls += 1;
          return jsonResponse(
            { error: "session unavailable" },
            503,
          );
        }
        throw new Error(
          "file endpoint must not be reached when session establishment fails",
        );
      },
    });

    await expect(
      client.downloadFile({
        fileId: "asset-session-failure",
      }),
    ).rejects.toMatchObject({
      code: "HTTP_ERROR",
      status: 503,
      path: "/api/auth/session",
    });
    expect(sessionCalls).toBe(1);
    expect(waits).toEqual([]);
    requestScheduler.dispose();
  });

  it("retries retryable inventory listing failures under one bounded policy", async () => {
    let listingCalls = 0;
    const requestScheduler = scheduler();
    const client = new ChatGptLiveClient({
      scheduler: requestScheduler,
      permission:
        createLiveChatGptRemoteRequestPermission({
          runId: "run-inventory-retry",
          origin: "foreground-user",
        }),
      retryPolicy: Object.freeze({
        version: 1 as const,
        immediateRetryCount: 1,
        lateRetryRounds: 0,
        default429CooldownMs: 1,
        lateRetryDelayMs: 1,
      }),
      fetchImpl: async (input) => {
        const url = String(input);
        if (url === "/api/auth/session") {
          return jsonResponse({
            accessToken: "token",
          });
        }
        if (
          url.startsWith(
            "/backend-api/conversations?",
          )
        ) {
          listingCalls += 1;
          return listingCalls === 1
            ? jsonResponse(
                { error: "retry" },
                503,
              )
            : jsonResponse({
                total: 0,
                items: [],
              });
        }
        throw new Error(
          "unexpected URL " + url,
        );
      },
    });

    await expect(
      client.inventory(["general"]),
    ).resolves.toMatchObject({
      general: [],
    });
    expect(listingCalls).toBe(2);
    requestScheduler.dispose();
  });

  it("fails closed when provider total remains unmet but a later offset page is empty", async () => {
    let listingCalls = 0;
    const requestScheduler = scheduler();
    const client = new ChatGptLiveClient({
      scheduler: requestScheduler,
      permission:
        createLiveChatGptRemoteRequestPermission({
          runId: "run-empty-page-total",
          origin: "foreground-user",
        }),
      fetchImpl: async (input) => {
        const url = String(input);
        if (url === "/api/auth/session") {
          return jsonResponse({
            accessToken: "token",
          });
        }
        if (
          url.startsWith(
            "/backend-api/conversations?",
          )
        ) {
          listingCalls += 1;
          return listingCalls === 1
            ? jsonResponse({
                total: 2,
                items: [
                  {
                    id: "one",
                    title: "One",
                  },
                ],
              })
            : jsonResponse({
                total: 2,
                items: [],
              });
        }
        throw new Error(
          "unexpected URL " + url,
        );
      },
      pageSize: 1,
    });

    await expect(
      client.inventory(["general"]),
    ).rejects.toMatchObject({
      code: "INVALID_RESPONSE",
    });
    expect(listingCalls).toBe(2);
    requestScheduler.dispose();
  });

  it("carries attachment throttling cooldown into the next provider operation", async () => {
    let nowMs = 0;
    const waits: number[] = [];
    let fileCalls = 0;
    let listingCalls = 0;
    const requestScheduler = scheduler();
    const client = new ChatGptLiveClient({
      scheduler: requestScheduler,
      permission:
        createLiveChatGptRemoteRequestPermission({
          runId: "run-file-cooldown",
          origin: "foreground-user",
        }),
      retryPolicy: Object.freeze({
        version: 1 as const,
        immediateRetryCount: 0,
        lateRetryRounds: 0,
        default429CooldownMs: 60_000,
        lateRetryDelayMs: 1,
      }),
      retryTiming: {
        nowMs: () => nowMs,
        nowIso: () =>
          new Date(nowMs).toISOString(),
        setTimeout: (callback, delayMs) => {
          waits.push(delayMs);
          nowMs += delayMs;
          queueMicrotask(callback);
          return Symbol("retry-wait");
        },
        clearTimeout: () => undefined,
      },
      fetchImpl: async (input) => {
        const url = String(input);
        if (url === "/api/auth/session") {
          return jsonResponse({
            accessToken: "token",
          });
        }
        if (
          url ===
          "/backend-api/files/cooldown-asset/download"
        ) {
          fileCalls += 1;
          return jsonResponse(
            { error: "throttled" },
            429,
            { "retry-after": "0.05" },
          );
        }
        if (
          url.startsWith(
            "/backend-api/conversations?",
          )
        ) {
          listingCalls += 1;
          return jsonResponse({
            total: 0,
            items: [],
          });
        }
        throw new Error(
          "unexpected URL " + url,
        );
      },
    });

    await expect(
      client.downloadFile({
        fileId: "cooldown-asset",
      }),
    ).rejects.toMatchObject({
      status: 429,
    });
    expect(fileCalls).toBe(1);
    expect(waits).toEqual([]);

    await expect(
      client.inventory(["general"]),
    ).resolves.toMatchObject({
      general: [],
    });
    expect(waits).toEqual([50]);
    expect(listingCalls).toBe(1);
    requestScheduler.dispose();
  });

  it("retries provider file throttling before surfacing an attachment failure", async () => {
    let fileCalls = 0;
    const requestScheduler = scheduler();
    const client = new ChatGptLiveClient({
      scheduler: requestScheduler,
      permission:
        createLiveChatGptRemoteRequestPermission({
          runId: "run-file-retry",
          origin: "foreground-user",
        }),
      retryPolicy: Object.freeze({
        version: 1 as const,
        immediateRetryCount: 0,
        lateRetryRounds: 1,
        default429CooldownMs: 1,
        lateRetryDelayMs: 1,
      }),
      fetchImpl: async (input) => {
        const url = String(input);
        if (url === "/api/auth/session") {
          return jsonResponse({
            accessToken: "token",
          });
        }
        if (
          url ===
          "/backend-api/files/asset-retry/download"
        ) {
          fileCalls += 1;
          return fileCalls === 1
            ? jsonResponse(
                { error: "throttled" },
                429,
                { "retry-after": "0" },
              )
            : new Response(
                new Uint8Array([1, 2, 3]),
                {
                  status: 200,
                  headers: {
                    "content-type":
                      "application/octet-stream",
                  },
                },
              );
        }
        throw new Error(
          "unexpected URL " + url,
        );
      },
    });

    await expect(
      client.downloadFile({
        fileId: "asset-retry",
      }),
    ).resolves.toEqual(
      new Uint8Array([1, 2, 3]),
    );
    expect(fileCalls).toBe(2);
    requestScheduler.dispose();
  });

  it("retries throttled signed download URLs within the shared file retry policy", async () => {
    let directCalls = 0;
    let signedCalls = 0;
    const requestScheduler = scheduler();
    const client = new ChatGptLiveClient({
      scheduler: requestScheduler,
      permission:
        createLiveChatGptRemoteRequestPermission({
          runId: "run-signed-file-retry",
          origin: "foreground-user",
        }),
      retryPolicy: Object.freeze({
        version: 1 as const,
        immediateRetryCount: 0,
        lateRetryRounds: 1,
        default429CooldownMs: 1,
        lateRetryDelayMs: 1,
      }),
      fetchImpl: async (input) => {
        const url = String(input);
        if (url === "/api/auth/session") {
          return jsonResponse({
            accessToken: "token",
          });
        }
        if (
          url ===
          "/backend-api/files/asset-signed/download"
        ) {
          directCalls += 1;
          return jsonResponse({
            download_url:
              "https://files.example.test/signed",
          });
        }
        if (
          url ===
          "https://files.example.test/signed"
        ) {
          signedCalls += 1;
          return signedCalls === 1
            ? new Response(
                "throttled",
                {
                  status: 429,
                  headers: {
                    "retry-after": "0",
                  },
                },
              )
            : new Response(
                new Uint8Array([7, 8, 9]),
                { status: 200 },
              );
        }
        throw new Error(
          "unexpected URL " + url,
        );
      },
    });

    await expect(
      client.downloadFile({
        fileId: "asset-signed",
      }),
    ).resolves.toEqual(
      new Uint8Array([7, 8, 9]),
    );
    expect(directCalls).toBe(1);
    expect(signedCalls).toBe(2);
    requestScheduler.dispose();
  });

  it("does not continue sibling inventory scopes after one scope fails", async () => {
    const listingCalls: string[] = [];
    const requestScheduler = scheduler();
    const client = new ChatGptLiveClient({
      scheduler: requestScheduler,
      permission:
        createLiveChatGptRemoteRequestPermission({
          runId: "run-inventory-sibling-stop",
          origin: "foreground-user",
        }),
      retryPolicy: Object.freeze({
        version: 1 as const,
        immediateRetryCount: 0,
        lateRetryRounds: 0,
        default429CooldownMs: 1,
        lateRetryDelayMs: 1,
      }),
      fetchImpl: async (input) => {
        const url = String(input);
        if (url === "/api/auth/session") {
          return jsonResponse({
            accessToken: "token",
          });
        }
        if (
          url.startsWith(
            "/backend-api/conversations?",
          )
        ) {
          const parsed = new URL(
            "https://chatgpt.test" + url,
          );
          const archived =
            parsed.searchParams.get(
              "is_archived",
            );
          listingCalls.push(
            archived ?? "missing",
          );
          if (archived === "false") {
            return jsonResponse(
              { error: "general failed" },
              503,
            );
          }
          return jsonResponse({
            total: 0,
            items: [],
          });
        }
        throw new Error(
          "unexpected URL " + url,
        );
      },
    });

    await expect(
      client.inventory([
        "general",
        "archived",
      ]),
    ).rejects.toMatchObject({
      status: 503,
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(listingCalls).toEqual([
      "false",
    ]);
    requestScheduler.dispose();
  });

  it("keeps scheduler occupancy through provider response body consumption", async () => {
    let releaseBody!: () => void;
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode('{"accessToken":"'),
        );
        releaseBody = () => {
          controller.enqueue(
            encoder.encode('token"}'),
          );
          controller.close();
        };
      },
    });
    const requestScheduler = scheduler();
    const client = new ChatGptLiveClient({
      scheduler: requestScheduler,
      permission:
        createLiveChatGptRemoteRequestPermission({
          runId: "run-body-occupancy",
          origin: "foreground-user",
        }),
      fetchImpl: async () =>
        new Response(body, {
          status: 200,
          headers: {
            "content-type": "application/json",
          },
        }),
    });

    const pending = client.session();
    await Promise.resolve();
    await Promise.resolve();
    expect(
      requestScheduler.snapshot().running,
    ).toBe(1);
    expect(
      requestScheduler.snapshot().succeeded,
    ).toBe(0);

    releaseBody();
    await expect(pending).resolves.toMatchObject({
      authenticated: true,
    });
    expect(
      requestScheduler.snapshot().running,
    ).toBe(0);
    expect(
      requestScheduler.snapshot().succeeded,
    ).toBe(1);
    requestScheduler.dispose();
  });

  it("records non-success HTTP responses as scheduler failures", async () => {
    const requestScheduler = scheduler();
    const client = new ChatGptLiveClient({
      scheduler: requestScheduler,
      permission:
        createLiveChatGptRemoteRequestPermission({
          runId: "run-http-failure-outcome",
          origin: "foreground-user",
        }),
      fetchImpl: async () =>
        jsonResponse(
          { error: "unavailable" },
          503,
        ),
    });

    await expect(
      client.session(),
    ).rejects.toMatchObject({
      code: "HTTP_ERROR",
      status: 503,
    });
    expect(
      requestScheduler.snapshot(),
    ).toMatchObject({
      succeeded: 0,
      failed: 1,
      running: 0,
    });
    requestScheduler.dispose();
  });

  it("cancels streamed JSON when the configured byte ceiling is crossed", async () => {
    let cancelled = false;
    let pullCount = 0;
    const chunks = [
      '{"access',
      'Token":"',
      'token"}',
    ].map(
      (chunk) =>
        new TextEncoder().encode(chunk),
    );
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        const chunk = chunks[pullCount];
        pullCount += 1;
        if (chunk === undefined) {
          controller.close();
          return;
        }
        controller.enqueue(chunk);
      },
      cancel() {
        cancelled = true;
      },
    });
    const requestScheduler = scheduler();
    const client = new ChatGptLiveClient({
      scheduler: requestScheduler,
      permission:
        createLiveChatGptRemoteRequestPermission({
          runId: "run-json-byte-bound",
          origin: "foreground-user",
        }),
      fetchImpl: async () =>
        new Response(body, {
          status: 200,
          headers: {
            "content-type": "application/json",
          },
        }),
      maxJsonBytes: 10,
    });

    await expect(
      client.session(),
    ).rejects.toMatchObject({
      code: "INVALID_RESPONSE",
    });
    expect(cancelled).toBe(true);
    expect(pullCount).toBeLessThan(
      chunks.length + 1,
    );
    requestScheduler.dispose();
  });

  it("enforces attachment byte limits while the provider body is streaming", async () => {
    let cancelled = false;
    let filePullCount = 0;
    const fileChunks = [
      new Uint8Array([1, 2, 3, 4]),
      new Uint8Array([5, 6, 7, 8]),
      new Uint8Array([9, 10, 11, 12]),
    ];
    const requestScheduler = scheduler();
    const client = new ChatGptLiveClient({
      scheduler: requestScheduler,
      permission:
        createLiveChatGptRemoteRequestPermission({
          runId: "run-file-byte-bound",
          origin: "foreground-user",
        }),
      fetchImpl: async (input) => {
        const url = String(input);
        if (url === "/api/auth/session") {
          return jsonResponse({
            accessToken: "token",
          });
        }
        if (
          url ===
          "/backend-api/files/asset-1/download"
        ) {
          return new Response(
            new ReadableStream<Uint8Array>({
              pull(controller) {
                const chunk =
                  fileChunks[filePullCount];
                filePullCount += 1;
                if (chunk === undefined) {
                  controller.close();
                  return;
                }
                controller.enqueue(chunk);
              },
              cancel() {
                cancelled = true;
              },
            }),
            {
              status: 200,
              headers: {
                "content-type":
                  "application/octet-stream",
              },
            },
          );
        }
        throw new Error(
          "unexpected URL " + url,
        );
      },
    });

    await expect(
      client.downloadFile({
        fileId: "asset-1",
        maxBytes: 6,
      } as Parameters<
        ChatGptLiveClient["downloadFile"]
      >[0]),
    ).rejects.toMatchObject({
      code: "INVALID_RESPONSE",
    });
    expect(cancelled).toBe(true);
    expect(filePullCount).toBeLessThan(
      fileChunks.length + 1,
    );
    requestScheduler.dispose();
  });

  it("enforces sandbox artifact byte limits while the interpreter body is streaming", async () => {
    let cancelled = false;
    let pullCount = 0;
    const chunks = [
      new Uint8Array([1, 2, 3, 4]),
      new Uint8Array([5, 6, 7, 8]),
      new Uint8Array([9, 10, 11, 12]),
    ];
    const requestScheduler = scheduler();
    const client = new ChatGptLiveClient({
      scheduler: requestScheduler,
      permission:
        createLiveChatGptRemoteRequestPermission({
          runId:
            "run-sandbox-byte-bound",
          origin: "foreground-user",
        }),
      fetchImpl: async (input) => {
        const url = String(input);
        if (url === "/api/auth/session") {
          return jsonResponse({
            accessToken: "token",
          });
        }
        if (
          url ===
          "/backend-api/conversation/conversation-1/interpreter/download?message_id=message-1&sandbox_path=%2Fmnt%2Fdata%2Fgenerated.bin"
        ) {
          return new Response(
            new ReadableStream<Uint8Array>({
              pull(controller) {
                const chunk =
                  chunks[pullCount];
                pullCount += 1;
                if (chunk === undefined) {
                  controller.close();
                  return;
                }
                controller.enqueue(chunk);
              },
              cancel() {
                cancelled = true;
              },
            }),
            {
              status: 200,
              headers: {
                "content-type":
                  "application/octet-stream",
              },
            },
          );
        }
        throw new Error(
          "unexpected URL " + url,
        );
      },
    });

    await expect(
      client.downloadSandboxArtifact({
        conversationId:
          "conversation-1",
        messageId: "message-1",
        sandboxPath:
          "sandbox:/mnt/data/generated.bin",
        maxBytes: 6,
      }),
    ).rejects.toMatchObject({
      code: "INVALID_RESPONSE",
    });
    expect(cancelled).toBe(true);
    expect(pullCount).toBeLessThan(
      chunks.length + 1,
    );
    requestScheduler.dispose();
  });

  it("rejects a response whose body outlives the scheduler phase timeout", async () => {
    const timeoutPolicy: RequestTimingPolicy =
      Object.freeze({
        ...IMMEDIATE_POLICY,
        phaseTimeouts: Object.freeze({
          inventoryMs: 20,
          conversationMs: 20,
          fileMs: 20,
        }),
      });
    const requestScheduler =
      new CentralRequestScheduler({
        timingPolicy: timeoutPolicy,
        random: () => 0,
      });
    const client = new ChatGptLiveClient({
      scheduler: requestScheduler,
      permission:
        createLiveChatGptRemoteRequestPermission({
          runId: "run-body-timeout",
          origin: "foreground-user",
        }),
      fetchImpl: async () =>
        new Response(
          new ReadableStream<Uint8Array>({
            pull() {
              return new Promise<void>(
                () => undefined,
              );
            },
          }),
          {
            status: 200,
            headers: {
              "content-type":
                "application/json",
            },
          },
        ),
    });

    const outcome = await Promise.race([
      client.session().then(
        () => "resolved",
        (error: unknown) =>
          error instanceof Error
            ? error.name
            : "rejected",
      ),
      new Promise<string>((resolve) =>
        setTimeout(
          () => resolve("still-pending"),
          100,
        ),
      ),
    ]);
    expect(outcome).not.toBe(
      "still-pending",
    );
    expect(
      requestScheduler.snapshot()
        .cancelled,
    ).toBe(1);
    requestScheduler.dispose();
  });

  it("rejects forged live permissions before provider execution", async () => {
    const requestScheduler =
      scheduler();
    let called = false;
    const handle =
      requestScheduler.submit({
        requestId:
          "forged-live",
        kind:
          "conversation-detail",
        permission: {
          kind:
            "live-chatgpt-web",
          runId: "forged",
          serviceSurface:
            "signed-in-chatgpt-web",
          explicitForegroundUserAction:
            true,
          liveProviderAcquisition:
            true,
        } as never,
        execute: async () => {
          called = true;
          return "never";
        },
      });

    await expect(
      handle.result,
    ).rejects.toMatchObject({
      code:
        "INVALID_PERMISSION",
    });
    expect(called).toBe(false);
    requestScheduler.dispose();
  });
});

describe("BUG-R8-05 same-origin signed project-source downloads", () => {
  for (const downloadUrl of [
    "/backend-api/estuary/content?id=file_x&ts=1&sig=s",
    "https://chatgpt.com/backend-api/estuary/content?id=file_x&ts=1&sig=s",
  ]) {
    it("fetches a same-origin estuary download_url with the signed-in session (" + (downloadUrl.startsWith("/") ? "relative" : "absolute") + ")", async () => {
      const seen: { url: string; auth: string | null; credentials: string | undefined }[] = [];
      const requestScheduler = scheduler();
      const client = new ChatGptLiveClient({
        scheduler: requestScheduler,
        permission: createLiveChatGptRemoteRequestPermission({ runId: "run-r8-estuary", origin: "foreground-user" }),
        retryPolicy: Object.freeze({ version: 1 as const, immediateRetryCount: 0, lateRetryRounds: 0, default429CooldownMs: 1, lateRetryDelayMs: 1 }),
        fetchImpl: async (input, init) => {
          const url = String(input);
          const auth = new Headers(init?.headers).get("Authorization");
          seen.push({ url, auth, credentials: init?.credentials });
          if (url === "/api/auth/session") return jsonResponse({ accessToken: "token" });
          if (url.startsWith("/backend-api/files/download/file_x?gizmo_id=g-p")) return jsonResponse({ download_url: downloadUrl });
          if (url === "/backend-api/estuary/content?id=file_x&ts=1&sig=s") {
            return auth === "Bearer token" && init?.credentials === "include"
              ? new Response(new Uint8Array([4, 5, 6]), { status: 200 })
              : new Response("not found", { status: 404 });
          }
          if (url === "/backend-api/files/file_x/download") return new Response("{}", { status: 403, headers: { "content-type": "application/json" } });
          return new Response("unexpected " + url, { status: 500 });
        },
      });
      await expect(client.downloadFile({ fileId: "file_x", projectId: "g-p" })).resolves.toEqual(new Uint8Array([4, 5, 6]));
      expect(seen.map((s) => s.url).filter((u) => u.includes("estuary"))).toEqual(["/backend-api/estuary/content?id=file_x&ts=1&sig=s"]);
      expect(seen.some((s) => s.url.includes("chatgpt.com"))).toBe(false);
      requestScheduler.dispose();
    });
  }
});
