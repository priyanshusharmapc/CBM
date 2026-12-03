import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

import { expect, test } from "@playwright/test";

import { normalizeProviderExposedConversation } from "../../src/domain/normalized-content.js";
import { renderCanonicalMarkdown } from "../../src/render/canonical-markdown.js";
import {
  generateOfflineReader,
  type OfflineReaderConversationInput,
} from "../../src/render/offline-reader.js";
import {
  SYNTHETIC_ALTERNATE_BRANCH_MARKER,
  SYNTHETIC_BRANCH_TITLE,
  SYNTHETIC_IMAGE_TITLE,
  SYNTHETIC_MATH_TITLE,
  readerVendors,
  syntheticReaderArchive,
} from "../helpers/synthetic-reader-archive.js";

const HOSTILE_TITLE = '<img src=x onerror="window.__pwned=1"> hostile';
const HOSTILE_TEXT =
  '<script>window.__pwned=2</script><img src=x onerror="window.__pwned=3"> [click](javascript:window.__pwned=4)';
const REMOTE_IMAGE =
  '![Remote figure](https://example.invalid/figure.png "Figure context")';
const REFERENCE_LINK = "https://example.invalid/reference";

function hostileInput(): OfflineReaderConversationInput {
  const conversation = normalizeProviderExposedConversation({
    conversationId: "conv-hostile",
    messages: [
      {
        messageId: "h-u",
        sourceRole: "user",
        content: [{ type: "text", text: HOSTILE_TEXT }],
      },
      {
        messageId: "h-a",
        sourceRole: "assistant",
        content: [{
          type: "text",
          text: HOSTILE_TEXT + "\n\n" + REMOTE_IMAGE + "\n\n[Reference](" + REFERENCE_LINK + ")",
        }],
      },
    ],
  });
  return {
    conversationId: "conv-hostile",
    projectId: null,
    projectTitle: null,
    title: HOSTILE_TITLE,
    standardMarkdown: renderCanonicalMarkdown({
      conversation,
      profile: "standard",
      title: HOSTILE_TITLE,
    }),
    fullFidelityMarkdown: renderCanonicalMarkdown({
      conversation,
      profile: "full-fidelity",
      title: HOSTILE_TITLE,
    }),
    conversation,
  };
}

let archiveRoot = "";
let readerUrl = "";

test.beforeAll(() => {
  archiveRoot = mkdtempSync(join(tmpdir(), "cbm-reader-spec-"));
  const archive = syntheticReaderArchive(3);
  const reader = generateOfflineReader({
    conversations: [...archive.inputs, hostileInput()],
    vendors: readerVendors(),
  });
  for (const file of reader.files) {
    const path = join(archiveRoot, file.relativePath);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, file.bytes);
  }
  for (const [relativePath, bytes] of archive.attachmentFiles) {
    const path = join(archiveRoot, relativePath);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, bytes);
  }
  readerUrl = pathToFileURL(
    join(archiveRoot, "Derived", "Offline Reader", "index.html"),
  ).href;
});

test.afterAll(() => {
  if (archiveRoot !== "") {
    rmSync(archiveRoot, { recursive: true, force: true });
  }
});

test("opens over file:// with no network, loads conversations on demand, renders math and toggles Full Fidelity", async ({
  page,
}) => {
  const nonFileRequests: string[] = [];
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  await page.route("**/*", async (route) => {
    const url = route.request().url();
    if (!url.startsWith("file:") && !url.startsWith("data:")) {
      nonFileRequests.push(url);
      await route.abort();
      return;
    }
    await route.continue();
  });
  page.on("request", (request) => {
    const url = request.url();
    if (
      !url.startsWith("file:") &&
      !url.startsWith("data:") &&
      !url.startsWith("blob:") &&
      !nonFileRequests.includes(url)
    ) {
      nonFileRequests.push(url);
    }
  });
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") {
      consoleErrors.push(message.text());
    }
  });

  // Conversation data files requested so far (script loads over file://).
  const dataRequests: string[] = [];
  page.on("request", (request) => {
    if (/\/data\/c-[0-9a-f]+\.js$/u.test(request.url())) {
      dataRequests.push(request.url());
    }
  });
  const dataFilesLoaded = () => dataRequests.length;

  await page.goto(readerUrl);

  // List and count come from the index page; only the first conversation's
  // content has been loaded.
  await expect(page.locator("#projects button")).toHaveCount(4);
  await expect(page.locator("#result-count")).toHaveText(
    "4 of 4 conversation(s)",
  );
  await expect(page.locator("#view")).not.toBeEmpty();
  expect(await dataFilesLoaded()).toBe(1);

  // Opening a conversation loads exactly its data file.
  await page
    .locator("#projects button", { hasText: SYNTHETIC_MATH_TITLE })
    .click();
  await expect(page.locator("#current-title")).toHaveText(
    SYNTHETIC_MATH_TITLE,
  );
  await expect(page.locator("#view .katex").first()).toBeVisible();
  await expect(page.locator("#view .katex-display")).toHaveCount(1);
  // Math is rendered by the bundled KaTeX (inline and display), not left as
  // dollar-delimited TeX source.
  await expect(page.locator("#view .katex-html")).toHaveCount(2);
  await expect(page.locator("#view")).not.toContainText("$");
  expect(
    await page.locator("#view .katex").first().evaluate(
      (element) => element.getBoundingClientRect().height,
    ),
  ).toBeGreaterThan(5);
  expect(await dataFilesLoaded()).toBe(2);

  // An image attachment resolves through its archive-relative path.
  await page
    .locator("#projects button", { hasText: SYNTHETIC_IMAGE_TITLE })
    .click();
  await expect(page.locator("#view img")).toHaveCount(1);
  await expect
    .poll(() =>
      page.locator("#view img").evaluate(
        (image) => (image as HTMLImageElement).naturalWidth,
      ),
    )
    .toBeGreaterThan(0);
  await expect(page.locator("#attachments a")).toHaveAttribute(
    "href",
    "../../General/Chart%20talk/Attachments/chart.png",
  );
  expect(await dataFilesLoaded()).toBe(3);

  // Search: the list narrows to the match across the whole archive.
  await page.locator("#search").fill(SYNTHETIC_ALTERNATE_BRANCH_MARKER);
  await expect(page.locator("#projects button")).toHaveCount(1);
  await expect(page.locator("#projects button")).toHaveText(
    SYNTHETIC_BRANCH_TITLE,
  );
  await expect(page.locator("#current-title")).toHaveText(
    SYNTHETIC_BRANCH_TITLE,
  );
  await page.locator("#search").fill("");
  await expect(page.locator("#projects button")).toHaveCount(4);

  // Reading copy hides the alternate branch; Full Fidelity reveals it.
  await page
    .locator("#projects button", { hasText: SYNTHETIC_BRANCH_TITLE })
    .click();
  await expect(page.locator("#view")).toContainText("Which path is active?");
  await expect(page.locator("#profile-standard")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator("main")).not.toContainText(
    SYNTHETIC_ALTERNATE_BRANCH_MARKER,
  );
  await page.locator("#profile-full").click();
  await expect(page.locator("#profile-full")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator("main")).toContainText(
    SYNTHETIC_ALTERNATE_BRANCH_MARKER,
  );
  await page.locator("#profile-standard").click();
  await expect(page.locator("main")).not.toContainText(
    SYNTHETIC_ALTERNATE_BRANCH_MARKER,
  );

  // Each conversation's data file was requested exactly once (the fourth
  // came from the search selecting the branchy chat); toggling views and
  // re-opening conversations never reloads or preloads anything.
  expect(await dataFilesLoaded()).toBe(4);

  expect(nonFileRequests).toEqual([]);
  expect(pageErrors).toEqual([]);
  expect(consoleErrors).toEqual([]);
});

test("hostile titles and conversation text never execute", async ({ page }) => {
  const dialogs: string[] = [];
  page.on("dialog", async (dialog) => {
    dialogs.push(dialog.message());
    await dialog.dismiss();
  });
  await page.goto(readerUrl);
  await expect(page.locator("#projects button")).toHaveCount(4);
  await page.locator("#projects button", { hasText: "hostile" }).click();
  await expect(page.locator("#current-title")).toContainText("hostile");
  // The title is shown as text, not parsed as markup.
  await expect(page.locator("#current-title")).toContainText("<img src=x");
  await expect(page.locator("#projects img, #view img")).toHaveCount(0);
  await expect(page.locator("#view script, main script")).toHaveCount(0);
  await page.locator("#profile-full").click();
  await expect(page.locator("#view")).toContainText("hostile");
  await page.waitForTimeout(300);
  expect(
    await page.evaluate(
      () => (window as unknown as { __pwned?: number }).__pwned,
    ),
  ).toBeUndefined();
  expect(dialogs).toEqual([]);
  expect(
    await page.locator("#view a[href^='javascript']").count(),
  ).toBe(0);
});

test("opening a conversation with a remote Markdown image creates no non-file requests", async ({
  page,
  context,
}) => {
  const nonFileRequests: string[] = [];
  await context.setOffline(true);
  await context.route(/^https?:/u, (route) => route.abort("blockedbyclient"));
  page.on("request", (request) => {
    if (!request.url().startsWith("file:")) nonFileRequests.push(request.url());
  });
  await page.goto(readerUrl);
  await page.locator("#projects button", { hasText: "hostile" }).click();
  for (const profile of ["standard", "full"]) {
    await page.locator("#profile-" + profile).click();
    await expect(page.locator("#view")).toContainText("Remote figure");
    await expect(page.locator("#view")).toContainText("Figure context");
    await expect(page.locator("#view img")).toHaveCount(0);
    await expect(page.locator("#view").getByRole("link", { name: "Reference" }))
      .toHaveAttribute("href", REFERENCE_LINK);
    expect(nonFileRequests).toEqual([]);
  }
});

test("a missing conversation data file is reported, not silently empty", async ({
  page,
}) => {
  // Runs last: it damages the generated reader by removing one data file.
  const dataDirectory = join(archiveRoot, "Derived", "Offline Reader", "data");
  const victim = readdirSync(dataDirectory).sort().at(-1);
  expect(victim).toBeDefined();
  unlinkSync(join(dataDirectory, victim ?? ""));
  await page.goto(readerUrl);
  await expect(page.locator("#projects button")).toHaveCount(4);
  const statuses: string[] = [];
  for (const title of [
    SYNTHETIC_MATH_TITLE,
    SYNTHETIC_IMAGE_TITLE,
    SYNTHETIC_BRANCH_TITLE,
    "hostile",
  ]) {
    await page.locator("#projects button", { hasText: title }).click();
    await expect(page.locator("#load-status")).not.toHaveText(
      "Loading conversation data...",
    );
    statuses.push((await page.locator("#load-status").textContent()) ?? "");
  }
  const failures = statuses.filter((status) =>
    status.includes("could not be loaded"),
  );
  expect(failures).toHaveLength(1);
  expect(failures[0]).toContain("Regenerate the Offline Reader");
});
