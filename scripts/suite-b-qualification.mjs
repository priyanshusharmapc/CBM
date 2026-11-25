import { createHash } from "node:crypto";
import {
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";

import {
  chromium,
} from "@playwright/test";

function ensureHeadfulDisplay() {
  if (
    process.platform !== "linux" ||
    process.env.DISPLAY ||
    process.env.CBM_SUITE_B_UNDER_XVFB === "1"
  ) {
    return;
  }

  const result = spawnSync(
    "xvfb-run",
    [
      "-a",
      "env",
      "CBM_SUITE_B_UNDER_XVFB=1",
      process.execPath,
      process.argv[1],
      ...process.argv.slice(2),
    ],
    {
      stdio: "inherit",
      env: process.env,
    },
  );
  if (result.error !== undefined) {
    throw new Error(
      "Suite B requires a headful display and xvfb-run could not start: " +
        result.error.message,
    );
  }
  process.exit(result.status ?? 1);
}

function commandFailureDetail(command, result) {
  const errorMessage =
    typeof result.error?.message === "string"
      ? result.error.message
      : result.error === undefined
        ? ""
        : String(result.error);
  if (errorMessage !== "") {
    return errorMessage;
  }

  const stderr =
    typeof result.stderr === "string"
      ? result.stderr.trim()
      : "";
  if (stderr !== "") {
    return stderr;
  }

  const stdout =
    typeof result.stdout === "string"
      ? result.stdout.trim()
      : "";
  if (stdout !== "") {
    return stdout;
  }

  if (
    result.status !== null &&
    result.status !== undefined
  ) {
    return `${command} exited with status ${String(result.status)}`;
  }
  return `${command} could not be started`;
}

function powershellSingleQuotedLiteral(value) {
  return (
    "'" +
    String(value).replaceAll(
      "'",
      "''",
    ) +
    "'"
  );
}

export function extractPinnedManagerArchive(
  zipPath,
  extensionRoot,
  {
    platform = process.platform,
    spawn = spawnSync,
  } = {},
) {
  const unzip = spawn(
    "unzip",
    [
      "-q",
      zipPath,
      "-d",
      extensionRoot,
    ],
    {
      encoding: "utf8",
    },
  );
  if (unzip.status === 0) {
    return;
  }

  const unzipFailure = commandFailureDetail(
    "unzip",
    unzip,
  );
  if (
    platform === "win32" &&
    unzip.error?.code === "ENOENT"
  ) {
    // Node passes the parent PSModulePath through to powershell.exe.
    // PowerShell 7's Archive 1.2.x is then loaded by Windows PowerShell
    // 5.1 and calls the 3-argument ExtractToDirectory overload, which
    // .NET Framework does not provide. Pin the inbox module on 5.1.
    // PowerShell 7 and later keep the module already on their path.
    const expandArchive = spawn(
      "powershell.exe",
      [
        "-NoLogo",
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-Command",
        "$ErrorActionPreference = 'Stop'; " +
          "try { " +
          "if ($PSVersionTable.PSVersion.Major -lt 6) { " +
          "Remove-Module Microsoft.PowerShell.Archive -Force -ErrorAction SilentlyContinue; " +
          "Import-Module -Name (Join-Path $PSHOME 'Modules\\Microsoft.PowerShell.Archive') -Force " +
          "}; " +
          "Expand-Archive -LiteralPath " +
          powershellSingleQuotedLiteral(
            zipPath,
          ) +
          " -DestinationPath " +
          powershellSingleQuotedLiteral(
            extensionRoot,
          ) +
          " -Force } catch { " +
          "[Console]::Error.WriteLine($_.Exception.Message); exit 1 }",
      ],
      {
        encoding: "utf8",
      },
    );
    if (expandArchive.status === 0) {
      return;
    }

    throw new Error(
      "unable to extract pinned Violentmonkey asset: " +
        `unzip unavailable (${unzipFailure}); ` +
        "Windows Expand-Archive fallback failed: " +
        commandFailureDetail(
          "powershell.exe",
          expandArchive,
        ),
    );
  }

  throw new Error(
    "unable to extract pinned Violentmonkey asset: " +
      unzipFailure,
  );
}

const root = process.cwd();
const matrix = JSON.parse(
  await readFile(
    path.join(
      root,
      "qualification/suite-b-matrix.json",
    ),
    "utf8",
  ),
);
const candidatePath = path.join(
  root,
  matrix.candidateUserscript,
);
const candidateBytes =
  await readFile(candidatePath);
const candidateSha256 = createHash("sha256")
  .update(candidateBytes)
  .digest("hex");
const candidateCode =
  candidateBytes.toString("utf8");

function sha256(bytes) {
  return createHash("sha256")
    .update(bytes)
    .digest("hex");
}

async function findManifest(directory) {
  const direct = path.join(
    directory,
    "manifest.json",
  );
  try {
    if ((await stat(direct)).isFile()) {
      return direct;
    }
  } catch {
    // Continue recursively.
  }
  for (const entry of await readdir(
    directory,
    { withFileTypes: true },
  )) {
    if (!entry.isDirectory()) {
      continue;
    }
    const found = await findManifest(
      path.join(directory, entry.name),
    );
    if (found !== null) {
      return found;
    }
  }
  return null;
}

async function downloadPinnedManager(
  temporaryDirectory,
) {
  const config =
    matrix.managerArtifacts.violentmonkey;
  const response = await fetch(
    config.downloadUrl,
    {
      redirect: "follow",
      headers: {
        "user-agent":
          "ChatGPT-Backup-Manager-T048/1",
      },
    },
  );
  if (!response.ok) {
    throw new Error(
      `Violentmonkey download failed: HTTP ${String(response.status)}`,
    );
  }
  const bytes = Buffer.from(
    await response.arrayBuffer(),
  );
  const digest = sha256(bytes);
  if (digest !== config.sha256) {
    throw new Error(
      `Violentmonkey SHA-256 mismatch: expected ${config.sha256}, got ${digest}`,
    );
  }

  const zipPath = path.join(
    temporaryDirectory,
    config.artifact,
  );
  await writeFile(zipPath, bytes);
  const extensionRoot = path.join(
    temporaryDirectory,
    "violentmonkey",
  );
  await mkdir(extensionRoot, {
    recursive: true,
  });

  extractPinnedManagerArchive(
    zipPath,
    extensionRoot,
  );

  const manifestPath =
    await findManifest(extensionRoot);
  if (manifestPath === null) {
    throw new Error(
      "Violentmonkey manifest.json missing after extraction",
    );
  }
  const manifest = JSON.parse(
    await readFile(
      manifestPath,
      "utf8",
    ),
  );
  if (
    String(manifest.version) !==
    config.version
  ) {
    throw new Error(
      `Violentmonkey manifest version mismatch: ${String(manifest.version)}`,
    );
  }

  return {
    extensionDirectory:
      path.dirname(manifestPath),
    manifest,
    artifactSha256: digest,
  };
}

function syntheticChatGptHtml() {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>T048 Suite B synthetic ChatGPT</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; font-family: system-ui, sans-serif; }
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
  <strong>Suite B synthetic ChatGPT</strong>
  <div id="profile">
    <button data-testid="sidebar-profile-section" type="button">Account</button>
  </div>
</aside>
<main id="suite-b-main">
  <h1>Isolated Suite B target</h1>
  <p>No personal ChatGPT account is used.</p>
</main>
</body>
</html>`;
}

async function createInstallerServer() {
  const server = createServer(
    (request, response) => {
      const url = new URL(
        request.url ?? "/",
        "http://127.0.0.1",
      );
      if (
        url.pathname ===
        "/chatgpt-backup-manager.user.js"
      ) {
        response.writeHead(200, {
          "content-type":
            "application/javascript; charset=utf-8",
          "cache-control": "no-store",
        });
        response.end(candidateCode);
        return;
      }
      response.writeHead(200, {
        "content-type":
          "text/html; charset=utf-8",
        "cache-control": "no-store",
      });
      response.end(
        `<!doctype html><html><body>
<a id="install-candidate" href="/chatgpt-backup-manager.user.js">
Install ChatGPT Backup Manager
</a>
</body></html>`,
      );
    },
  );
  server.listen(
    0,
    "127.0.0.1",
  );
  await once(server, "listening");
  const address = server.address();
  if (
    address === null ||
    typeof address === "string"
  ) {
    throw new Error(
      "installer server address unavailable",
    );
  }
  return {
    server,
    origin:
      `http://127.0.0.1:${String(address.port)}`,
  };
}

async function waitForExtensionId(context) {
  let workers = context.serviceWorkers();
  if (workers.length === 0) {
    try {
      await context.waitForEvent(
        "serviceworker",
        { timeout: 20_000 },
      );
    } catch {
      // Fall through to the final check.
    }
    workers = context.serviceWorkers();
  }
  const worker = workers.find((candidate) =>
    candidate.url().startsWith(
      "chrome-extension://",
    ),
  );
  if (worker === undefined) {
    throw new Error(
      "Violentmonkey MV3 service worker did not start",
    );
  }
  const id =
    new URL(worker.url()).hostname;
  if (!/^[a-p]{32}$/.test(id)) {
    throw new Error(
      `unexpected extension id: ${id}`,
    );
  }
  return id;
}

async function deepToggleUserScripts(
  page,
  extensionId,
) {
  await page.goto(
    `chrome://extensions/?id=${extensionId}`,
  );
  await page.waitForTimeout(750);

  const result = await page.evaluate(() => {
    function deepFind(root, selector) {
      if (
        root !== null &&
        typeof root.querySelector ===
          "function"
      ) {
        const direct =
          root.querySelector(selector);
        if (direct !== null) {
          return direct;
        }
        const elements =
          root.querySelectorAll("*");
        for (const element of elements) {
          if (element.shadowRoot !== null) {
            const nested = deepFind(
              element.shadowRoot,
              selector,
            );
            if (nested !== null) {
              return nested;
            }
          }
        }
      }
      return null;
    }

    const manager = deepFind(
      document,
      "extensions-manager",
    );
    const detail = deepFind(
      manager?.shadowRoot ?? document,
      "extensions-detail-view",
    );
    const row = deepFind(
      detail?.shadowRoot ?? document,
      "#allow-user-scripts",
    );
    if (row === null) {
      return {
        found: false,
        checked: false,
      };
    }

    const current =
      Boolean(row.checked);
    if (!current) {
      const toggle = deepFind(
        row.shadowRoot ?? row,
        "cr-toggle",
      );
      if (toggle !== null) {
        toggle.click();
      } else {
        row.click();
      }
    }
    return {
      found: true,
      checkedBefore: current,
      checkedAfter:
        Boolean(row.checked),
    };
  });

  if (!result.found) {
    throw new Error(
      "Chrome Allow User Scripts control was not found",
    );
  }

  await page.waitForTimeout(500);
  const checked = await page.evaluate(() => {
    function deepFind(root, selector) {
      if (
        root !== null &&
        typeof root.querySelector ===
          "function"
      ) {
        const direct =
          root.querySelector(selector);
        if (direct !== null) {
          return direct;
        }
        for (const element of root.querySelectorAll("*")) {
          if (element.shadowRoot !== null) {
            const nested = deepFind(
              element.shadowRoot,
              selector,
            );
            if (nested !== null) {
              return nested;
            }
          }
        }
      }
      return null;
    }
    return Boolean(
      deepFind(
        document,
        "#allow-user-scripts",
      )?.checked,
    );
  });
  if (!checked) {
    throw new Error(
      "Chrome Allow User Scripts did not become enabled",
    );
  }
}

async function launchManagerContext(
  userDataDirectory,
  extensionDirectory,
) {
  return chromium.launchPersistentContext(
    userDataDirectory,
    {
      executablePath:
        process.env.CBM_SUITE_B_CHROME_PATH ||
        undefined,
      headless: false,
      viewport: {
        width: 1366,
        height: 768,
      },
      args: [
        `--disable-extensions-except=${extensionDirectory}`,
        `--load-extension=${extensionDirectory}`,
        "--no-first-run",
        "--no-default-browser-check",
      ],
    },
  );
}

async function enableUserScripts(
  profileDirectory,
  extensionDirectory,
) {
  const context =
    await launchManagerContext(
      profileDirectory,
      extensionDirectory,
    );
  try {
    const extensionId =
      await waitForExtensionId(context);
    const page =
      await context.newPage();
    await page.goto(
      `chrome://extensions/?id=${extensionId}`,
    );
    await page.waitForTimeout(750);
    await deepToggleUserScripts(
      page,
      extensionId,
    );
    return extensionId;
  } finally {
    await context.close();
  }
}

async function installCandidate(
  context,
  extensionId,
  installerOrigin,
) {
  // A service worker handle can appear before the manager has initialized
  // its installer. Wait for the dashboard controls before opening the URL.
  const options = await context.newPage();
  await options.goto(
    `chrome-extension://${extensionId}/options/index.html#scripts`,
  );
  await options.locator(".vl-dropdown-toggle").first().waitFor({
    state: "visible",
    timeout: 20_000,
  });

  const page = await context.newPage();
  await page.goto(
    installerOrigin + "/installer",
  );

  const before = new Set(
    context.pages(),
  );
  await page.locator(
    "#install-candidate",
  ).click();

  const deadline = Date.now() + 20_000;
  let confirmPage = null;
  while (
    Date.now() < deadline &&
    confirmPage === null
  ) {
    for (const candidate of context.pages()) {
      const url = candidate.url();
      if (
        url.startsWith(
          `chrome-extension://${extensionId}/confirm/`,
        )
      ) {
        confirmPage = candidate;
        break;
      }
    }
    if (confirmPage === null) {
      await new Promise((resolve) =>
        setTimeout(resolve, 100),
      );
    }
  }
  if (confirmPage === null) {
    const pages = context.pages()
      .map((candidate) => candidate.url())
      .join(", ");
    throw new Error(
      "Violentmonkey installer page did not open; pages=" +
        pages,
    );
  }

  const installButton =
    confirmPage.locator("#confirm");
  await installButton.waitFor({
    state: "visible",
    timeout: 20_000,
  });
  await installButton.click();
  await confirmPage.waitForTimeout(750);

  await options.reload();
  await options
    .getByText(
      "ChatGPT Backup Manager",
      { exact: false },
    )
    .first()
    .waitFor({
      state: "visible",
      timeout: 20_000,
    });

  return {
    confirmUrl: confirmPage.url(),
    optionsUrl: options.url(),
    pageCountBeforeInstall: before.size,
    pageCountAfterInstall:
      context.pages().length,
  };
}

async function qualifyInstalledCandidate(
  context,
) {
  await context.route(
    "https://chatgpt.com/**",
    async (route) => {
      await route.fulfill({
        status: 200,
        contentType:
          "text/html; charset=utf-8",
        body: syntheticChatGptHtml(),
      });
    },
  );

  const page = await context.newPage();
  await page.goto(
    "https://chatgpt.com/__cbm_suite_b__",
  );

  const launcher =
    page.getByRole("button", {
      name: "Open ChatGPT Backup Manager",
    });
  await launcher.waitFor({
    state: "visible",
    timeout: 20_000,
  });
  await launcher.click();

  const dialog =
    page.getByRole("dialog", {
      name: "ChatGPT Backup Manager",
    });
  await dialog.waitFor({
    state: "visible",
    timeout: 10_000,
  });

  const hostCount =
    await page.locator(
      "#chatgpt-backup-manager-ui",
    ).count();
  if (hostCount !== 1) {
    throw new Error(
      `candidate injected ${String(hostCount)} manager hosts`,
    );
  }

  await page.reload();
  await launcher.waitFor({
    state: "visible",
    timeout: 20_000,
  });

  await page.evaluate(() => {
    history.pushState(
      {},
      "",
      "/__cbm_suite_b__/route-two",
    );
    const profile =
      document.querySelector(
        '[data-testid="sidebar-profile-section"]',
      );
    if (profile !== null) {
      const replacement =
        document.createElement("button");
      replacement.type = "button";
      replacement.setAttribute(
        "data-testid",
        "sidebar-profile-section",
      );
      replacement.textContent =
        "Account rebuilt";
      profile.replaceWith(replacement);
    }
  });

  await page.waitForTimeout(250);
  const finalHostCount =
    await page.locator(
      "#chatgpt-backup-manager-ui",
    ).count();
  if (finalHostCount !== 1) {
    throw new Error(
      "manager was not idempotent after SPA rebuild",
    );
  }
  await launcher.waitFor({
    state: "visible",
    timeout: 10_000,
  });

  return {
    targetUrl: page.url(),
    hostCount: finalHostCount,
  };
}

async function main() {
  ensureHeadfulDisplay();

  const outputDirectory = path.join(
    root,
    "test-results/suite-b",
  );
  await mkdir(outputDirectory, {
    recursive: true,
  });

  const temporaryDirectory =
    await mkdtemp(
      path.join(
        tmpdir(),
        "cbm-suite-b-",
      ),
    );
  const profileDirectory = path.join(
    temporaryDirectory,
    "chromium-profile",
  );
  const evidence = {
    schemaVersion: 1,
    task: "T048",
    candidateUserscript:
      matrix.candidateUserscript,
    candidateSha256,
    matrix: [],
    supportClaimAllowed: false,
  };

  let installerServer = null;
  try {
    const manager =
      await downloadPinnedManager(
        temporaryDirectory,
      );
    const server =
      await createInstallerServer();
    installerServer = server.server;

    const extensionId =
      await enableUserScripts(
        profileDirectory,
        manager.extensionDirectory,
      );

    const context =
      await launchManagerContext(
        profileDirectory,
        manager.extensionDirectory,
      );
    let browserVersion = null;
    try {
      const currentId =
        await waitForExtensionId(
          context,
        );
      if (currentId !== extensionId) {
        throw new Error(
          "Violentmonkey extension identity changed across persistent-profile restart",
        );
      }
      browserVersion =
        context.browser()?.version() ?? null;

      const installEvidence =
        await installCandidate(
          context,
          extensionId,
          server.origin,
        );
      const runtimeEvidence =
        await qualifyInstalledCandidate(
          context,
        );

      evidence.matrix.push({
        id: "chromium+violentmonkey",
        browser: "Chromium",
        browserVersion,
        manager: "Violentmonkey",
        managerVersion:
          String(manager.manifest.version),
        managerArtifactSha256:
          manager.artifactSha256,
        candidateSha256,
        profilePersistence: "pass",
        managerInstallLifecycle: "pass",
        packagedUserscriptInjection:
          "pass",
        reloadReinjection: "pass",
        spaLifecycle: "pass",
        status: "pass",
        evidence: {
          ...installEvidence,
          ...runtimeEvidence,
        },
      });
    } finally {
      await context.close();
    }

    for (const row of matrix.matrix) {
      if (
        row.id ===
        "chromium+violentmonkey"
      ) {
        continue;
      }
      evidence.matrix.push({
        id: row.id,
        browser: row.browser,
        manager: row.manager,
        status:
          row.declaredDisposition,
        claimed: false,
        reason: row.reason,
      });
    }

    const claimed =
      new Set(
        matrix.claimedCombinations,
      );
    evidence.supportClaimAllowed =
      evidence.matrix
        .filter((row) =>
          claimed.has(row.id),
        )
        .every(
          (row) =>
            row.status === "pass",
        );

    if (!evidence.supportClaimAllowed) {
      throw new Error(
        "one or more claimed Suite B combinations did not pass",
      );
    }
  } catch (error) {
    const existing = evidence.matrix.find(
      (row) =>
        row.id ===
        "chromium+violentmonkey",
    );
    if (existing === undefined) {
      evidence.matrix.push({
        id: "chromium+violentmonkey",
        browser: "Chromium",
        manager: "Violentmonkey",
        status: "fail",
        claimed: true,
        reason:
          error instanceof Error
            ? error.message
            : String(error),
      });
    }
    evidence.supportClaimAllowed = false;

    await writeFile(
      path.join(
        outputDirectory,
        "t048-suite-b-matrix.json",
      ),
      JSON.stringify(
        evidence,
        null,
        2,
      ) + "\n",
      "utf8",
    );
    throw error;
  } finally {
    if (installerServer !== null) {
      await new Promise((resolve) =>
        installerServer.close(resolve),
      );
    }
    await rm(
      temporaryDirectory,
      {
        recursive: true,
        force: true,
      },
    );
  }

  await writeFile(
    path.join(
      outputDirectory,
      "t048-suite-b-matrix.json",
    ),
    JSON.stringify(
      evidence,
      null,
      2,
    ) + "\n",
    "utf8",
  );

  process.stdout.write(
    "T048 Suite B claimed combinations passed: " +
      matrix.claimedCombinations.join(
        ", ",
      ) +
      "\n",
  );
}

if (
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) ===
    path.resolve(fileURLToPath(import.meta.url))
) {
  await main();
}
