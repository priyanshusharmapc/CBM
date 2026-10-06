import { createHash } from "node:crypto";
import {
  readFile,
  readdir,
} from "node:fs/promises";
import path from "node:path";

const CORPUS_ROOT =
  "tests/fixtures/representative-corpus";

const PRIVATE_PATTERNS = Object.freeze([
  {
    id: "windows-private-path",
    regex: /[A-Za-z]:\\\\Users\\\\[^\\\\\s]+/i,
  },
  {
    id: "posix-private-home",
    regex: /\/(?:home|Users)\/[^/\s]+/i,
  },
  {
    id: "email-address",
    regex:
      /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i,
  },
  {
    id: "bearer-secret",
    regex: /\bBearer\s+[A-Za-z0-9._~+\/-]+=*/i,
  },
  {
    id: "openai-secret",
    regex: /\bsk-[A-Za-z0-9_-]{16,}\b/,
  },
  {
    id: "github-secret",
    regex: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/,
  },
  {
    id: "jwt",
    regex:
      /\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\b/,
  },
  {
    id: "credential-url",
    regex:
      /https?:\/\/[^\s/:]+:[^\s/@]+@/i,
  },
  {
    id: "opaque-session-token",
    regex:
      /\b(?:session|thread|conversation)[_-]?(?:id)?\s*[:=]\s*[A-Za-z0-9_-]{24,}\b/i,
  },
]);

function sha256(value) {
  return createHash("sha256")
    .update(value)
    .digest("hex");
}

function fail(message) {
  throw new Error(message);
}

function assertString(value, label) {
  if (
    typeof value !== "string" ||
    value.trim().length === 0
  ) {
    fail(`${label} must be a non-empty string`);
  }
}

export async function validateRepresentativeCorpus(
  rootDirectory = process.cwd(),
) {
  const corpusDirectory =
    path.join(rootDirectory, CORPUS_ROOT);
  const manifestPath =
    path.join(corpusDirectory, "manifest.json");
  const manifestText =
    await readFile(manifestPath, "utf8");
  const manifest = JSON.parse(manifestText);

  if (manifest.schemaVersion !== 1) {
    fail("unsupported corpus manifest schema");
  }
  if (
    manifest.sourceCorpus?.accessMode !==
      "read-only-observation" ||
    manifest.sourceCorpus?.sourceMutationPerformed !==
      false
  ) {
    fail(
      "source corpus must be declared read-only and unmodified",
    );
  }
  if (
    !Array.isArray(manifest.fixtures) ||
    manifest.fixtures.length < 2
  ) {
    fail(
      "representative corpus requires at least two controlled fixtures",
    );
  }

  const fixtureIds = new Set();
  const results = [];

  for (const entry of manifest.fixtures) {
    assertString(entry.fixtureId, "fixtureId");
    if (fixtureIds.has(entry.fixtureId)) {
      fail(
        `duplicate fixtureId: ${entry.fixtureId}`,
      );
    }
    fixtureIds.add(entry.fixtureId);

    assertString(
      entry.source?.sourceFileId,
      "sourceFileId",
    );
    assertString(
      entry.source?.sourceTitle,
      "sourceTitle",
    );
    assertString(
      entry.source?.sourceModifiedTime,
      "sourceModifiedTime",
    );

    if (
      entry.sanitization?.transformed !== true ||
      entry.sanitization?.privateIdentifiersRemoved !==
        true
    ) {
      fail(
        `fixture ${entry.fixtureId} lacks completed sanitization declaration`,
      );
    }

    const relativePath = entry.fixturePath;
    assertString(relativePath, "fixturePath");
    if (
      !relativePath.startsWith(
        CORPUS_ROOT + "/",
      )
    ) {
      fail(
        `fixture escapes isolated corpus root: ${relativePath}`,
      );
    }

    const bytes = await readFile(
      path.join(rootDirectory, relativePath),
    );
    const text = bytes.toString("utf8");
    const fixture = JSON.parse(text);

    if (fixture.fixtureId !== entry.fixtureId) {
      fail(
        `fixture identity mismatch: ${entry.fixtureId}`,
      );
    }
    if (
      fixture.sourceAuthority !==
      "representative-read-only-test-fixture"
    ) {
      fail(
        `fixture authority mismatch: ${entry.fixtureId}`,
      );
    }
    let messageCount = 0;
    if (
      fixture.fixtureKind ===
      "official-export-record"
    ) {
      const raw =
        fixture.rawConversation;
      if (
        raw === null ||
        typeof raw !== "object" ||
        Array.isArray(raw) ||
        raw.mapping === null ||
        typeof raw.mapping !== "object" ||
        Array.isArray(raw.mapping)
      ) {
        fail(
          `raw export fixture is malformed: ${entry.fixtureId}`,
        );
      }
      const nodes = Object.values(
        raw.mapping,
      );
      messageCount = nodes.filter(
        (node) =>
          node !== null &&
          typeof node === "object" &&
          node.message !== null &&
          typeof node.message === "object",
      ).length;
      if (
        messageCount !==
        entry.expected.messageCount
      ) {
        fail(
          `raw export message count mismatch: ${entry.fixtureId}`,
        );
      }
      if (
        typeof raw.current_node !== "string" ||
        !(raw.current_node in raw.mapping)
      ) {
        fail(
          `raw export current_node is invalid: ${entry.fixtureId}`,
        );
      }
    } else {
      if (
        !Array.isArray(fixture.messages) ||
        fixture.messages.length !==
          entry.expected.messageCount
      ) {
        fail(
          `message count mismatch: ${entry.fixtureId}`,
        );
      }

      const roles = fixture.messages.map(
        (message) => message.role,
      );
      if (
        JSON.stringify(roles) !==
        JSON.stringify(entry.expected.roles)
      ) {
        fail(
          `role sequence mismatch: ${entry.fixtureId}`,
        );
      }

      for (const message of fixture.messages) {
        if (
          !Number.isSafeInteger(message.index) ||
          message.index < 1
        ) {
          fail(
            `invalid message index: ${entry.fixtureId}`,
          );
        }
        if (
          message.role !== "user" &&
          message.role !== "assistant" &&
          message.role !== "tool" &&
          message.role !== "system"
        ) {
          fail(
            `unsupported role in fixture: ${entry.fixtureId}`,
          );
        }
        assertString(
          message.text,
          `${entry.fixtureId}.message.text`,
        );
      }
      messageCount =
        fixture.messages.length;
    }

    for (const pattern of PRIVATE_PATTERNS) {
      if (pattern.regex.test(text)) {
        fail(
          `private pattern ${pattern.id} found in ${entry.fixtureId}`,
        );
      }
    }

    if (
      /https?:\/\//i.test(text) ||
      /<script\b/i.test(text) ||
      /\bfetch\s*\(/i.test(text) ||
      /XMLHttpRequest/i.test(text)
    ) {
      fail(
        `network/executable material found in ${entry.fixtureId}`,
      );
    }

    results.push(
      Object.freeze({
        fixtureId: entry.fixtureId,
        sourceFileId:
          entry.source.sourceFileId,
        sourceModifiedTime:
          entry.source.sourceModifiedTime,
        fixtureSha256: sha256(bytes),
        byteLength: bytes.byteLength,
        messageCount,
      }),
    );
  }

  const listed = await readdir(corpusDirectory);
  const fixtureFiles = listed
    .filter(
      (name) =>
        name.endsWith(".json") &&
        name !== "manifest.json",
    )
    .sort();
  const declared = manifest.fixtures
    .map((entry) =>
      path.basename(entry.fixturePath),
    )
    .sort();
  if (
    JSON.stringify(fixtureFiles) !==
    JSON.stringify(declared)
  ) {
    fail(
      "every isolated JSON fixture must be declared exactly once in manifest",
    );
  }

  return Object.freeze({
    schemaVersion: 1,
    task: "T051",
    sourceCorpusRootFolderId:
      manifest.sourceCorpus.rootFolderId,
    sourceMutationPerformed: false,
    fixtureCount: results.length,
    fixtures: Object.freeze(results),
  });
}

if (
  import.meta.url ===
  new URL(
    `file://${process.argv[1]}`,
  ).href
) {
  const result =
    await validateRepresentativeCorpus();
  process.stdout.write(
    JSON.stringify(result, null, 2) + "\n",
  );
}
