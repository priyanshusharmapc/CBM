import { describe, expect, it } from "vitest";

import {
  acceptedAuthorityIdentity,
  classifyIdentityBackedLocation,
  conversationIdentity,
  observeCanonicalObject,
  producerProvenance,
  projectIdentity,
  projectSourceIdentity,
  sameAcceptedAuthorityObject,
  sameCanonicalIdentity,
  withoutBrowserLocalHints,
} from "../../src/domain/identity.js";

describe("T003 canonical identities", () => {
  it("creates non-empty source/canonical identities without using paths or display names", () => {
    expect(projectIdentity("project-provider-id")).toEqual({
      kind: "project",
      id: "project-provider-id",
    });
    expect(conversationIdentity("conversation-provider-id")).toEqual({
      kind: "conversation",
      id: "conversation-provider-id",
    });
    expect(projectSourceIdentity("source-canonical-id")).toEqual({
      kind: "project-source",
      id: "source-canonical-id",
    });

    expect(() => projectIdentity("")).toThrow(/non-empty source\/canonical ID/);
    expect(() => conversationIdentity("   ")).toThrow(
      /non-empty source\/canonical ID/,
    );
  });

  it("keeps identity stable across path moves and producer changes", () => {
    const identity = conversationIdentity("conv-123");

    const browser = observeCanonicalObject({
      identity,
      relativePath: "General/Old Title",
      producer: producerProvenance("backup-manager", "browser-userscript"),
      browserLocalHints: {
        cachedRelativePath: "General/Old Title",
        directoryHandleKey: "local-handle-1",
      },
    });

    const harness = observeCanonicalObject({
      identity: conversationIdentity("conv-123"),
      relativePath: "Projects/Project A/Conversations/New Title",
      producer: producerProvenance("external-harness", "harness-01", {
        sourceFingerprint: "raw-sha-1",
      }),
    });

    expect(sameCanonicalIdentity(browser.identity, harness.identity)).toBe(true);
    expect(sameAcceptedAuthorityObject(browser, harness)).toBe(true);
    expect(classifyIdentityBackedLocation(browser, harness)).toBe(
      "same-object-reorganized",
    );
    expect(acceptedAuthorityIdentity(browser)).toEqual(
      acceptedAuthorityIdentity(harness),
    );
  });

  it("never treats a different canonical object as a reorganization", () => {
    const first = observeCanonicalObject({
      identity: projectIdentity("project-a"),
      relativePath: "Projects/A",
      producer: producerProvenance("backup-manager", "producer-a"),
    });
    const second = observeCanonicalObject({
      identity: projectIdentity("project-b"),
      relativePath: "Projects/A",
      producer: producerProvenance("external-harness", "producer-b"),
    });

    expect(sameAcceptedAuthorityObject(first, second)).toBe(false);
    expect(classifyIdentityBackedLocation(first, second)).toBe(
      "different-object",
    );
  });

  it("does not collapse different object kinds that happen to share the same source ID text", () => {
    expect(
      sameCanonicalIdentity(
        projectIdentity("same-text"),
        conversationIdentity("same-text"),
      ),
    ).toBe(false);
  });

  it("keeps browser-private state non-authoritative", () => {
    const observed = observeCanonicalObject({
      identity: conversationIdentity("conv-browser-state"),
      relativePath: "General/Conversation",
      producer: producerProvenance("backup-manager", "browser-userscript"),
      browserLocalHints: {
        cachedRelativePath: "General/Conversation",
        localCacheKey: "indexeddb-key",
      },
    });

    const afterBrowserStateLoss = withoutBrowserLocalHints(observed);

    expect(afterBrowserStateLoss.browserLocalHints).toBeNull();
    expect(sameAcceptedAuthorityObject(observed, afterBrowserStateLoss)).toBe(
      true,
    );
    expect(acceptedAuthorityIdentity(afterBrowserStateLoss)).toBe(
      observed.identity,
    );
  });

  it("preserves exact source IDs rather than normalizing them into titles or paths", () => {
    const sourceId = "provider/source:id-001";
    const identity = projectSourceIdentity(sourceId);

    expect(identity.id).toBe(sourceId);
  });
});
