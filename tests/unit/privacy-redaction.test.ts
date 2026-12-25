import { describe, expect, it } from "vitest";

import { FileSystemAccessArchiveAdapter } from "../../src/filesystem/file-system-access.js";
import {
  iterateForensicEvents,
  openForensicLogger,
} from "../../src/logging/forensic-logger.js";
import { MemoryFileSystemAccess } from "../helpers/memory-file-system-access.js";

import {
  createDerivedShareCopy,
  createForensicPrivacyTransform,
  pseudonymizeIdentifier,
  redactSecretsInText,
  sanitizeForensicJson,
  sanitizeStrictDiagnosticJson,
  sanitizeUrlCredentials,
} from "../../src/security/privacy-redaction.js";

describe("T029 privacy redaction core", () => {
  it("redacts authorization, token, cookie, JWT, API-key and signed-URL credentials", () => {
    const jwt =
      "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signatureABC";
    const input =
      "Authorization: Bearer bearer-secret-123456789\n" +
      "Cookie: session=secret-cookie; csrftoken=secret-csrf\n" +
      "api_key=sk-testsecret123456789\n" +
      "jwt=" +
      jwt +
      "\n" +
      "https://example.com/file?X-Amz-Credential=credential-secret&X-Amz-Signature=signature-secret&safe=visible";

    const result = redactSecretsInText(input);

    expect(result.value).not.toContain("bearer-secret");
    expect(result.value).not.toContain("secret-cookie");
    expect(result.value).not.toContain("sk-testsecret");
    expect(result.value).not.toContain(jwt);
    expect(result.value).not.toContain("credential-secret");
    expect(result.value).not.toContain("signature-secret");
    expect(result.value).toContain("safe=visible");
    expect(result.findings.length).toBeGreaterThan(0);
  });

  it("sanitizes URL userinfo and credential query parameters without inventing a new destination", () => {
    const result = sanitizeUrlCredentials(
      "https://alice:password@example.com/api?token=abc123456789&view=summary",
    );

    expect(result.value).toContain("example.com");
    expect(result.value).toContain("view=summary");
    expect(result.value).not.toContain("alice");
    expect(result.value).not.toContain("password");
    expect(result.value).not.toContain("abc123456789");
    expect(result.findings).toHaveLength(2);
  });

  it("REQ-SEC-001 redacts relative signed-query values without changing workId inputs", () => {
    const workId =
      "signed-file:/backend-api/estuary/content?id=file_x" +
      "&conversation_id=conv_secret&gizmo_id=gizmo_secret" +
      "&offset=0&inline=false" +
      "&X-Amz-Credential=FAKEPUBLICCREDENTIALSCOPE" +
      "&X-Amz-Signature=fakesignaturevalue0123456789abcdef" +
      "&sig=fakesigvalue0123456789";
    const source = Object.freeze({ workId, count: 2 });
    const text = redactSecretsInText(workId);
    const forensic = sanitizeForensicJson(source);

    for (const output of [text.value, JSON.stringify(forensic.value)]) {
      expect(output).not.toContain("FAKEPUBLICCREDENTIALSCOPE");
      expect(output).not.toContain("fakesignaturevalue0123456789abcdef");
      expect(output).not.toContain("fakesigvalue0123456789");
      expect(output).not.toContain("file_x");
      expect(output).not.toContain("conv_secret");
      expect(output).not.toContain("gizmo_secret");
      expect(output).toContain("id=[REDACTED]");
      expect(output).toContain("conversation_id=[REDACTED]");
      expect(output).toContain("gizmo_id=[REDACTED]");
      expect(output).toContain("offset=0");
      expect(output).toContain("inline=false");
      expect(output).toContain("X-Amz-Credential=[REDACTED]");
    }
    expect(source.workId).toBe(workId);
    expect(JSON.stringify(forensic.value)).toContain('"count":2');
    expect(text.findings.some((item) => item.classification === "SIGNED_URL_CREDENTIAL")).toBe(true);

    const encoded = redactSecretsInText(
      "/backend-api/estuary/content?id=file_x&sig=one&SIG=two" +
        "&X%2DAmz%2DSignature=encodedquerysecret&sig%3Dnotkey=keep",
    );
    expect(encoded.value).toBe(
      "/backend-api/estuary/content?id=[REDACTED]&sig=[REDACTED]&SIG=[REDACTED]" +
        "&X%2DAmz%2DSignature=[REDACTED]&sig%3Dnotkey=keep",
    );
    expect(redactSecretsInText("file:/backend-api/files/x?sig=filequerysecret&offset=0").value).toBe(
      "file:/backend-api/files/x?sig=[REDACTED]&offset=0",
    );
    expect(redactSecretsInText("file:/backend-api/files/x").value).toBe("file:/backend-api/files/x");
    expect(redactSecretsInText("listing:?offset=0").value).toBe("listing:?offset=0");

    const absolute = redactSecretsInText(
      "https://example.com/file?X-Amz-Signature=absolutesignature&safe=visible",
    );
    expect(absolute.value).not.toContain("absolutesignature");
    expect(absolute.value).toContain("safe=visible");
  });

  it("redacts id, conversation_id, and gizmo_id on live file and signed-file work ids", () => {
    const fileId = "file_liveSecretId";
    const conversationId = "conv_liveSecret";
    const gizmoId = "gizmo_liveSecret";
    const signature = "fakesignaturevalue0123456789abcdef";
    const workIds = [
      "file:/backend-api/files/download/asset?conversation_id=" + conversationId + "&inline=false",
      "file:/backend-api/files/download/asset?gizmo_id=" + gizmoId + "&inline=false&offset=0",
      "signed-file:/backend-api/estuary/content?id=" + fileId +
        "&conversation_id=" + conversationId +
        "&gizmo_id=" + gizmoId +
        "&sig=" + signature +
        "&inline=false",
      "signed-file:https://files.example/content?id=" + fileId +
        "&X-Amz-Signature=" + signature +
        "&gizmo_id=" + gizmoId +
        "&safe=visible",
    ];
    for (const workId of workIds) {
      const text = redactSecretsInText(workId);
      const forensic = sanitizeForensicJson(Object.freeze({ workId }));
      for (const output of [text.value, JSON.stringify(forensic.value)]) {
        expect(output).not.toContain(fileId);
        expect(output).not.toContain(conversationId);
        expect(output).not.toContain(gizmoId);
        expect(output).not.toContain(signature);
      }
    }
    const signed = redactSecretsInText(workIds[2] ?? "");
    expect(signed.value).toContain("id=[REDACTED]");
    expect(signed.value).toContain("conversation_id=[REDACTED]");
    expect(signed.value).toContain("gizmo_id=[REDACTED]");
    expect(signed.value).toContain("sig=[REDACTED]");
    expect(signed.value).toContain("inline=false");
    const download = redactSecretsInText(workIds[1] ?? "");
    expect(download.value).toContain("gizmo_id=[REDACTED]");
    expect(download.value).toContain("inline=false");
    expect(download.value).toContain("offset=0");
    const remote = redactSecretsInText(workIds[3] ?? "");
    expect(remote.value).not.toContain(fileId);
    expect(remote.value).not.toContain(gizmoId);
    expect(remote.value).not.toContain(signature);
    expect(remote.value).toContain("safe=visible");
  });

  it("summarizes diagnostic bodies while preserving safe structural data and leaves the source untouched", () => {
    const source = Object.freeze({
      authorization: "Bearer top-secret-token-123456",
      requestBody:
        "This is the entire private conversation body and must not be duplicated.",
      count: 7,
      nested: Object.freeze({
        downloadUrl:
          "https://chatgpt.com/file?X-Amz-Signature=private-signature&download=1",
        safeState: "FAILED",
      }),
    });

    const result = sanitizeForensicJson(source);
    const serialized = JSON.stringify(result.value);

    expect(serialized).not.toContain("top-secret-token");
    expect(serialized).not.toContain(
      "entire private conversation body",
    );
    expect(serialized).not.toContain("private-signature");
    expect(serialized).toContain('"count":7');
    expect(serialized).toContain('"kind":"content-summary"');
    expect(serialized).toContain('"sha256"');

    expect(source.requestBody).toContain(
      "entire private conversation body",
    );
    expect(source.authorization).toContain(
      "top-secret-token",
    );
  });

  it("plugs directly into the T028 payload-transform boundary before persistence", () => {
    const transform = createForensicPrivacyTransform();
    const transformed = transform(
      {
        message:
          "request failed with Bearer live-secret-123456789",
        data: {
          responseBody:
            "private provider response body",
          cookie: "session=secret-cookie-value",
          status: 500,
        },
      },
      {
        runId: "run-1",
        attemptId: "attempt-1",
        attemptNumber: 1,
        sequence: 9,
        category: "api",
        eventType: "api.response",
      },
    );

    const serialized = JSON.stringify(transformed);
    expect(serialized).not.toContain("live-secret");
    expect(serialized).not.toContain(
      "private provider response body",
    );
    expect(serialized).not.toContain("secret-cookie-value");
    expect(serialized).toContain('"status":500');
    expect(serialized).toContain("content-summary");
  });

  it("derives review-required share copies without mutating canonical source text", () => {
    const source =
      "Contact operator@example.com. " +
      "Authorization: Bearer share-secret-123456789. " +
      "Download https://example.com/a?sig=share-signature&mode=safe";

    const copy = createDerivedShareCopy(source);

    expect(copy.redactedText).not.toContain(
      "operator@example.com",
    );
    expect(copy.redactedText).not.toContain("share-secret");
    expect(copy.redactedText).not.toContain("share-signature");
    expect(copy.redactedText).toContain("mode=safe");
    expect(copy.reviewRequired).toBe(true);
    expect(copy.automaticShareAllowed).toBe(false);
    expect(copy.canonicalMutationAllowed).toBe(false);
    expect(copy.sourceSha256).not.toBe(copy.derivedSha256);
    expect(source).toContain("operator@example.com");
    expect(source).toContain("share-secret");
  });

  it("persists only sanitized forensic payload bytes on the canonical T028 logger by default", async () => {
    const memory = new MemoryFileSystemAccess();
    const filesystem = new FileSystemAccessArchiveAdapter(
      memory.root,
    );
    const logger = await openForensicLogger(filesystem, {
      runId: "run-private",
      attemptId: "attempt-1",
      attemptReason: "privacy-fixture",
      startedAt: "2026-10-04T09:10:00.000Z",
      segmentMaxBytes: 8192,
      eventMaxBytes: 4096,
    });

    await logger.record({
      category: "api",
      eventType: "api.private-fixture",
      occurredAt: "2026-10-04T09:10:01.000Z",
      message:
        "Authorization: Bearer persisted-secret-token-123456789",
      data: {
        responseBody:
          "the full private provider body must not persist",
        signedUrl:
          "https://example.com/file?X-Amz-Signature=persisted-signature&view=metadata",
        status: 500,
      },
    });
    await logger.pauseForResume("2026-10-04T09:10:02.000Z");

    const persisted = [];
    for await (const event of iterateForensicEvents(
      filesystem,
      "run-private",
      { segmentReadMaxBytes: 16384 },
    )) {
      persisted.push(event);
    }
    const target = persisted.find(
      (event) =>
        event.eventType === "api.private-fixture",
    );
    expect(target).toBeDefined();

    const serialized = JSON.stringify(target);
    expect(serialized).not.toContain(
      "persisted-secret-token",
    );
    expect(serialized).not.toContain(
      "full private provider body",
    );
    expect(serialized).not.toContain(
      "persisted-signature",
    );
    expect(serialized).toContain("content-summary");
    expect(serialized).toContain('"status":500');
    expect(serialized).toContain("view=metadata");
  });

  it("runs mandatory privacy after a caller transform so instrumentation cannot reintroduce secrets", async () => {
    const memory = new MemoryFileSystemAccess();
    const filesystem = new FileSystemAccessArchiveAdapter(
      memory.root,
    );
    const logger = await openForensicLogger(filesystem, {
      runId: "run-transform-order",
      attemptId: "attempt-1",
      attemptReason: "privacy-order-fixture",
      startedAt: "2026-10-04T09:20:00.000Z",
      segmentMaxBytes: 8192,
      eventMaxBytes: 4096,
      payloadTransform: () => ({
        message:
          "Bearer injected-after-caller-transform-123456",
        data: {
          responseBody:
            "injected private body from custom instrumentation",
          authorization:
            "Bearer injected-header-secret-123456",
          retainedMetric: 9,
        },
      }),
    });

    await logger.record({
      category: "processing",
      eventType: "processing.custom-transform",
      occurredAt: "2026-10-04T09:20:01.000Z",
      message: "safe source message",
      data: { safe: true },
    });
    await logger.pauseForResume("2026-10-04T09:20:02.000Z");

    const persisted = [];
    for await (const event of iterateForensicEvents(
      filesystem,
      "run-transform-order",
      { segmentReadMaxBytes: 16384 },
    )) {
      persisted.push(event);
    }
    const target = persisted.find(
      (event) =>
        event.eventType ===
        "processing.custom-transform",
    );
    expect(target).toBeDefined();

    const serialized = JSON.stringify(target);
    expect(serialized).not.toContain(
      "injected-after-caller-transform",
    );
    expect(serialized).not.toContain(
      "injected-header-secret",
    );
    expect(serialized).not.toContain(
      "injected private body",
    );
    expect(serialized).toContain(
      '"retainedMetric":9',
    );
    expect(serialized).toContain("content-summary");
  });

  it("redacts fragment access tokens and bare secure-cookie assignments", () => {
    const fragmentUrl =
      "https://app.example/cb#access_token=supersecretvalue";
    const idTokenUrl =
      "https://app.example/cb#id_token=idtokensecretvalue&state=keep-visible";
    const refreshTokenUrl =
      "https://app.example/cb#refresh_token=refreshtokensecretvalue";
    const secureCookie =
      "__Secure-next-auth.session-token=opaquesessionsecret";
    const hostCookie = "__Host-csrf=hostcookiesecret";
    const input = [
      fragmentUrl,
      idTokenUrl,
      refreshTokenUrl,
      secureCookie,
      hostCookie,
    ].join("\n");
    const secrets = [
      "supersecretvalue",
      "idtokensecretvalue",
      "refreshtokensecretvalue",
      "opaquesessionsecret",
      "hostcookiesecret",
    ];

    const text = redactSecretsInText(input);
    const forensic = sanitizeForensicJson({
      note: input,
      nested: { message: input },
    });
    const strict = sanitizeStrictDiagnosticJson({
      note: input,
    });
    const share = createDerivedShareCopy(input);
    const url = sanitizeUrlCredentials(fragmentUrl);
    const mixed = sanitizeUrlCredentials(idTokenUrl);

    for (const secret of secrets) {
      expect(text.value).not.toContain(secret);
      expect(JSON.stringify(forensic.value)).not.toContain(
        secret,
      );
      expect(JSON.stringify(strict.value)).not.toContain(
        secret,
      );
      expect(share.redactedText).not.toContain(secret);
    }
    expect(text.value).not.toContain("__Secure-");
    expect(text.value).not.toContain("__Host-");
    expect(JSON.stringify(forensic.value)).not.toContain(
      "__Secure-",
    );
    expect(JSON.stringify(strict.value)).not.toContain(
      "__Host-",
    );
    expect(url.value).not.toContain("supersecretvalue");
    expect(url.value).toContain("https://app.example/cb");
    expect(mixed.value).not.toContain("idtokensecretvalue");
    expect(mixed.value).toContain("state=keep-visible");
    expect(share.redactedText).not.toContain("__Secure-");
    expect(share.redactedText).not.toContain("__Host-");
    expect(text.findings.length).toBeGreaterThan(0);
    expect(forensic.findings.length).toBeGreaterThan(0);
    expect(strict.findings.length).toBeGreaterThan(0);
  });

  it("creates stable keyed pseudonyms without exposing the raw identifier", () => {
    const key = "0123456789abcdef0123456789abcdef";
    const first = pseudonymizeIdentifier(
      "conversation",
      "conversation-secret-123",
      key,
    );
    const same = pseudonymizeIdentifier(
      "conversation",
      "conversation-secret-123",
      key,
    );
    const other = pseudonymizeIdentifier(
      "conversation",
      "conversation-secret-456",
      key,
    );

    expect(first).toBe(same);
    expect(first).not.toBe(other);
    expect(first).not.toContain("conversation-secret-123");
  });

  it("preserves reserved JSON keys as inert data without changing object prototypes", () => {
    const source = JSON.parse(
      '{"__proto__":{"polluted":"evidence"},"constructor":"literal","safe":7}',
    );

    const result = sanitizeForensicJson(source);
    const sanitized = result.value as Readonly<
      Record<string, unknown>
    >;

    expect(
      Object.prototype.hasOwnProperty.call(
        sanitized,
        "__proto__",
      ),
    ).toBe(true);
    expect(
      Object.getPrototypeOf(sanitized),
    ).not.toMatchObject({
      polluted: "evidence",
    });
    expect(sanitized["__proto__"]).toEqual({
      polluted: "evidence",
    });
    expect(sanitized.constructor).toBe("literal");
    expect(JSON.stringify(sanitized)).toContain(
      '"__proto__":{"polluted":"evidence"}',
    );
  });

});
