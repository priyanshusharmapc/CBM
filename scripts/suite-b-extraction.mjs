import { spawnSync } from "node:child_process";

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
