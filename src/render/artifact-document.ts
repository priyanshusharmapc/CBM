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
