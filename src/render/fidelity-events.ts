import type { NormalizedContentBlock } from "../domain/normalized-content.js";
import { serializeCanonicalJson } from "../ingest/canonical-candidate.js";
import type { NormalizedJsonValue } from "../domain/normalized-content.js";

export const FIDELITY_EVENTS_VERSION = "t035-1" as const;

export type HumanReadableProfile = "standard" | "full-fidelity";

const STANDARD_BLOCK_KINDS = new Set<NormalizedContentBlock["kind"]>([
  "text",
  "code",
  "file-attachment",
  "image",
  "audio-transcription",
  "video-realtime-media-reference",
  "citation-reference",
  "search-source-group",
  "artifact",
  "deep-research",
]);

const ACTIVITY_KEYS = new Set([
  "activity",
  "activities",
  "search",
  "searches",
  "searchactivity",
  "searchresults",
  "tool",
  "tools",
  "toolactivity",
  "technical",
  "technicalactivity",
  "event",
  "events",
  "step",
  "steps",
  "panel",
  "panels",
  "timeline",
  "timelines",
  "sourceactivity",
  "researchactivity",
]);

export interface ResearchHeadingSegment {
  readonly kind: "heading";
  readonly level: number;
  readonly text: string;
  readonly sourceLine: string;
}

export interface ResearchCodeSegment {
  readonly kind: "code";
  readonly language: string | null;
  readonly code: string;
}

export interface ResearchProseSegment {
  readonly kind: "prose";
  readonly text: string;
}

export type ResearchSegment =
  | ResearchHeadingSegment
  | ResearchCodeSegment
  | ResearchProseSegment;

export interface DeepResearchActivityRegion {
  readonly key: string;
  readonly canonicalJson: string;
}

export function blockIncludedInProfile(
  kind: NormalizedContentBlock["kind"],
  profile: HumanReadableProfile,
): boolean {
  if (profile === "full-fidelity") {
    return true;
  }
  return STANDARD_BLOCK_KINDS.has(kind);
}

export function includeNonMessageObjects(
  profile: HumanReadableProfile,
): boolean {
  return profile === "full-fidelity";
}

export function segmentResearchReport(
  content: string,
): readonly ResearchSegment[] {
  const lines = content.split("\n");
  const segments: ResearchSegment[] = [];
  let prose: string[] = [];
  const flush = (): void => {
    if (prose.length === 0) {
      return;
    }
    const text = prose.join("\n");
    prose = [];
    if (text.length > 0) {
      segments.push({ kind: "prose", text });
    }
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    const fence = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence !== null) {
      const marker = fence[1] ?? "";
      const markerCharacter = marker[0] ?? "`";
      const info = (fence[2] ?? "").trim();
      const closeAt = findFenceClose(
        lines,
        index + 1,
        markerCharacter,
        marker.length,
      );
      if (closeAt !== -1) {
        flush();
        segments.push({
          kind: "code",
          language: info.length === 0 ? null : info,
          code: lines.slice(index + 1, closeAt).join("\n"),
        });
        index = closeAt;
        continue;
      }
    }
    const heading = /^(#{1,6})[ \t]+(.*)$/.exec(line);
    if (heading !== null) {
      flush();
      segments.push({
        kind: "heading",
        level: heading[1]?.length ?? 1,
        text: heading[2] ?? "",
        sourceLine: line,
      });
      continue;
    }
    prose.push(line);
  }
  flush();
  return Object.freeze(segments);
}

export function deepResearchActivityRegions(
  payload: NormalizedJsonValue | null,
): readonly DeepResearchActivityRegion[] {
  if (
    payload === null ||
    typeof payload !== "object" ||
    Array.isArray(payload)
  ) {
    return Object.freeze([]);
  }
  const regions: DeepResearchActivityRegion[] = [];
  for (const [key, value] of Object.entries(payload)) {
    if (!isActivityKey(key)) {
      continue;
    }
    regions.push({
      key,
      canonicalJson: serializeCanonicalJson(value),
    });
  }
  return Object.freeze(regions);
}

function isActivityKey(key: string): boolean {
  return ACTIVITY_KEYS.has(key.toLowerCase().replace(/[_-]/g, ""));
}

function findFenceClose(
  lines: readonly string[],
  start: number,
  markerCharacter: string,
  minimumLength: number,
): number {
  const pattern = new RegExp(
    "^ {0,3}" +
      (markerCharacter === "`" ? "`" : "~") +
      "{" +
      String(minimumLength) +
      ",}[ \\t]*$",
  );
  for (let index = start; index < lines.length; index += 1) {
    if (pattern.test(lines[index] ?? "")) {
      return index;
    }
  }
  return -1;
}
