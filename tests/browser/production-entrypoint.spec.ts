import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";

function hostHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Production entrypoint qualification</title>
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; min-height: 100%; }
  body { font-family: system-ui, sans-serif; }
  [data-testid="sidebar"] {
    border-right: 1px solid #aaa;
    bottom: 0;
    left: 0;
    position: fixed;
    top: 0;
    width: 260px;
  }
  #profile {
    bottom: 12px;
    left: 8px;
    position: absolute;
    right: 8px;
  }
  [data-testid="sidebar-profile-section"] {
    min-height: 38px;
    width: 100%;
  }
  main { margin-left: 260px; padding: 24px; }
</style>
</head>
<body>
<aside data-testid="sidebar" aria-label="Chat history">
  <strong>Production-entrypoint synthetic ChatGPT</strong>
  <div id="profile">
    <button data-testid="sidebar-profile-section" type="button">Account</button>
  </div>
</aside>
<main>
  <h1>Isolated production entrypoint target</h1>
  <p>No personal ChatGPT account is used.</p>
</main>
</body>
</html>`;
}

function officialExportFixture(): string {
  return JSON.stringify([
    {
      id: "entrypoint-conv",
      conversation_id: "entrypoint-conv",
      title: "Production entrypoint import",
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
            author: { role: "user", metadata: {} },
            create_time: 1_700_000_000,
            content: {
              content_type: "text",
              parts: ["Hello"],
            },
          },
        },
        assistant: {
          id: "assistant",
          parent: "user",
          children: [],
          message: {
            id: "msg-assistant",
            author: { role: "assistant", metadata: {} },
            create_time: 1_700_000_010,
            content: {
              content_type: "text",
              parts: ["Hi"],
            },
          },
        },
      },
    },
  ]);
}

test("built userscript reaches the production T043/T044/T045 composition", async ({
  page,
}) => {
  await page.setViewportSize({
    width: 1440,
    height: 900,
  });
  const unexpectedNetwork: string[] = [];
  page.on("request", (request) => {
    const url = request.url();
    if (
      url.startsWith("http://") ||
      url.startsWith("https://")
    ) {
      unexpectedNetwork.push(url);
    }
  });
  await page.setContent(hostHtml());
  await page.addScriptTag({
    path: "dist/chatgpt-backup-manager.user.js",
  });

  await page.waitForFunction(() => {
    const host = document.getElementById(
      "chatgpt-backup-manager-ui",
    );
    return (
      host?.dataset.cbmProductionComposition ===
      "production-entrypoint-1"
    );
  });

  const launcher = page.getByRole("button", {
    name: "Open ChatGPT Backup Manager",
  });
  await launcher.click();

  const dialog = page.getByRole("dialog", {
    name: "ChatGPT Backup Manager",
  });
  await expect(dialog).toBeVisible();

  const modeButtons =
    dialog.locator("button[data-cbm-mode]");
  await expect(modeButtons).toHaveCount(4);
  await expect(
    dialog.getByRole("button", { name: "Full Export" }),
  ).toHaveAttribute("aria-disabled", "true");
  await expect(
    dialog.getByRole("button", { name: "Incremental Sync" }),
  ).toHaveAttribute("aria-disabled", "true");
  await expect(
    dialog.getByRole("button", { name: "Current Thread" }),
  ).toHaveAttribute("aria-disabled", "true");
  await expect(
    dialog.getByRole("button", { name: "Recovery" }),
  ).toHaveAttribute("aria-disabled", "true");

  const operational =
    dialog.locator(
      '[data-cbm-section="operational-state"]',
    );
  await expect(operational).toHaveAttribute(
    "data-cbm-runtime-status",
    "no-active-run",
  );
  await expect(operational).toContainText(
    "No active run",
  );
  await expect(operational).not.toContainText(
    "No canonical runtime projection is attached",
  );

  const selection =
    dialog.locator(
      '[data-cbm-section="selection-import"]',
    );
  await expect(
    selection.getByLabel("Pasted conversations JSON"),
  ).toBeVisible();
  await selection
    .getByLabel("Pasted conversations JSON")
    .fill(officialExportFixture());
  await selection
    .getByRole("button", {
      name: "Assess pasted conversations JSON",
    })
    .click();
  await expect(
    selection.locator(".source-diagnostics strong"),
  ).toContainText("trust structured-complete");
  await expect(
    selection.locator(".source-diagnostics strong"),
  ).toContainText("completeness COMPLETE");

  const archive =
    dialog.locator(
      '[data-cbm-section="archive-visibility"]',
    );
  await expect(archive).toHaveAttribute(
    "data-cbm-archive-status",
    "no-archive-selected",
  );
  await expect(archive).toContainText(
    "No archive selected",
  );
  await expect(archive).not.toContainText(
    "No canonical Archive Index/reader/report projection is attached",
  );

  const host = page.locator(
    "#chatgpt-backup-manager-ui",
  );
  await expect(host).toHaveAttribute(
    "data-cbm-live-acquisition",
    "IMPLEMENTATION_BLOCKED",
  );
  expect(unexpectedNetwork).toEqual([]);

  const candidatePath = path.join(
    process.cwd(),
    "dist/chatgpt-backup-manager.user.js",
  );
  const candidateBytes = await readFile(candidatePath);
  const userscriptSha256 = createHash("sha256")
    .update(candidateBytes)
    .digest("hex");
  const evidenceDirectory = path.join(
    process.cwd(),
    "test-results/production-entrypoint",
  );
  await mkdir(evidenceDirectory, {
    recursive: true,
  });
  await writeFile(
    path.join(
      evidenceDirectory,
      "production-entrypoint-qualification.json",
    ),
    JSON.stringify(
      {
        schemaVersion: 1,
        gate: "PRODUCTION_ENTRYPOINT",
        status: "pass",
        candidateUserscript:
          "dist/chatgpt-backup-manager.user.js",
        userscriptSha256,
        productionComposition:
          "production-entrypoint-1",
        liveAcquisitionStatus:
          "IMPLEMENTATION_BLOCKED",
        runtimeInitialState:
          "no-active-run",
        archiveInitialState:
          "no-archive-selected",
        manualImportAssessment: {
          trustClass: "structured-complete",
          completenessState: "COMPLETE",
        },
        workflowModesInitiallyDisabled: [
          "full-export",
          "incremental-sync",
          "current-thread",
          "recovery",
        ],
        workflowModesActionable: false,
        unexpectedNetworkRequestCount:
          unexpectedNetwork.length,
      },
      null,
      2,
    ) + "\n",
    "utf8",
  );
});
