export class ArchivePathSafetyError extends Error {
  readonly code:
    | "EMPTY_PATH"
    | "ABSOLUTE_PATH"
    | "BACKSLASH_PATH"
    | "TRAVERSAL_SEGMENT"
    | "EMPTY_SEGMENT"
    | "NUL_BYTE";

  constructor(code: ArchivePathSafetyError["code"], message: string) {
    super(message);
    this.name = "ArchivePathSafetyError";
    this.code = code;
  }
}

export interface ArchivePathSafetyOptions {
  readonly allowEmpty?: boolean;
}

export function archiveRelativePathSegments(
  relativePath: string,
  options: ArchivePathSafetyOptions = {},
): readonly string[] {
  if (relativePath.includes("\0")) {
    throw new ArchivePathSafetyError(
      "NUL_BYTE",
      "archive-relative paths cannot contain NUL bytes",
    );
  }

  if (
    relativePath.startsWith("/") ||
    /^[A-Za-z]:/.test(relativePath)
  ) {
    throw new ArchivePathSafetyError(
      "ABSOLUTE_PATH",
      "archive paths must remain relative to the selected archive root",
    );
  }

  if (relativePath.includes("\\")) {
    throw new ArchivePathSafetyError(
      "BACKSLASH_PATH",
      "archive-relative paths use forward slashes only",
    );
  }

  if (relativePath.length === 0) {
    if (options.allowEmpty === true) {
      return Object.freeze([]);
    }
    throw new ArchivePathSafetyError(
      "EMPTY_PATH",
      "archive-relative path cannot be empty for this operation",
    );
  }

  const segments = relativePath.split("/");
  for (const segment of segments) {
    if (segment.length === 0) {
      throw new ArchivePathSafetyError(
        "EMPTY_SEGMENT",
        "archive-relative paths cannot contain empty segments",
      );
    }
    if (segment === "." || segment === "..") {
      throw new ArchivePathSafetyError(
        "TRAVERSAL_SEGMENT",
        "archive-relative paths cannot contain traversal segments",
      );
    }
  }

  return Object.freeze([...segments]);
}

export function assertSafeArchiveRelativePath(
  relativePath: string,
  options: ArchivePathSafetyOptions = {},
): void {
  archiveRelativePathSegments(relativePath, options);
}
