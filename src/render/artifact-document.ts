import type {
  NormalizedJsonObject,
  NormalizedJsonValue,
  NormalizedNonMessageObject,
} from "../domain/normalized-content.js";

export interface ArtifactDocumentBody {
  readonly content: string;
  readonly language: string | null;
}

function jsonObject(
  value: NormalizedJsonValue,
): NormalizedJsonObject | null {
  return typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
    ? value as NormalizedJsonObject
    : null;
}

function stringField(
  object: NormalizedJsonObject,
  key: string,
): string | null {
  const value = object[key];
  return typeof value === "string" ? value : null;
}

export interface CanmoreTextdocRender {
  readonly title: string;
  readonly content: string;
  readonly language: string | null;
}

const CANMORE_TEXTDOC_RECIPIENTS = new Set([
  "canmore.create_textdoc",
  "canmore.update_textdoc",
]);

function parsedObject(code: string): NormalizedJsonObject | null {
  try {
    const value: unknown = JSON.parse(code);
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      return null;
    }
    return value as NormalizedJsonObject;
  } catch {
    return null;
  }
}

function headingTitle(object: NormalizedJsonObject): string | null {
  for (const key of ["name", "title"]) {
    const value = (
      stringField(object, key)?.replace(/[\r\n]+/g, " ") ?? ""
    ).trim();
    if (value.length > 0) {
      return value;
    }
  }
  return null;
}

function nestedDocument(
  object: NormalizedJsonObject,
): NormalizedJsonObject | null {
  const nested = object.document;
  if (nested === undefined) {
    return null;
  }
  return jsonObject(nested);
}

function textdocTitle(object: NormalizedJsonObject): string {
  const direct = headingTitle(object);
  if (direct !== null) {
    return direct;
  }
  const nested = nestedDocument(object);
  if (nested !== null) {
    const nestedTitle = headingTitle(nested);
    if (nestedTitle !== null) {
      return nestedTitle;
    }
  }
  return "Canvas document";
}

function canmoreLanguage(
  object: NormalizedJsonObject,
  fallback: string | null,
): string | null {
  const type = stringField(object, "type")?.trim().toLowerCase() ?? "";
  if (type === "document" || type === "text" || type === "markdown") {
    return null;
  }
  if (type === "code" || type.startsWith("code/")) {
    const explicit =
      stringField(object, "language") ?? stringField(object, "lang");
    if (explicit !== null && explicit.trim().length > 0) {
      return explicit;
    }
    const suffix = type.startsWith("code/") ? type.slice("code/".length) : "";
    if (suffix.length > 0) {
      return suffix;
    }
    return fallback ?? "text";
  }
  const nested = nestedDocument(object);
  if (nested !== null) {
    return canmoreLanguage(nested, fallback);
  }
  return fallback;
}

export function canmoreTextdocBody(
  recipient: string | null,
  code: string,
): CanmoreTextdocRender | null {
  if (recipient === null || !CANMORE_TEXTDOC_RECIPIENTS.has(recipient)) {
    return null;
  }
  const object = parsedObject(code);
  if (object === null) {
    return null;
  }
  const body = bodyFromObject(object);
  if (body === null) {
    return null;
  }
  return Object.freeze({
    title: textdocTitle(object),
    content: body.content,
    language: canmoreLanguage(object, body.language),
  });
}

function bodyFromObject(
  object: NormalizedJsonObject,
): ArtifactDocumentBody | null {
  const nested = object.document;
  if (nested !== undefined) {
    const nestedObject = jsonObject(nested);
    if (nestedObject !== null) {
      const result = bodyFromObject(nestedObject);
      if (result !== null) {
        return result;
      }
    }
  }

  const content = [
    "content",
    "body",
    "markdown",
    "text",
    "code",
  ]
    .map((key) => stringField(object, key))
    .find((value) => value !== null);
  if (content === undefined || content === null) {
    return null;
  }

  const type = stringField(object, "type")?.toLowerCase();
  const language =
    stringField(object, "language") ??
    stringField(object, "lang") ??
    (type === "code" ? "text" : null);
  return Object.freeze({ content, language });
}

/**
 * Provider Canvas/Text Doc records commonly wrap their authored body in a
 * `content`, `body`, `markdown`, or `text` field. The raw payload remains the
 * evidence; this helper only identifies the human-readable body for rendering.
 */
export function artifactDocumentBody(
  object: NormalizedNonMessageObject,
): ArtifactDocumentBody | null {
  if (object.objectKind !== "canvas") {
    return null;
  }
  if (typeof object.rawPayload === "string") {
    return Object.freeze({
      content: object.rawPayload,
      language: null,
    });
  }
  const payload = jsonObject(object.rawPayload);
  return payload === null ? null : bodyFromObject(payload);
}
