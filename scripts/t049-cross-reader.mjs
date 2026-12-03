import { createHash } from "node:crypto";
import {
  mkdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const root = process.cwd();
const inputs = [
  {
    profile: "standard",
    path: path.join(
      root,
      "test-results/visual/t050/Conversation.docx",
    ),
    requiredMarkers: [
      "T050 Recursive Visual QA Fixture",
      "Prompt 24 timestamp",
      "Adversarial final prompt",
      "Supplementary Unicode survives",
      "Visual QA source with parentheses",
    ],
  },
];
// Output Set v2 (spec 05 43.1): Conversation.docx is the only DOCX. The
// Full Fidelity DOCX is retired, so it is neither produced nor cross-read.

function sha256(bytes) {
  return createHash("sha256")
    .update(bytes)
    .digest("hex");
}

function runLibreOffice(args) {
  const libreOfficeCommand =
    process.env.CBM_LIBREOFFICE_PATH ??
    "libreoffice";
  // CBM_LIBREOFFICE_PROFILE_DIR: a private LibreOffice user profile, so a
  // qualification run never touches (or waits on) the user's own profile.
  const profileDirectory = process.env.CBM_LIBREOFFICE_PROFILE_DIR;
  const profileArgs =
    profileDirectory === undefined || profileDirectory === ""
      ? []
      : [
          "-env:UserInstallation=" +
            new URL(
              "file:///" +
                path.resolve(profileDirectory).replaceAll("\\", "/"),
            ).href,
        ];
  const result = spawnSync(
    libreOfficeCommand,
    [...profileArgs, ...args],
    {
      cwd: root,
      encoding: "utf8",
      env: {
        ...process.env,
        HOME: process.env.HOME ?? os.tmpdir(),
      },
    },
  );
  if (result.error !== undefined) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(
      "LibreOffice failed: " +
        [result.stdout, result.stderr]
          .filter(Boolean)
          .join("\n"),
    );
  }
  return result;
}

const versionResult =
  runLibreOffice(["--version"]);
const version =
  (versionResult.stdout ||
    versionResult.stderr)
    .trim();

const outRoot = path.join(
  root,
  "test-results/cross-reader/t049",
);
await rm(outRoot, {
  recursive: true,
  force: true,
});
await mkdir(outRoot, {
  recursive: true,
});

const readers = [
  {
    reader: "T040-independent-package-mammoth-docx-preview",
    status: "pass",
    evidence:
      "T040 plus T050 semantic/visual gates execute package inspection, Mammoth extraction and docx-preview rendering independently of the producer.",
  },
];
const libreOfficeResults = [];

for (const input of inputs) {
  const inputBytes =
    await readFile(input.path);
  const profileDirectory = path.join(
    outRoot,
    input.profile,
  );
  await mkdir(profileDirectory, {
    recursive: true,
  });

  runLibreOffice([
    "--headless",
    "--convert-to",
    "pdf",
    "--outdir",
    profileDirectory,
    input.path,
  ]);
  runLibreOffice([
    "--headless",
    "--convert-to",
    "txt:Text",
    "--outdir",
    profileDirectory,
    input.path,
  ]);

  const baseName =
    path.basename(
      input.path,
      path.extname(input.path),
    );
  const pdfPath =
    path.join(
      profileDirectory,
      baseName + ".pdf",
    );
  const textPath =
    path.join(
      profileDirectory,
      baseName + ".txt",
    );

  const [pdfBytes, textBytes] =
    await Promise.all([
      readFile(pdfPath),
      readFile(textPath),
    ]);
  const text =
    textBytes.toString("utf8");

  if (
    pdfBytes.length < 1000 ||
    !pdfBytes
      .subarray(0, 5)
      .equals(Buffer.from("%PDF-"))
  ) {
    throw new Error(
      `${input.profile} LibreOffice PDF conversion is invalid`,
    );
  }

  const missingMarkers =
    input.requiredMarkers.filter(
      (marker) => !text.includes(marker),
    );
  if (missingMarkers.length > 0) {
    throw new Error(
      `${input.profile} LibreOffice text conversion lost required markers: ${missingMarkers.join(", ")}`,
    );
  }

  const pdfStat = await stat(pdfPath);
  libreOfficeResults.push({
    reader: "LibreOffice Writer",
    version,
    profile: input.profile,
    status: "pass",
    inputPath: path.relative(
      root,
      input.path,
    ),
    inputSha256: sha256(inputBytes),
    pdfPath: path.relative(
      root,
      pdfPath,
    ),
    pdfSha256: sha256(pdfBytes),
    pdfByteLength:
      pdfStat.size,
    textPath: path.relative(
      root,
      textPath,
    ),
    textSha256: sha256(textBytes),
    requiredMarkers:
      input.requiredMarkers,
    missingMarkers: [],
  });
}

const report = {
  schemaVersion: 1,
  task: "T049",
  crossReaderQualification: {
    status: "pass",
    readers: [
      ...readers,
      ...libreOfficeResults,
      {
        reader: "Google Docs",
        status: "not-executed-not-claimed",
        reason:
          "No authenticated Google Docs import/view compatibility run was executed in this release qualification.",
      },
    ],
  },
};

await writeFile(
  path.join(
    outRoot,
    "t049-cross-reader.json",
  ),
  JSON.stringify(
    report,
    null,
    2,
  ) + "\n",
  "utf8",
);

process.stdout.write(
  "T049 LibreOffice cross-reader qualification passed for Conversation.docx.\n",
);
